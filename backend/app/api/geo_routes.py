"""Contract v5: geo features, navigation, simulation, live events."""
from typing import Annotated, Literal, Optional, Union

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, ConfigDict, Field, model_validator

from ..geo import db, events, features as ft, graphhopper as gh, nav, rainfall, scenario
from ..schemas import CategoryIn, LatLng, Severity
from ..services import routing
from ..services.geo import iso, parse_dt, utcnow

router = APIRouter(prefix="/api/v1")
Profile = Literal["foot", "car"]
Objective = Literal["fastest", "balanced", "lower_risk"]
Frac = Annotated[float, Field(ge=0, le=1)]
Lat, Lng = Annotated[float, Field(ge=12.7, le=13.3)], Annotated[float, Field(ge=77.3, le=77.9)]


class _Ev(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Area(_Ev):
    lat: Lat
    lng: Lng
    radius_m: float = Field(ge=200, le=30000)


class HeavyRain(_Ev):
    type: Literal["heavy_rainfall"]
    mm_per_h: float = Field(ge=0, le=200)
    duration_h: int = Field(ge=1, le=24)
    area: Optional[Area] = None


class UnderpassBlocked(_Ev):
    type: Literal["underpass_blocked"]
    underpass_id: str = Field(min_length=1, max_length=120)


class Waterlogging(_Ev):
    type: Literal["road_waterlogging"]
    segment_ids: Optional[list[str]] = Field(default=None, max_length=50)
    fraction_on_route: Optional[Frac] = None
    closes: bool = True
    hazard: Frac = 0.6

    @model_validator(mode="after")
    def one(self):
        if bool(self.segment_ids) == (self.fraction_on_route is not None):
            raise ValueError("give either segment_ids or fraction_on_route")
        return self


class Drainage(_Ev):
    type: Literal["drainage_failure"]
    lat: Optional[Lat] = None
    lng: Optional[Lng] = None
    on_route: bool = False
    radius_m: float = Field(ge=100, le=3000)

    @model_validator(mode="after")
    def one(self):
        if self.on_route == (self.lat is not None and self.lng is not None):
            raise ValueError("give either lat and lng, or on_route: true")
        return self


class _Placed(_Ev):
    lat: Optional[Lat] = None
    lng: Optional[Lng] = None
    fraction_on_route: Optional[Frac] = None

    @model_validator(mode="after")
    def one(self):
        if (self.fraction_on_route is not None) == (self.lat is not None and self.lng is not None):
            raise ValueError("give either lat and lng, or fraction_on_route")
        return self


class SimReport(_Placed):
    type: Literal["community_report"]
    category: CategoryIn = "waterlogging"
    severity: Severity = "medium"
    corroborated: bool = False


class Conflict(_Placed):
    type: Literal["conflicting_reports"]


class SourceOff(_Ev):
    type: Literal["data_source_unavailable"]
    sources: list[Literal["weather", "reports", "historical"]] = Field(min_length=1, max_length=3)


Event = Annotated[Union[HeavyRain, UnderpassBlocked, Waterlogging, Drainage, SimReport, Conflict, SourceOff], Field(discriminator="type")]


class NavReq(BaseModel):
    start: LatLng
    end: LatLng
    profile: Profile = "foot"
    objective: Objective = "balanced"
    departure_time: Optional[str] = None
    alternatives: int = Field(default=3, ge=1, le=3)
    rain_basis: Literal["auto", "forecast", "historical"] = "auto"


class SimReq(BaseModel):
    start: LatLng
    end: LatLng
    profile: Profile = "car"
    objective: Objective = "balanced"
    events: list[Event] = Field(min_length=1, max_length=8)


def _pts(b):
    for p in (b.start, b.end):
        if not routing.in_bbox(p.lat, p.lng):
            raise HTTPException(422, "Start and end must be inside the Bengaluru service area.")
    return (b.start.lat, b.start.lng), (b.end.lat, b.end.lng)


def _when(s: Optional[str]):
    if not s:
        return utcnow()
    try:
        return parse_dt(s)
    except ValueError:
        raise HTTPException(422, "Time must be an ISO-8601 timestamp.")


def install_errors(app):
    @app.exception_handler(db.GeoUnavailable)
    async def _geo(_, e):
        return JSONResponse(status_code=503, content={"detail": f"The map data service is unavailable. {e}", "code": "GEO_UNAVAILABLE"})

    @app.exception_handler(gh.NoRoute)
    async def _nr(_, e):
        return JSONResponse(status_code=404, content={"detail": "No road route connects these two points.", "code": "NO_ROUTE"})


@router.get("/geo/status", tags=["geo"])
async def geo_status():
    return await ft.status()


@router.get("/geo/features", tags=["geo"])
async def geo_features(bbox: str, layers: str = "underpasses,incidents,reports"):
    try:
        w, s, e, n = (float(x) for x in bbox.split(","))
        assert -180 <= w < e <= 180 and -90 <= s < n <= 90
    except (ValueError, AssertionError):
        raise HTTPException(422, "bbox must be west,south,east,north.")
    ls = {x for x in layers.split(",") if x}
    if not ls or ls - {"underpasses", "incidents", "reports"}:
        raise HTTPException(422, "layers must be a subset of underpasses,incidents,reports.")
    return await ft.features(max(w, 77.3), max(s, 12.7), min(e, 77.9), min(n, 13.3), ls)


@router.get("/geo/incidents/{iid}", tags=["geo"])
async def geo_incident(iid: str):
    return await ft.incident(iid) or _404("Incident")


@router.get("/geo/underpasses/{uid}", tags=["geo"])
async def geo_underpass(uid: str):
    return await ft.underpass(uid) or _404("Underpass")


@router.get("/geo/segments/{sid}", tags=["geo"])
async def geo_segment(sid: str, at: Optional[str] = None, rain_mm: Optional[float] = Query(None, ge=0, le=200)):
    return await ft.segment(sid, _when(at), rain_mm) or _404("Road segment")


def _404(what):
    raise HTTPException(404, f"{what} not found.")


@router.get("/geo/search", tags=["geo"])
async def geo_search(q: str = Query(min_length=2, max_length=80), limit: int = Query(8, ge=1, le=20), lat: Optional[float] = None, lng: Optional[float] = None):
    return await ft.search(q, limit, lat, lng)


@router.get("/geo/snap", tags=["geo"])
async def geo_snap(lat: float, lng: float, profile: Profile = "foot"):
    r = await nav.nearest(lat, lng, profile, 500)
    if not r:
        raise HTTPException(404, "No accessible road within 500 m.")
    p = await db.one("SELECT ST_X(c) x, ST_Y(c) y FROM (SELECT ST_ClosestPoint(geometry, ST_SetSRID(ST_MakePoint(%s,%s),4326)) c FROM road_segments WHERE segment_id=%s) q", (lng, lat, r["segment_id"]))
    return {"requested": {"lat": lat, "lng": lng}, "snapped": {"lat": p["y"], "lng": p["x"]}, "distance_m": round(r["dist"], 1), "segment_id": r["segment_id"], "name": r["name"]}


@router.get("/geo/rainfall", tags=["geo"])
async def geo_rainfall():
    return await rainfall.geojson()


@router.post("/nav/route", tags=["navigation"])
async def nav_route(b: NavReq):
    s, e = _pts(b)
    return await nav.navigate(s, e, b.profile, b.objective, _when(b.departure_time), b.alternatives, b.rain_basis)


@router.get("/sim/presets", tags=["simulation"])
async def sim_presets():
    return {"presets": scenario.PRESETS, "event_types": [{"type": t, "label": l, "description": d} for t, l, d in scenario.EVENT_TYPES], "engine_version": scenario.ENGINE_VERSION}


@router.post("/sim/run", tags=["simulation"])
async def sim_run(b: SimReq):
    s, e = _pts(b)
    return await scenario.run(s, e, b.profile, b.objective, [ev.model_dump(exclude_none=True) for ev in b.events])


@router.get("/sim/state-hash", tags=["simulation"])
async def sim_hash():
    return await scenario.state_hash()


@router.get("/sim/runs", tags=["simulation"])
async def sim_runs(limit: int = Query(20, ge=1, le=100)):
    rs = await db.rows("SELECT run_id, created_at, result->'route_changed' route_changed, result->>'decision' decision, scenario_inputs->'events' events FROM simulation_runs ORDER BY created_at DESC, run_id LIMIT %s", (limit,))
    return {"runs": [r | {"created_at": iso(r["created_at"])} for r in rs]}


@router.get("/sim/runs/{run_id}", tags=["simulation"])
async def sim_get(run_id: str):
    r = await db.one("SELECT result FROM simulation_runs WHERE run_id=%s", (run_id,))
    return r["result"] if r else _404("Simulation run")


@router.get("/events", tags=["live"])
async def live_events(request: Request):
    return StreamingResponse(events.stream(request), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})
