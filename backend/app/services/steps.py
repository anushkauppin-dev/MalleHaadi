"""Turn-by-turn conversion. Steps are ONLY built from provider responses (OSRM maneuvers / ORS instructions)."""
from typing import Optional

from ..schemas import Step

MODIFIERS = {"left", "right", "slight left", "slight right", "sharp left", "sharp right", "straight", "uturn"}
WALK_SPEED_MS = 1.25
COMPASS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"]


def _onto(name: str) -> str:
    return f" onto {name}" if name else ""


def compose_osrm_instruction(mtype: str, modifier: Optional[str], name: str, bearing_after=None, exit_n=None) -> str:
    mod = modifier if modifier in MODIFIERS else None
    if mtype == "depart":
        if bearing_after is not None:
            d = COMPASS[int(((bearing_after % 360) + 22.5) // 45) % 8]
            return f"Head {d}" + (f" on {name}" if name else "")
        return "Start" + (f" on {name}" if name else "")
    if mtype == "arrive":
        side = f", on the {mod}" if mod in ("left", "right") else ""
        return "Arrive at your destination" + side
    if mtype in ("turn", "end of road"):
        pre = "At the end of the road, " if mtype == "end of road" else ""
        if mod == "straight":
            return pre + f"Continue straight{_onto(name)}"
        if mod == "uturn":
            return pre + f"Make a U-turn{_onto(name)}"
        return pre + (f"Turn {mod}" if mod else "Turn") + _onto(name)
    if mtype == "new name":
        return f"Continue{_onto(name)}"
    if mtype == "continue":
        return "Continue " + (mod if mod and mod != "straight" else "straight") + (f" on {name}" if name else "")
    if mtype == "merge":
        return "Merge" + (f" {mod}" if mod else "") + _onto(name)
    if mtype in ("on ramp", "off ramp"):
        return f"Take the ramp" + (f" {mod}" if mod else "") + _onto(name)
    if mtype == "fork":
        return "Keep " + (mod if mod else "straight") + " at the fork" + _onto(name)
    if mtype in ("roundabout", "rotary", "roundabout turn"):
        ex = f" and take exit {exit_n}" if exit_n else ""
        return "Enter the roundabout" + ex + _onto(name)
    if mtype == "exit roundabout" or mtype == "exit rotary":
        return "Exit the roundabout" + _onto(name)
    return "Continue" + (f" on {name}" if name else "")


def osrm_steps(route: dict) -> list[Step]:
    """route = one OSRM route object requested with steps=true."""
    out, cum = [], 0.0
    for leg in route.get("legs", []):
        for st in leg.get("steps", []):
            m = st.get("maneuver", {})
            mtype = m.get("type", "continue")
            mod = m.get("modifier")
            name = (st.get("name") or "").strip()
            loc = m.get("location") or [0, 0]
            dist = float(st.get("distance", 0.0))
            out.append(Step(index=len(out), instruction=compose_osrm_instruction(mtype, mod, name, m.get("bearing_after"), m.get("exit")),
                            maneuver=mtype, modifier=mod if mod in MODIFIERS else None, road_name=name,
                            distance_m=round(dist, 1), duration_s=round(dist / WALK_SPEED_MS, 1),
                            start_distance_m=round(cum, 1), location=[loc[1], loc[0]]))
            cum += dist
    return out


# ORS step "type" codes -> (maneuver, modifier)
ORS_TYPES = {0: ("turn", "left"), 1: ("turn", "right"), 2: ("turn", "sharp left"), 3: ("turn", "sharp right"),
             4: ("turn", "slight left"), 5: ("turn", "slight right"), 6: ("continue", "straight"),
             7: ("roundabout", None), 8: ("exit roundabout", None), 9: ("turn", "uturn"), 10: ("arrive", None),
             11: ("depart", None), 12: ("fork", "left"), 13: ("fork", "right")}


def ors_steps(feature: dict, coords: list) -> list[Step]:
    """feature = ORS geojson feature (instructions=true); coords = [[lat,lng]] of the route."""
    out, cum = [], 0.0
    for seg in feature.get("properties", {}).get("segments", []):
        for st in seg.get("steps", []):
            mtype, mod = ORS_TYPES.get(st.get("type"), ("continue", None))
            wp = st.get("way_points") or [0, 0]
            loc = coords[min(wp[0], len(coords) - 1)]
            dist = float(st.get("distance", 0.0))
            out.append(Step(index=len(out), instruction=str(st.get("instruction") or "Continue"), maneuver=mtype,
                            modifier=mod, road_name=(st.get("name") or "").replace("-", "").strip(),
                            distance_m=round(dist, 1), duration_s=round(float(st.get("duration", 0.0)), 1),
                            start_distance_m=round(cum, 1), location=[loc[0], loc[1]]))
            cum += dist
    return out


# GraphHopper instruction "sign" -> (maneuver, modifier)
GH_SIGNS = {-98: ("turn", "uturn"), -8: ("turn", "uturn"), -7: ("fork", "slight left"), -6: ("exit roundabout", None), -3: ("turn", "sharp left"),
            -2: ("turn", "left"), -1: ("turn", "slight left"), 0: ("continue", "straight"), 1: ("turn", "slight right"), 2: ("turn", "right"),
            3: ("turn", "sharp right"), 4: ("arrive", None), 5: ("arrive", None), 6: ("roundabout", None), 7: ("fork", "slight right"), 8: ("turn", "uturn")}


def graphhopper_steps(path: dict) -> list[Step]:
    out, cum = [], 0.0
    pts = path["points"]["coordinates"]
    for i, st in enumerate(path.get("instructions", [])):
        mtype, mod = GH_SIGNS.get(st.get("sign"), ("continue", None))
        loc = pts[st["interval"][0]]
        out.append(Step(index=i, instruction=st["text"], maneuver="depart" if i == 0 else mtype, modifier=mod, road_name=st.get("street_name") or "",
                        distance_m=round(st["distance"], 1), duration_s=round(st["time"] / 1000, 1), start_distance_m=round(cum, 1), location=[loc[1], loc[0]]))
        cum += st["distance"]
    return out


def assign_segment_indices(steps: list[Step], segments) -> None:
    """segments = list of SegGeom; sets each step.segment_index to the nearest 500 m segment of its maneuver point."""
    from .geo import point_to_polyline_m
    for st in steps:
        best, bi = float("inf"), 0
        for s in segments:
            d = point_to_polyline_m(st.location[0], st.location[1], s.coords)
            if d < best:
                best, bi = d, s.index
        st.segment_index = bi
