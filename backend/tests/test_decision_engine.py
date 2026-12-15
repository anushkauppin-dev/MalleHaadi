"""Pure-function tests for the segment decision engine, segmentation and weather grid dedupe."""
from datetime import datetime, timedelta, timezone

from app import config as C
from app.schemas import EvaluatedRoute, HistoricalLocation, Report, SegmentWeather
from app.services import decision, segmentation, weather as wx
from app.services.geo import haversine_m, iso, polyline_length_m

NOW = datetime(2026, 12, 14, 12, 0, tzinfo=timezone.utc)
SEG = [[12.9000, 77.6000], [12.9000, 77.6050]]          # ~540 m east-west
ON = (12.9000, 77.6025)


def rep(i, cat="waterlogging", sev="high", mins=10, obs="hazard", status="UNVERIFIED", sha=None, dup=None,
        verify=0, dispute=0, analysis=None, lat=ON[0], lng=ON[1]):
    return Report(id=i, category=cat, severity=sev, latitude=lat, longitude=lng, description="", created_at=iso(NOW - timedelta(minutes=mins)),
                  source="community", observation=obs, status=status, image_sha256=sha, duplicate_of=dup,
                  verify_count=verify, dispute_count=dispute, analysis=analysis)


def hist(lat=ON[0], lng=ON[1]):
    return HistoricalLocation(id="h1", name="Test spot", latitude=lat, longitude=lng, area="X", hazard_type="lake_overflow",
                              historical_period="unspecified", risk_level="unclassified", description="d", source_name="s",
                              coordinate_quality="approximate_area_centre", confidence_note="n", is_illustrative=True,
                              last_updated="2026-12-14")


def sw(mm, exposure):
    return SegmentWeather(sample_id="s", precipitation_mm=mm, exposure=exposure)


def decide(reports=(), historical=(), weather=None):
    return decision.decide_segment(SEG, list(reports), list(historical), weather, NOW)


# ---- 1. heavy rain without ground reports ----
def test_heavy_rain_without_ground_reports_is_unknown_never_blocked():
    status, expl, ev = decide(weather=sw(12.0, "heavy"))
    assert status == "UNKNOWN"
    assert "weather alone does not block" in expl
    assert any(e.type == "weather" and e.effect == "informational" for e in ev)


# ---- 2. historical vulnerability without current reports ----
def test_historical_alone_is_unknown_with_explanation():
    status, expl, ev = decide(historical=[hist()], weather=sw(12.0, "heavy"))
    assert status == "UNKNOWN"
    assert "historical risk alone does not block" in expl
    assert any(e.type == "historical" for e in ev)


# ---- 3. one unverified waterlogging photo ----
def test_single_unverified_waterlogging_photo_is_uncertain():
    status, expl, _ = decide([rep("a", "waterlogging", "high")])
    assert status == "UNCERTAIN" and "not yet credible" in expl
    assert decide([rep("b", "waterlogging", "medium")])[0] == "UNCERTAIN"


# ---- 4. verified (corroborated) critical obstruction ----
def test_corroborated_critical_obstruction_is_blocked():
    status, expl, ev = decide([rep("a", "blocked_pedestrian_path", "medium", status="COMMUNITY_CORROBORATED", verify=2)])
    assert status == "BLOCKED" and "community-corroborated" in expl
    assert ev[0].effect == "blocks"


def test_two_independent_fresh_critical_reports_block_but_duplicates_do_not():
    two = [rep("a", "fallen_tree", "medium", sha="x1"), rep("b", "fallen_tree", "medium", sha="x2")]
    assert decide(two)[0] == "BLOCKED"
    dup = [rep("a", "fallen_tree", "medium", sha="x1"), rep("b", "fallen_tree", "medium", sha="x1", dup="a")]
    status, _, ev = decide(dup)
    assert status == "UNCERTAIN"
    assert any(e.effect == "ignored_duplicate" for e in ev)


def test_stale_corroborated_report_is_ignored():
    status, _, ev = decide([rep("a", "flooding", "high", mins=13 * 60, status="EXPIRED")])
    assert status == "UNKNOWN" and ev[0].effect == "ignored_stale"


# ---- 5. conflicting observations ----
def test_hazard_plus_passable_is_uncertain():
    status, expl, _ = decide([rep("p", "other", "low", 5, "passable"), rep("h", "damaged_footpath", "low")])
    assert status == "UNCERTAIN" and "conflicting" in expl.lower()


def test_disputed_report_is_uncertain():
    assert decide([rep("a", "flooding", "high", status="DISPUTED", dispute=2)])[0] == "UNCERTAIN"


# ---- 6. insufficient evidence ----
def test_no_evidence_is_unknown():
    assert decide()[0] == "UNKNOWN"


def test_aging_passable_does_not_confirm_clear():
    assert decide([rep("p", "other", "low", 5 * 60, "passable")])[0] == "UNKNOWN"


def test_fresh_passable_is_clear_and_historical_does_not_override():
    status, _, _ = decide([rep("p", "other", "low", 5, "passable")], historical=[hist()], weather=sw(9, "heavy"))
    assert status == "CLEAR"


# ---- route aggregation / coverage policy ----
def test_route_clear_needs_coverage_fraction():
    assert decision.aggregate_route([(500, "CLEAR"), (500, "UNKNOWN")]) == ("UNKNOWN", 0.5)
    assert decision.aggregate_route([(500, "CLEAR"), (300, "CLEAR"), (200, "UNKNOWN")])[0] == "CLEAR"
    assert decision.aggregate_route([(500, "CLEAR"), (500, "UNCERTAIN")])[0] == "UNCERTAIN"
    assert decision.aggregate_route([(500, "UNCERTAIN"), (500, "BLOCKED")])[0] == "BLOCKED"


# ---- 7. no eligible route ----
def _route(i, status, covered=0.0, dur=600, dist=800):
    from app.schemas import Coverage, EvidenceSummary, RouteWeather, ExposureSummary, ApiStatus
    rw = RouteWeather(is_live=False, fetched_at="x", samples=[], grid_groups=[], exposure=ExposureSummary(level="unknown"),
                      api_status=ApiStatus(ok=False))
    return EvaluatedRoute(id=i, label=f"Route {i}", distance_m=dist, duration_s=dur, coordinates=[], source="osrm", status=status,
                          recommended=False, reasons=decision.route_reasons(status, covered, [], 0, "none"),
                          evidence_freshness="", segments=[], route_weather=rw,
                          coverage=Coverage(covered_fraction=covered, policy=C.COVERAGE_POLICY),
                          evidence_summary=EvidenceSummary(fresh_reports=0, stale_reports=0, historical_hotspots=0,
                                                           unverified_reports=0, corroborated_reports=0))


def test_unknown_route_is_eligible_with_limited_evidence_disclosure():
    routes = [_route("A", "UNKNOWN", 0.12), _route("B", "BLOCKED"), _route("C", "UNCERTAIN")]
    rid, summary = decision.recommend(routes)
    assert rid == "A" and routes[0].recommended and routes[0].limited_evidence and routes[0].eligible
    assert not routes[1].eligible and not routes[2].eligible and routes[1].score is None
    assert "limited live ground evidence" in summary and "No recent community reports were available" in summary
    assert "unknown" in summary.lower() and "not confirmed clear" in summary
    assert any("No recent community reports" in m for m in routes[0].missing_evidence)
    assert "only 12%" in routes[0].reasons[0].lower()


def test_no_eligible_route_gives_no_recommendation_with_reasons():
    routes = [_route("B", "BLOCKED"), _route("C", "UNCERTAIN")]
    rid, summary = decision.recommend(routes)
    assert rid is None and not any(r.recommended for r in routes)
    assert "No safe recommendation" in summary


def test_recommendation_prefers_clear_tier_then_fastest():
    routes = [_route("A", "CLEAR", 0.7, 900, 1000), _route("B", "CLEAR", 0.9, 700, 900), _route("C", "UNKNOWN", 0, 100, 100)]
    rid, _ = decision.recommend(routes)
    assert rid == "B" and routes[1].rank == 1 and routes[0].rank == 2 and routes[2].rank == 3
    assert routes[2].eligible and routes[2].score is not None


# ---- segmentation ----
def test_segmentation_500m_with_shorter_last_and_eta():
    coords = [[12.9, 77.6], [12.9, 77.6 + 0.0240]]          # ~2.6 km straight
    total = polyline_length_m(coords)
    dep = NOW
    segs = segmentation.build_segments(coords, 1000.0, dep)
    assert len(segs) == 6 and abs(segs[0].length_m - 500) < 1 and segs[-1].length_m < 500
    assert abs(sum(s.length_m for s in segs) - total) < 1
    assert segs[0].eta == dep
    assert abs((segs[2].eta - dep).total_seconds() - 1000 * 1000 / total) < 1
    # contiguity
    for a, b in zip(segs, segs[1:]):
        assert haversine_m(*a.coords[-1], *b.coords[0]) < 0.5


def test_tiny_tail_is_merged():
    coords = [[12.9, 77.6], [12.9, 77.6 + 0.00464]]          # ~503 m
    assert len(segmentation.split_polyline(coords)) == 1


# ---- weather grid dedupe ----
def test_weather_dedupe_rounds_to_0_01_degree():
    pts = [(12.9001, 77.6001), (12.9042, 77.6049), (12.9100, 77.6000), (12.9001, 77.6001)]
    unique, keys = wx.dedupe_points(pts)
    assert len(unique) == 2 and keys[0] == keys[1] == keys[3] and keys[2] != keys[0]
    assert unique[keys[0]] == (12.9001, 77.6001)             # first coordinate is the one requested
    assert wx.grid_cell_key(12.94, 77.5625) == "12.9400,77.5625"


def test_exposure_null_never_zero():
    assert wx.exposure_level(None) == "unknown" and wx.exposure_level(0.0) == "none"
    assert wx.exposure_level(1.0) == "light" and wx.exposure_level(3.0) == "moderate" and wx.exposure_level(8) == "heavy"


def test_eta_matched_hourly_row_uses_local_time_and_null_when_out_of_range():
    rows = [{"time": f"2026-12-14T{h:02d}:00", "precipitation": float(h)} for h in range(24)]
    pd = wx.PointData(requested=(1, 1), returned=(1, 1, 900.0), current={}, hourly=rows, utc_offset=19800, timezone="Asia/Kolkata")
    # 09:20 UTC = 14:50 local -> nearest hour 15:00
    assert wx.segment_weather("s", pd, datetime(2026, 12, 14, 9, 20, tzinfo=timezone.utc)).precipitation_mm == 15.0
    out = wx.segment_weather("s", pd, datetime(2026, 12, 20, 9, 20, tzinfo=timezone.utc))
    assert out.precipitation_mm is None and out.exposure == "unknown"
