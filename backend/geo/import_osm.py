"""Import the Bengaluru OSM clip into PostGIS: road graph, water, drainage, search index, mapped underpasses.

    cd backend && .venv/bin/python -m geo.import_osm ../geodata/raw/bengaluru.osm.pbf

Re-runnable: replaces only OSM-derived tables, in one transaction. Never touches reports, incidents or simulation runs.
"""
import hashlib
import json
import sys
import time
from collections import Counter
from pathlib import Path

import osmium
from shapely import wkb as swkb
from shapely.geometry import LineString

from . import db

SRC = "osm"
ROADS = {"motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "living_street", "service",
         "road", "track", "pedestrian", "footway", "path", "steps", "cycleway", "corridor", "bridleway",
         "motorway_link", "trunk_link", "primary_link", "secondary_link", "tertiary_link"}
CAR = ROADS - {"pedestrian", "footway", "path", "steps", "cycleway", "corridor", "bridleway", "track"}
NO_FOOT = {"motorway", "motorway_link"}
DENY = {"no", "private", "agricultural", "forestry", "delivery"}
WATERWAYS = {"river", "stream", "canal", "drain", "ditch"}
KEEP = ("access", "foot", "motor_vehicle", "motorcar", "vehicle", "oneway", "junction", "tunnel", "bridge", "covered", "layer",
        "lanes", "maxspeed", "maxheight", "sidewalk", "lit", "surface", "smoothness", "name:en", "name:kn", "service")
PLACE_RANK = {"city": 100, "town": 92, "suburb": 90, "quarter": 82, "village": 78, "neighbourhood": 74, "locality": 66, "hamlet": 60}
wkbf = osmium.geom.WKBFactory()


def access(t) -> tuple[bool, bool, bool, bool, bool]:
    """(foot_fwd, foot_back, car_fwd, car_back, oneway). Conservative reading of OSM access tags; GraphHopper stays the authority."""
    hw = t["highway"]
    gen = t.get("access")
    foot = hw not in NO_FOOT and (t.get("foot") not in DENY) and not (gen in DENY and t.get("foot") not in ("yes", "designated", "permissive"))
    mv = t.get("motorcar") or t.get("motor_vehicle") or t.get("vehicle") or gen
    car = hw in CAR and mv not in DENY
    ow = t.get("oneway")
    fwd_only = ow in ("yes", "true", "1") or (ow is None and (t.get("junction") in ("roundabout", "circular") or hw in ("motorway", "motorway_link")))
    back_only = ow in ("-1", "reverse")
    return foot, foot, car and not back_only, car and not fwd_only, fwd_only or back_only


def as_int(v, default=0):
    try:
        return int(float(v))
    except (TypeError, ValueError):
        return default


def main(path: str):
    t0 = time.time()
    pbf = Path(path)
    sha = hashlib.sha256(pbf.read_bytes()).hexdigest()
    uses = Counter()
    for w in osmium.FileProcessor(path, osmium.osm.WAY).with_filter(osmium.filter.KeyFilter("highway")):
        if w.tags["highway"] in ROADS and len(w.nodes) > 1:
            refs = [n.ref for n in w.nodes]
            uses.update(refs)
            uses[refs[0]] += 1          # endpoints are always graph nodes
            uses[refs[-1]] += 1
    print(f"pass 1: {len(uses)} road nodes ({time.time() - t0:.0f}s)")

    nodes, segs, drains, water, places, seen = {}, [], [], [], [], Counter()
    skipped = Counter()
    ts_max = None
    fp = osmium.FileProcessor(path).with_areas(osmium.filter.KeyFilter("natural", "water", "landuse")).with_locations() \
        .with_filter(osmium.filter.KeyFilter("highway", "waterway", "natural", "water", "landuse", "place", "railway", "amenity", "tourism", "aeroway", "shop"))
    for o in fp:
        t = o.tags
        if o.is_node():
            nm = t.get("name:en") or t.get("name")
            if not nm:
                continue
            pl = t.get("place")
            if pl in PLACE_RANK:
                places.append((f"n{o.id}", nm, pl, "locality", PLACE_RANK[pl], o.lon, o.lat))
            elif t.get("railway") in ("station", "halt"):
                places.append((f"n{o.id}", nm, t.get("station") or "railway_station", "station", 80, o.lon, o.lat))
            elif t.get("amenity") in ("hospital", "university", "college", "bus_station", "police", "townhall", "theatre", "library") \
                    or t.get("tourism") in ("attraction", "museum", "zoo") or t.get("shop") == "mall" or t.get("aeroway") == "aerodrome":
                places.append((f"n{o.id}", nm, t.get("amenity") or t.get("tourism") or t.get("shop") or "aerodrome", "landmark", 55, o.lon, o.lat))
        elif o.is_way():
            hw, ww = t.get("highway"), t.get("waterway")
            if hw in ROADS and len(o.nodes) > 1:
                pts = [(n.ref, n.lon, n.lat) for n in o.nodes if n.location.valid()]
                if len(pts) < len(o.nodes):
                    skipped["way_with_missing_nodes"] += 1
                    if len(pts) < 2:
                        continue
                acc = access(t)
                tags = {k: t[k] for k in KEEP if k in t}
                layer = as_int(t.get("layer"))
                tun = t.get("tunnel") not in (None, "no")
                bri = t.get("bridge") not in (None, "no")
                start = 0
                for i in range(1, len(pts)):
                    if uses[pts[i][0]] > 1 or i == len(pts) - 1:
                        part = pts[start:i + 1]
                        start = i
                        coords = [(p[1], p[2]) for p in part]
                        if len(set(coords)) < 2:
                            skipped["zero_length"] += 1
                            continue
                        key = f"w{o.id}-{part[0][0]}-{part[-1][0]}"
                        seen[key] += 1
                        if seen[key] > 1:
                            key += f"-{seen[key]}"
                        nodes[part[0][0]] = coords[0]
                        nodes[part[-1][0]] = coords[-1]
                        segs.append((key, o.id, part[0][0], part[-1][0], t.get("name:en") or t.get("name"), t.get("ref"), hw, t.get("surface"),
                                     layer, tun, bri, acc[4], *acc[:4], json.dumps(tags), SRC, LineString(coords).wkb_hex))
            elif ww in WATERWAYS and len(o.nodes) > 1:
                try:
                    drains.append((f"w{o.id}", t.get("name:en") or t.get("name"), ww, t.get("tunnel") not in (None, "no"), SRC, wkbf.create_linestring(o)))
                except Exception:  # noqa: invalid geometry in source
                    skipped["bad_waterway"] += 1
            if not o.is_closed() or not (t.get("name:en") or t.get("name")):
                continue
            if t.get("amenity") in ("hospital", "university", "college", "bus_station") or t.get("shop") == "mall" or t.get("tourism") in ("attraction", "museum", "zoo"):
                ll = [(n.lon, n.lat) for n in o.nodes if n.location.valid()]
                if ll:
                    places.append((f"w{o.id}", t.get("name:en") or t["name"], t.get("amenity") or t.get("shop") or t.get("tourism"), "landmark", 60,
                                   sum(p[0] for p in ll) / len(ll), sum(p[1] for p in ll) / len(ll)))
        elif o.is_area():
            kind = t.get("water") or ("water" if t.get("natural") == "water" else None) or \
                (t.get("landuse") if t.get("landuse") in ("reservoir", "basin") else None) or \
                ("wetland" if t.get("natural") == "wetland" else None)
            if kind:
                try:
                    g = wkbf.create_multipolygon(o)
                except Exception:  # noqa
                    skipped["bad_water_polygon"] += 1
                    continue
                oid = f"{'w' if o.from_way() else 'r'}{o.orig_id()}"
                nm = t.get("name:en") or t.get("name")
                water.append((oid, nm, kind, SRC, g))
                if nm:
                    c = swkb.loads(g, hex=True).representative_point()
                    places.append((oid, nm, kind, "water", 58, c.x, c.y))
    print(f"pass 2: {len(segs)} segments, {len(nodes)} nodes, {len(water)} water, {len(drains)} drains, {len(places)} places, skipped {dict(skipped)} ({time.time() - t0:.0f}s)")

    hdr = osmium.io.Reader(path).header()
    snap = hdr.get("osmosis_replication_timestamp") or hdr.get("timestamp") or None
    if not snap:
        side = pbf.with_suffix("").with_suffix("").parent / "SNAPSHOT"
        snap = side.read_text().strip() if side.exists() else None
    with db.connect(autocommit=True) as conn:
        db.migrate(conn)
        with conn.transaction():
            cur = conn.cursor()
            cur.execute("DELETE FROM underpasses WHERE record_kind='osm_mapped'")
            cur.execute("TRUNCATE underpass_edges, road_susceptibility, road_segments, road_nodes, water_bodies, drainage_network, places")
            cur.execute("""INSERT INTO data_sources(source_id,name,organisation,source_url,license,snapshot_at,checksum,meta)
                VALUES ('osm','OpenStreetMap Karnataka extract, clipped to 77.3,12.7,77.9,13.3','OpenStreetMap contributors (extract: OpenStreetMap France)',
                'https://download.openstreetmap.fr/extracts/asia/india/karnataka-latest.osm.pbf','ODbL-1.0',%s,%s,%s)
                ON CONFLICT (source_id) DO UPDATE SET snapshot_at=EXCLUDED.snapshot_at, checksum=EXCLUDED.checksum, meta=EXCLUDED.meta, ingested_at=now()""",
                        (snap, sha, json.dumps({"skipped": dict(skipped)})))
            deg = Counter()
            for s in segs:
                deg[s[2]] += 1
                deg[s[3]] += 1
            with cur.copy("COPY road_nodes(node_id,degree,geometry) FROM STDIN") as cp:
                for nid, (x, y) in nodes.items():
                    cp.write_row((nid, deg[nid], f"SRID=4326;POINT({x} {y})"))
            cur.execute("CREATE TEMP TABLE s (LIKE road_segments INCLUDING DEFAULTS) ON COMMIT DROP")
            cur.execute("ALTER TABLE s ALTER length_m DROP NOT NULL")
            with cur.copy("COPY s(segment_id,osm_way_id,from_node,to_node,name,ref,road_class,surface,layer,is_tunnel,is_bridge,oneway,"
                          "foot_forward,foot_backward,car_forward,car_backward,tags,source_id,geometry) FROM STDIN") as cp:
                for s in segs:
                    cp.write_row(s)
            cur.execute("""INSERT INTO road_segments SELECT segment_id,osm_way_id,from_node,to_node,name,ref,road_class,surface,layer,is_tunnel,is_bridge,oneway,
                foot_forward,foot_backward,car_forward,car_backward, ST_Length(ST_SetSRID(geometry,4326)::geography), NULL, NULL, tags, source_id, ST_SetSRID(geometry,4326)
                FROM s WHERE ST_Intersects(ST_SetSRID(geometry,4326), ST_MakeEnvelope(77.3,12.7,77.9,13.3,4326))""")
            cur.execute("DELETE FROM road_nodes n WHERE NOT EXISTS (SELECT 1 FROM road_segments r WHERE n.node_id IN (r.from_node)) AND NOT EXISTS (SELECT 1 FROM road_segments r WHERE n.node_id = r.to_node)")
            cur.executemany("INSERT INTO water_bodies VALUES (%s,%s,%s,%s,ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(%s::geometry,4326)),3))) ON CONFLICT DO NOTHING", water)
            cur.executemany("INSERT INTO drainage_network(drain_id,name,kind,is_tunnel,source_id,geometry) VALUES (%s,%s,%s,%s,%s,ST_SetSRID(%s::geometry,4326)) ON CONFLICT DO NOTHING", drains)
            cur.executemany("""INSERT INTO places(place_id,name,kind,category,rank,source_id,geometry) VALUES (%s,%s,%s,%s,%s,'osm',ST_SetSRID(ST_MakePoint(%s,%s),4326))
                ON CONFLICT DO NOTHING""", places)
            cur.execute("DELETE FROM places WHERE NOT ST_Intersects(geometry, ST_MakeEnvelope(77.3,12.7,77.9,13.3,4326))")
            cur.execute("DELETE FROM water_bodies WHERE NOT ST_Intersects(geometry, ST_MakeEnvelope(77.3,12.7,77.9,13.3,4326))")
            cur.execute("DELETE FROM drainage_network WHERE NOT ST_Intersects(geometry, ST_MakeEnvelope(77.3,12.7,77.9,13.3,4326))")
            # named roads -> one search entry per contiguous cluster of same-named segments
            cur.execute("""INSERT INTO places(place_id,name,kind,category,rank,source_id,bbox,geometry)
                SELECT 'road:'||min(segment_id), name, mode() WITHIN GROUP (ORDER BY road_class), 'road',
                       CASE WHEN bool_or(road_class IN ('motorway','trunk','primary','secondary')) THEN 64 ELSE 40 END, 'osm',
                       ARRAY[ST_XMin(ST_Extent(geometry)),ST_YMin(ST_Extent(geometry)),ST_XMax(ST_Extent(geometry)),ST_YMax(ST_Extent(geometry))],
                       ST_PointOnSurface(ST_Collect(geometry))
                FROM (SELECT segment_id,name,road_class,geometry, ST_ClusterDBSCAN(geometry,0.004,1) OVER (PARTITION BY name) c FROM road_segments WHERE name IS NOT NULL) q
                GROUP BY name, c ON CONFLICT DO NOTHING""")
        for t in ("road_nodes", "road_segments", "water_bodies", "drainage_network", "places"):
            conn.execute(f"ANALYZE {t}")
            print(t, conn.execute(f"SELECT count(*) FROM {t}").fetchone()[0])
    print(f"done in {time.time() - t0:.0f}s")


if __name__ == "__main__":
    main(sys.argv[1])
