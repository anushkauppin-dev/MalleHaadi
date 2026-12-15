"""Task 1: a route is evaluated from weather, history, underpasses and (if any) reports. No reports = UNKNOWN ground conditions:
not blocked, not clear, still eligible. Runs the real journeys.assess with a fake weather feed (no network)."""
import asyncio
from datetime import datetime, timedelta, timezone

from app.models import store
from app.schemas import CollectionApiStatus, LatLng, Report, RouteGeometry
from app.services import journeys, weather as wx
from app.services.geo import iso

NOW = datetime(2026, 12, 15, 12, 0, tzinfo=timezone.utc)
LAT, LNG = 13.0, 77.58                      # no documented underpass nearby
START, END = LatLng(lat=LAT, lng=LNG - 0.005), LatLng(lat=LAT, lng=LNG + 0.005)
KR = (12.9737755, 77.5867274)               # KR Circle underpass (documented, app/data/underpasses.json)


def _route(rid, label, coords, dist, dur):
    return RouteGeometry(id=rid, label=label, distance_m=dist, duration_s=dur, coordinates=coords, source="osrm")


def two_routes(lat=LAT, lng=LNG):
    a = _route("A", "Route A", [[lat, lng - 0.005], [lat, lng], [lat, lng + 0.005]], 1100, 800)
    b = _route("B", "Route B", [[lat, lng - 0.005], [lat + 0.004, lng], [lat, lng + 0.005]], 1500, 1100)
    return [a, b]


def feed(mm):
    """Fake Open-Meteo: a constant precipitation (mm/h) in every hour, or None for 'provider returned no values'; 'down' = unavailable."""
    async def fake(points, force=False, allow_stale=False):
        unique, _ = wx.dedupe_points(points)
        st = CollectionApiStatus(ok=mm != "down", requested_points=len(points), deduplicated_points=len(unique), url="x",
                                 error="down" if mm == "down" else None)
        if mm == "down":
            return wx.FetchResult({}, st, {}, False)
        out = {}
        for k, ll in unique.items():
            rows = []
            for h in range(-24, 49):
                t = (NOW + timedelta(hours=h, seconds=19800)).strftime("%Y-%m-%dT%H:00")
                rows.append({"time": t, "precipitation": mm, "rain": mm, "precipitation_probability": None if mm is None else 70,
                             "temperature_2m": 24, "weather_code": None, "wind_speed_10m": 5, "relative_humidity_2m": 80})
            out[k] = wx.PointData(requested=ll, returned=(ll[0], ll[1], 900.0), current={}, hourly=rows, utc_offset=19800, timezone="Asia/Kolkata")
        return wx.FetchResult(out, st, {}, False)
    return fake


def evaluate(monkeypatch, mm, reports=(), routes=None):
    monkeypatch.setattr(wx, "fetch_points", feed(mm))
    store.reports.clear()
    for r in reports:
        store.reports[r.id] = r
    routes = routes or two_routes()
    return asyncio.run(journeys.assess(routes, "osrm", None, "jny_test", START, END, None, None, NOW, now=NOW))


def rep(i, cat="waterlogging", sev="medium", mins=10, obs="hazard", sha=None, verify=0, lng=LNG, lat=LAT):
    return Report(id=i, category=cat, severity=sev, latitude=lat, longitude=lng, description="", created_at=iso(NOW - timedelta(minutes=mins)),
                  source="community", observation=obs, image_sha256=sha, verify_count=verify)


def by(resp, rid):
    return next(r for r in resp.routes if r.id == rid)


# ---- no reports ----
def test_no_reports_no_rain_recommends_with_limited_evidence(monkeypatch):
    resp = evaluate(monkeypatch, 0.0)
    a = by(resp, "A")
    assert resp.recommended_route_id == "A" and not resp.no_safe_recommendation
    assert a.status == "UNKNOWN" and a.eligible and a.limited_evidence and a.recommended        # unknown, not CLEAR, not BLOCKED
    assert resp.recommendation_basis == "limited_evidence" and resp.limited_evidence
    assert "limited live ground evidence" in resp.recommendation_summary
    assert "No recent community reports were available" in resp.recommendation_summary
    assert "No rain is forecast" in resp.recommendation_summary
    assert "not confirmed clear" in resp.recommendation_summary
    assert any("No recent community reports" in m for m in resp.missing_evidence)
    assert not any("forecast" in m.lower() for m in resp.missing_evidence)                      # weather IS available


def test_no_reports_moderate_rain_evaluates_weather_but_never_blocks(monkeypatch):
    resp = evaluate(monkeypatch, 3.0)
    a = by(resp, "A")
    assert a.route_weather.exposure.level == "moderate" and a.status == "UNKNOWN" and a.eligible
    assert "Moderate rain is forecast along part of the route" in resp.recommendation_summary
    assert a.risk_penalty_s > 0 and a.score > a.duration_s                                       # exposure enters the ranking
    assert resp.recommended_route_id == "A"                                                      # rain alone does not block


def test_no_reports_heavy_rain_still_eligible(monkeypatch):
    resp = evaluate(monkeypatch, 9.0)
    assert by(resp, "A").route_weather.exposure.level == "heavy" and resp.recommended_route_id == "A"
    assert "Heavy rain is forecast" in resp.recommendation_summary
    assert by(resp, "A").status == "UNKNOWN"                                                     # not blocked, not clear


def test_missing_weather_is_unknown_not_zero(monkeypatch):
    for mm in ("down", None):
        resp = evaluate(monkeypatch, mm)
        a = by(resp, "A")
        assert a.route_weather.exposure.level == "unknown" and a.risk_penalty_s == 0.0
        assert resp.recommended_route_id == "A"                                                  # still eligible
        assert "weather exposure is unknown" in resp.recommendation_summary
        assert any("forecast was unavailable" in m for m in resp.missing_evidence)
        assert "No rain is forecast" not in resp.recommendation_summary                          # never presented as dry


def test_no_reports_vulnerable_underpass_warns(monkeypatch):
    lat, lng = KR
    routes = [_route("A", "Route A", [[lat, lng - 0.005], [lat, lng], [lat, lng + 0.005]], 1100, 800),
              _route("B", "Route B", [[lat, lng - 0.005], [lat + 0.006, lng], [lat, lng + 0.005]], 1500, 1100)]
    resp = evaluate(monkeypatch, 0.0, routes=routes)
    a = by(resp, "A")
    assert a.underpasses and "KR Circle underpass" in a.warnings[0] and "does not mean it is flooded now" in a.warnings[0]
    assert resp.recommended_route_id == "A" and "historically vulnerable underpass is present" in resp.recommendation_summary
    assert not by(resp, "B").underpasses and not by(resp, "B").warnings


def test_heavy_rain_and_vulnerable_underpass_prefers_alternative(monkeypatch):
    lat, lng = KR
    routes = [_route("A", "Route A", [[lat, lng - 0.005], [lat, lng], [lat, lng + 0.005]], 1100, 800),
              _route("B", "Route B", [[lat, lng - 0.005], [lat + 0.006, lng], [lat, lng + 0.005]], 1500, 1100)]
    resp = evaluate(monkeypatch, 9.0, routes=routes)
    assert by(resp, "A").risk_penalty_s > by(resp, "B").risk_penalty_s
    assert resp.recommended_route_id == "B"                                                      # slower but avoids the underpass
    assert by(resp, "A").eligible and by(resp, "A").rank == 2                                    # the underpass route is not banned


# ---- reports ----
def test_single_unverified_report_marks_segment_uncertain_and_alternative_is_recommended(monkeypatch):
    resp = evaluate(monkeypatch, 0.0, [rep("r1", "waterlogging", "medium")])
    a = by(resp, "A")
    assert a.status == "UNCERTAIN" and not a.eligible and a.score is None and "not yet confirmed" in a.ineligible_reason
    assert any(s.status == "UNCERTAIN" for s in a.segments)
    assert resp.recommended_route_id == "B" and by(resp, "B").status == "UNKNOWN"                # alternative route available


def test_all_routes_uncertain_gives_no_recommendation(monkeypatch):
    rs = [rep("r1", lng=LNG), rep("r2", lat=LAT + 0.004)]
    resp = evaluate(monkeypatch, 0.0, rs)
    assert resp.recommended_route_id is None and resp.no_safe_recommendation
    assert "No safe recommendation" in resp.recommendation_summary


def test_multiple_independent_critical_reports_block(monkeypatch):
    rs = [rep("r1", "blocked_pedestrian_path", "high", sha="a"), rep("r2", "blocked_pedestrian_path", "high", sha="b")]
    resp = evaluate(monkeypatch, 0.0, rs)
    assert by(resp, "A").status == "BLOCKED" and not by(resp, "A").eligible
    assert resp.recommended_route_id == "B"


def test_duplicate_images_do_not_corroborate(monkeypatch):
    rs = [rep("r1", "blocked_pedestrian_path", "high", sha="a"), rep("r2", "blocked_pedestrian_path", "high", sha="a")]
    rs[1].duplicate_of = "r1"
    resp = evaluate(monkeypatch, 0.0, rs)
    assert by(resp, "A").status == "UNCERTAIN"


def test_conflicting_reports_are_uncertain(monkeypatch):
    rs = [rep("r1", "waterlogging", "medium"), rep("r2", "other", "low", obs="passable")]
    resp = evaluate(monkeypatch, 0.0, rs)
    a = by(resp, "A")
    assert a.status == "UNCERTAIN" and any("conflicting" in s.explanation for s in a.segments)


def test_verified_obstruction_blocks_and_alternative_is_recommended(monkeypatch):
    resp = evaluate(monkeypatch, 0.0, [rep("r1", "underpass_obstruction", "high", verify=2)])
    a = by(resp, "A")
    assert a.status == "BLOCKED" and not a.eligible and "critical obstruction" in a.ineligible_reason
    assert resp.recommended_route_id == "B" and resp.recommendation_basis == "limited_evidence"


def test_ai_corroborated_assessment_makes_a_single_critical_report_blocking(monkeypatch):
    from app.schemas import ReportAssessment, VisualAssessment, WeatherAssessment, CommunityAssessment
    r = rep("r1", "blocked_pedestrian_path", "high")
    r.assessment = ReportAssessment(
        assessment_status="COMMUNITY_CORROBORATED", assessed_at=iso(NOW),
        visual_assessment=VisualAssessment(status="UNAVAILABLE", reported_category=r.category, explanation="x"),
        weather_assessment=WeatherAssessment(status="INSUFFICIENT_DATA", explanation="x"),
        community_assessment=CommunityAssessment(status="CORROBORATED", independent_contributors=1, radius_m=300, window_minutes=120,
                                                 required_independent_contributors=1, explanation="x"), explanation="x")
    resp = evaluate(monkeypatch, 0.0, [r])
    assert by(resp, "A").status == "BLOCKED" and "independently corroborated" in " ".join(s.explanation for s in by(resp, "A").segments)
    r.assessment.assessment_status = "CONTRADICTED"
    assert by(evaluate(monkeypatch, 0.0, [r]), "A").status == "UNCERTAIN"                          # a contradicted report cannot block


def test_expired_report_loses_relevance_but_is_kept(monkeypatch):
    old = rep("old", "underpass_obstruction", "high", mins=13 * 60, verify=2)
    resp = evaluate(monkeypatch, 0.0, [old])
    assert by(resp, "A").status == "UNKNOWN" and resp.recommended_route_id == "A"
    assert "old" in store.reports                                                                  # never deleted, only ignored
