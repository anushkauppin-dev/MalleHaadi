from datetime import date, timedelta
from typing import Optional

from fastapi import APIRouter, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ValidationError

from .. import config as C
from ..models import store
from ..schemas import (LatLng, Underpass, UnderpassDetail, EvaluateRequest, EvaluationResponse, HistoricalLocation, Report, ReportCreate, RoutesResponse,
                       Weather, WeatherCollection, WeatherHistory, WeatherLocation)
from ..services import (simulation, underpasses as ug_svc, community, geocoding, historical, journeys, media, reports as rs, routing, vision,
                        weather as wx)
from ..services.geo import iso, parse_dt, utcnow
from ..websocket.manager import manager

router = APIRouter(prefix="/api/v1")


class SimScenario(BaseModel):
    type: str
    params: dict = {}


class SimulateRequest(BaseModel):
    start: LatLng
    end: LatLng
    start_name: Optional[str] = None
    end_name: Optional[str] = None
    scenarios: list[SimScenario]


def _check_coords(*pts):
    for lat, lng in pts:
        if not routing.in_bbox(lat, lng):
            raise HTTPException(400, "Coordinates must be within the Bengaluru area (lat 12.7-13.3, lng 77.3-77.9).")


def _unprocessable(msg: str, field: str = "body"):
    return JSONResponse(status_code=422, content={"detail": msg, "errors": [{"loc": ["body", field], "msg": msg, "type": "value_error"}]})


@router.get("/health", tags=["meta"], summary="Health check")
async def health():
    return {"status": "ok", "time": iso(utcnow()), "routing_provider": routing.configured_provider(),
            "vision_provider": vision.provider_name(), "weather_provider": "open-meteo",
            "geocoder": "open-meteo+nominatim", "ws_clients": len(manager.clients) + manager.room_count(),
            "demo_mode": C.DEMO_MODE, "reports": len(store.reports), "journeys": len(store.journeys), "underpasses": len(ug_svc.records())}


# ---------------- geocoding / places ----------------
@router.get("/geocode", tags=["places"], summary="Search places in Bengaluru (Open-Meteo, Nominatim, gazetteer)")
async def geocode(q: str = Query(..., min_length=1, max_length=120), limit: int = Query(6, ge=1, le=15)):
    return await geocoding.geocode(q, limit)


@router.get("/places/popular", tags=["places"], summary="Default origin and popular Bengaluru places")
async def popular_places():
    return geocoding.popular()


# ---------------- routing ----------------
@router.get("/routes", response_model=RoutesResponse, tags=["routes"], summary="Walking route alternatives")
async def get_routes(start_lat: float, start_lng: float, end_lat: float, end_lng: float):
    _check_coords((start_lat, start_lng), (end_lat, end_lng))
    routes, provider, note = await routing.fetch_routes((start_lat, start_lng), (end_lat, end_lng))
    return RoutesResponse(routes=routes, provider=provider, provider_note=note)


@router.post("/routes/evaluate", response_model=EvaluationResponse, tags=["routes"],
             summary="Fetch routes and evaluate segments with ground, historical and weather evidence")
async def evaluate(body: EvaluateRequest):
    _check_coords((body.start.lat, body.start.lng), (body.end.lat, body.end.lng))
    if body.departure_time:
        try:
            parse_dt(body.departure_time)
        except ValueError:
            return _unprocessable("departure_time: must be an ISO-8601 timestamp", "departure_time")
    return await journeys.evaluate(body.start, body.end, body.start_name, body.end_name, body.departure_time)


@router.get("/assessment/{journey_id}", response_model=EvaluationResponse, tags=["routes"],
            summary="Latest evaluation for a journey")
async def assessment(journey_id: str):
    res = journeys.get(journey_id)
    if res is None:
        raise HTTPException(404, "Journey not found.")
    return res


# ---------------- underpasses ----------------
async def _build_underpasses():
    now = utcnow()
    reports = community.refresh_all(now)
    recs = ug_svc.records()
    fr = await wx.fetch_points([(u.latitude, u.longitude) for u in recs])
    out = []
    for u in recs:
        pd = fr.points.get(wx.dedupe_key(u.latitude, u.longitude))
        note = ug_svc.weather_note(wx.hourly_rows(pd), wx.local_now_key(pd)) if pd else None
        out.append(ug_svc.build(u, reports, now, note))
    return out, reports


@router.get("/underpasses", tags=["underpasses"], summary="Documented historically vulnerable underpasses with current status")
async def list_underpasses(area: Optional[str] = None, type: Optional[str] = None, status: Optional[str] = None):
    items, _ = await _build_underpasses()
    if area:
        items = [u for u in items if (u.area or "").lower() == area.lower()]
    if type:
        items = [u for u in items if u.type == type]
    if status:
        items = [u for u in items if u.current_status == status]
    return {"underpasses": [u.model_dump() for u in items], "total": len(items), "last_updated": ug_svc.last_updated(),
            "disclaimer": ug_svc.DISCLAIMER}


@router.get("/underpasses/{underpass_id}", response_model=UnderpassDetail, tags=["underpasses"], summary="One underpass with nearby reports")
async def get_underpass(underpass_id: str):
    items, reports = await _build_underpasses()
    u = next((x for x in items if x.id == underpass_id), None)
    if u is None:
        raise HTTPException(404, "Underpass not found.")
    by_id = {r.id: r for r in reports}
    return UnderpassDetail(**u.model_dump(), nearby_reports=[by_id[i] for i in u.nearby_report_ids if i in by_id])


# ---------------- simulation ----------------
@router.get("/simulate/scenarios", tags=["simulation"], summary="Available what-if scenarios")
async def simulate_scenarios():
    return {"scenarios": simulation.SCENARIOS}


@router.post("/simulate", tags=["simulation"], summary="Run what-if scenarios on the real engine (nothing stored or broadcast)")
async def simulate(body: SimulateRequest):
    _check_coords((body.start.lat, body.start.lng), (body.end.lat, body.end.lng))
    try:
        res = await simulation.run(body.start, body.end, body.start_name, body.end_name,
                                   [sc.model_dump() for sc in body.scenarios])
    except simulation.SimError as e:
        return _unprocessable(str(e), "scenarios")
    return res


# ---------------- weather ----------------
@router.get("/weather", response_model=Weather, tags=["weather"], summary="Current weather and 12h forecast at a point")
async def weather(lat: float = Query(13.1337, ge=-90, le=90), lng: float = Query(77.5682, ge=-180, le=180)):
    return await wx.get_weather(lat, lng)


@router.get("/weather/locations", tags=["weather"], summary="Weather sampling locations across Bengaluru")
async def weather_locations():
    return {"locations": [WeatherLocation(**l).model_dump() for l in wx.locations()]}


@router.get("/weather/collection", response_model=WeatherCollection, tags=["weather"],
            summary="Collected Open-Meteo forecast for all sampling locations (10 min cache)")
async def weather_collection(refresh: bool = False):
    return await wx.get_collection(refresh)


@router.get("/weather/history", response_model=WeatherHistory, tags=["weather"],
            summary="Historical reanalysis rainfall (Open-Meteo archive); not live and not flood evidence")
async def weather_history(lat: float = Query(13.1337, ge=-90, le=90), lng: float = Query(77.5682, ge=-180, le=180),
                          start_date: Optional[str] = None, end_date: Optional[str] = None):
    try:
        end = date.fromisoformat(end_date) if end_date else utcnow().date() - timedelta(days=6)
        start = date.fromisoformat(start_date) if start_date else end - timedelta(days=6)
    except ValueError:
        return _unprocessable("start_date/end_date must be YYYY-MM-DD", "start_date")
    if start > end:
        return _unprocessable("start_date must not be after end_date", "start_date")
    today = utcnow().date()
    if end > today or start > today:
        return _unprocessable(f"Archive data only covers dates up to today ({today.isoformat()}); future dates are not supported. "
                              "Use /weather/collection for forecasts.", "end_date")
    if start < date(1940, 1, 1):
        return _unprocessable("Archive data starts at 1940-01-01.", "start_date")
    if (end - start).days + 1 > C.HIST_WEATHER_MAX_DAYS:
        return _unprocessable(f"Range too long (max {C.HIST_WEATHER_MAX_DAYS} days)", "end_date")
    return await wx.get_history(lat, lng, start.isoformat(), end.isoformat())


# ---------------- historical ----------------
@router.get("/historical-locations", tags=["historical"], summary="Historical flood/waterlogging records (filterable)")
async def historical_list(area: Optional[str] = None, hazard_type: Optional[str] = None, risk_level: Optional[str] = None):
    locs = historical.filter_locations(area, hazard_type, risk_level)
    return {"locations": [l.model_dump() for l in locs], "total": len(locs),
            "last_updated": historical.last_updated(), "disclaimer": historical.DISCLAIMER}


@router.get("/historical-locations/summary", tags=["historical"], summary="Counts and filter values for historical records")
async def historical_summary():
    return historical.summary()


@router.get("/historical-locations/{location_id}", response_model=HistoricalLocation, tags=["historical"],
            summary="One historical record")
async def historical_get(location_id: str):
    h = historical.get(location_id)
    if h is None:
        raise HTTPException(404, "Historical location not found.")
    return h


# ---------------- reports ----------------
@router.get("/reports", tags=["reports"], summary="List reports (newest first)")
async def list_reports(lat: Optional[float] = None, lng: Optional[float] = None, radius_km: Optional[float] = Query(None, gt=0),
                       limit: Optional[int] = Query(None, ge=1, le=1000), category: Optional[str] = None,
                       status: Optional[str] = None, area: Optional[str] = None, client_id: Optional[str] = None):
    items, total = community.query(utcnow(), lat, lng, radius_km, limit, category, status, area, client_id)
    return {"reports": [r.model_dump() for r in items], "total": total}


@router.get("/reports/stats", tags=["reports"], summary="Report statistics")
async def report_stats():
    return community.stats(utcnow())


@router.get("/reports/{report_id}", response_model=Report, tags=["reports"], summary="One report")
async def get_report(report_id: str):
    rep = store.reports.get(report_id)
    if rep is None:
        raise HTTPException(404, "Report not found.")
    return community.refresh(rep, utcnow())


@router.post("/reports/analyze", tags=["reports"], summary="Upload an image and analyze it (does not create a report)")
async def analyze(image: UploadFile = File(...)):
    img = await media.store_upload(image)
    analysis = await rs.analyze(img)
    if analysis.hazard_detected:
        await manager.broadcast("hazard.detected", {
            "image_url": img.url, "category": analysis.category, "severity": analysis.severity,
            "confidence": analysis.confidence, "is_fallback": analysis.is_fallback,
            "latitude": None, "longitude": None, "timestamp": iso(utcnow())})
    return {"image_url": img.url, "analysis": analysis.model_dump()}


@router.post("/reports", response_model=Report, status_code=201, tags=["reports"],
             summary="Create a report (multipart with optional image, or JSON)")
async def create_report(request: Request):
    ctype = request.headers.get("content-type", "")
    upload = None
    try:
        if ctype.startswith("multipart/form-data"):
            form = await request.form()
            payload = {k: form.get(k) for k in ("category", "severity", "latitude", "longitude", "description",
                                                "observation", "location_source", "captured_at", "client_id")
                       if form.get(k) not in (None, "")}
            upload = form.get("image")
        elif ctype and "json" not in ctype.lower():
            raise HTTPException(415, "Use multipart/form-data or JSON")
        else:
            try:
                payload = await request.json()
            except Exception:  # noqa
                raise HTTPException(400, "Invalid JSON body.")
        if isinstance(payload, dict) and not payload.get("client_id") and request.headers.get("x-client-id"):
            payload = {**payload, "client_id": request.headers["x-client-id"]}
        body = ReportCreate.model_validate(payload)
    except ValidationError as e:
        msg = "; ".join(f"{'.'.join(str(x) for x in er['loc'])}: {er['msg']}" for er in e.errors())
        return JSONResponse(status_code=422, content={"detail": msg, "errors": [
            {"loc": ["body", *er["loc"]], "msg": er["msg"], "type": er["type"]} for er in e.errors()]})
    if not routing.in_bbox(body.latitude, body.longitude):
        return _unprocessable("latitude/longitude: must be within the Bengaluru area (lat 12.7-13.3, lng 77.3-77.9)", "latitude")
    if body.captured_at:
        try:
            parse_dt(body.captured_at)
        except ValueError:
            return _unprocessable("captured_at: must be an ISO-8601 timestamp", "captured_at")
    img = None
    if upload is not None and hasattr(upload, "read"):
        img = await media.store_upload(upload)
    return await rs.create_report(body, img)


async def _vote(report_id: str, action: str, request: Request):
    rep = store.reports.get(report_id)
    if rep is None:
        raise HTTPException(404, "Report not found.")
    cid = (request.headers.get("x-client-id") or "").strip() or None
    if cid is not None and not 16 <= len(cid) <= 128:
        raise HTTPException(422, "X-Client-Id must be 16 to 128 characters.")
    try:
        return await rs.vote(rep, action, cid)
    except rs.VoteRefused as e:
        raise HTTPException(409, str(e))


@router.post("/reports/{report_id}/verify", response_model=Report, tags=["reports"],
             summary="Verify a report (legacy body {action:'dispute'} still accepted)")
async def verify(report_id: str, request: Request):
    action = "verify"
    try:
        data = await request.json()
        if isinstance(data, dict) and data.get("action") in ("verify", "dispute"):
            action = data["action"]
    except Exception:  # noqa
        pass
    return await _vote(report_id, action, request)


@router.post("/reports/{report_id}/dispute", response_model=Report, tags=["reports"], summary="Dispute a report")
async def dispute(report_id: str, request: Request):
    return await _vote(report_id, "dispute", request)


@router.post("/demo/reset", tags=["demo"], summary="Reset reports to fresh seed data")
async def demo_reset():
    if not C.DEMO_MODE:
        raise HTTPException(403, "Demo reset is disabled: it deletes stored reports and photos. Start the API with DEMO_MODE=1 to enable it.")
    for f in C.UPLOAD_DIR.glob("*"):
        if f.is_file() and f.name != ".gitkeep":
            f.unlink(missing_ok=True)
    await rs.reset()
    return {"ok": True}
