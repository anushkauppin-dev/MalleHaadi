"""Tasks 2-4: AI-assisted report verification. Vision and Open-Meteo are mocked; no credentials or network are needed."""
import asyncio
from datetime import datetime, timedelta, timezone

import pytest

from app import config as C
from app.models import store
from app.schemas import ImageAnalysis, LatLng, Report, ReportCreate
from app.services import decision, journeys, reports as rs, verification as vf, vision, weather as wx
from app.services.geo import iso
from app.services.media import StoredImage
from app.websocket.manager import manager

NOW = datetime(2026, 12, 15, 12, 20, tzinfo=timezone.utc)
LAT, LNG = 13.0, 77.58
LAT_PER_M = 1 / 111_000


def rep(i, cat="waterlogging", mins=0, client="client-aaaaaaaaaaaa01", sha=None, status="UNVERIFIED", obs="hazard", dm=0.0, source="community", dup=None):
    return Report(id=i, category=cat, severity="medium", latitude=LAT + dm * LAT_PER_M, longitude=LNG, description="",
                  created_at=iso(NOW - timedelta(minutes=mins)), source=source, observation=obs, status=status, image_sha256=sha,
                  client_id=client, duplicate_of=dup)


def ana(cat="waterlogging", hazard=True, conf=0.85, water=True, obstructed=None, inconclusive=False, fallback=False, sev="medium"):
    return ImageAnalysis(hazard_detected=hazard, category=cat, severity=sev, confidence=conf, description="d", recommended_action="care",
                         provider="demo-fallback" if fallback else "anthropic:test", is_fallback=fallback, water_accumulation_visible=water,
                         path_obstructed=obstructed, inconclusive=inconclusive)


def rows(vals, start=-12):
    """Hourly rows keyed on whole UTC hours relative to NOW's hour; vals = {hour_offset: mm or None}."""
    base = NOW.replace(minute=0)
    return [{"time": (base + timedelta(hours=h)).strftime("%Y-%m-%dT%H:%M"), "precipitation": vals.get(h, 0.0),
             "rain": None, "precipitation_probability": 60 if vals.get(h) else 0} for h in range(start, 13)]


def wxd(vals, grid=(13.01, 77.59, 920.0)):
    return wx.ReportWeather(rows(vals), grid, "2026-12-15T12:20:00Z", "x")


# ============================================================ A. image
def test_image_matches_category():
    v = vf.assess_visual(rep("a"), ana("flooding"), True, "sha")
    assert v.status == "SUPPORTS_REPORT" and v.category_match is True and v.water_accumulation_visible is True
    assert v.confidence == 0.85 and v.severity_estimate == "medium" and v.limitations and "not proof" in " ".join(v.limitations).lower()


def test_image_does_not_match_category():
    v = vf.assess_visual(rep("a", "waterlogging"), ana("fallen_tree", water=False), True)
    assert v.status == "DOES_NOT_SUPPORT_REPORT" and v.category_match is False and v.detected_hazard == "fallen_tree"


def test_image_with_no_visible_hazard_and_no_water_does_not_support():
    assert vf.assess_visual(rep("a"), ana("other", hazard=False, water=False), True).status == "DOES_NOT_SUPPORT_REPORT"
    assert vf.assess_visual(rep("a"), ana("waterlogging", water=False), True).status == "DOES_NOT_SUPPORT_REPORT"


def test_vision_inconclusive_and_low_confidence():
    v = vf.assess_visual(rep("a"), ana(inconclusive=True), True)
    assert v.status == "INCONCLUSIVE" and v.severity_estimate is None
    assert vf.assess_visual(rep("a"), ana(conf=0.2), True).status == "INCONCLUSIVE"
    mid = vf.assess_visual(rep("a"), ana(conf=0.5), True)                 # above the minimum, below 'strong': neither supports nor contradicts
    assert mid.status == "INCONCLUSIVE"
    assert vf.assess_visual(rep("a"), ana("fallen_tree", conf=0.5), True).status == "INCONCLUSIVE"


def test_provider_unavailable_or_no_image_is_unavailable_not_negative():
    v = vf.assess_visual(rep("a"), ana(fallback=True), True)
    assert v.status == "UNAVAILABLE" and v.is_fallback and v.confidence is None
    assert vf.assess_visual(rep("a"), None, False).status == "UNAVAILABLE"
    assert vf.assess_visual(rep("a"), None, True).status == "UNAVAILABLE"


def test_unspecific_model_category_is_not_a_match():
    v = vf.assess_visual(rep("a", "open_manhole"), ana("other", water=None), True)
    assert v.status == "SUPPORTS_REPORT" and v.category_match is None and "not established" in v.explanation


# ============================================================ B. weather
def test_weather_supports_water_report_with_recent_rain():
    w = vf.classify_weather(rep("a"), wxd({-1: 0.8, -2: 0.7}), now=NOW)
    assert w.status == "SUPPORTS_REPORT" and w.recent_precipitation_mm == 1.5 and "does not prove flooding" in w.explanation
    assert w.grid_latitude == 13.01 and w.grid_longitude == 77.59 and w.grid_elevation_m == 920.0 and w.distance_to_grid_m > 0
    assert w.data_from and w.data_to and w.observed_at == iso(NOW) and w.source == "open-meteo" and w.fetched_at


def test_weather_forecast_rain_supports_context():
    w = vf.classify_weather(rep("a"), wxd({1: 2.0}), now=NOW)
    assert w.status == "SUPPORTS_REPORT" and w.forecast_max_precipitation_mm == 2.0 and w.forecast_max_probability_pct == 60


def test_weather_no_rain_does_not_support_but_stays_hedged():
    w = vf.classify_weather(rep("a"), wxd({}), now=NOW)
    assert w.status == "DOES_NOT_SUPPORT_REPORT" and "does not by itself disprove" in w.explanation
    assert w.recent_precipitation_mm == 0.0 and w.recent_hours_missing == 0


def test_weather_never_invalidates_an_obstruction_photo():
    w = vf.classify_weather(rep("a", "fallen_tree"), wxd({}), now=NOW)
    assert w.status == "INSUFFICIENT_DATA" and w.relevance == "not_determining"


def test_weather_api_unavailable_is_insufficient_never_zero():
    w = vf.classify_weather(rep("a"), None, "WeatherUnavailable: timeout", NOW)
    assert w.status == "INSUFFICIENT_DATA" and w.recent_precipitation_mm is None and w.error and "nothing is assumed" in w.explanation


def test_missing_values_are_not_replaced_with_zero():
    allnone = wxd({h: None for h in range(-12, 13)})
    allnone.hourly = [{**r, "precipitation": None, "precipitation_probability": None} for r in allnone.hourly]
    w = vf.classify_weather(rep("a"), allnone, now=NOW)
    assert w.status == "INSUFFICIENT_DATA" and w.recent_precipitation_mm is None and w.recent_hours_with_data == 0 and w.recent_hours_missing == 6
    partial = wxd({})
    partial.hourly = [({**r, "precipitation": None} if r["time"].endswith("08:00") else r) for r in partial.hourly]
    p = vf.classify_weather(rep("a"), partial, now=NOW)
    assert p.status == "INSUFFICIENT_DATA" and p.recent_hours_missing == 1        # one missing hour: cannot claim 'no rain'


def test_capture_time_is_used_only_when_plausible():
    r = rep("a")
    r.captured_at = iso(NOW - timedelta(minutes=45))
    assert vf.observation_time(r)[0] == NOW - timedelta(minutes=45)
    r.captured_at = iso(NOW - timedelta(days=3))
    t, basis = vf.observation_time(r)
    assert t == NOW and "not used" in basis


# ============================================================ C. similar reports
def community(rep_, others):
    return vf.find_similar(rep_, others, NOW)


def test_similar_recent_reports_from_independent_contributors_corroborate():
    others = [rep("b", mins=20, client="client-bbbbbbbbbbbb02", dm=80, sha="2"), rep("c", mins=45, client="client-cccccccccccc03", dm=150, sha="3"),
              rep("d", mins=5, client="client-dddddddddddd04", dm=40, cat="flooding", sha="4")]
    c = community(rep("a", sha="1"), others)
    assert c.status == "CORROBORATED" and c.similar_reports == 3 and c.independent_contributors == 3
    assert c.radius_m == 300 and c.window_minutes == 120 and all(x.relation == "corroborating" for x in c.reports)


def test_old_reports_do_not_count():
    c = community(rep("a"), [rep("b", mins=3 * 60, client="client-bbbbbbbbbbbb02", dm=50, sha="2")])
    assert c.status == "NOT_CORROBORATED" and c.older_reports == 1 and c.independent_contributors == 0


def test_expired_reports_are_listed_without_weight():
    c = community(rep("a"), [rep("b", mins=30, client="client-bbbbbbbbbbbb02", dm=50, status="EXPIRED")])
    assert c.expired_reports == 1 and c.independent_contributors == 0


def test_reports_outside_the_radius_are_ignored():
    c = community(rep("a"), [rep("b", mins=5, client="client-bbbbbbbbbbbb02", dm=450, sha="2")])
    assert c.status == "NOT_CORROBORATED" and c.reports == [] and c.similar_reports == 0


def test_duplicate_images_and_repeat_uploads_are_not_independent():
    others = [rep("b", mins=5, client="client-bbbbbbbbbbbb02", dm=20, sha="same"),         # same photo from someone else
              rep("c", mins=6, client="client-aaaaaaaaaaaa01", dm=20, sha="9"),            # same contributor again
              rep("d", mins=7, client="client-dddddddddddd04", dm=20, sha="x", dup=None),
              rep("e", mins=8, client="client-dddddddddddd04", dm=25, sha="y")]            # d's repeat
    c = community(rep("a", sha="same"), others)
    assert c.duplicate_images == 1 and c.same_contributor_repeats == 2 and c.independent_contributors == 1
    c2 = community(rep("a", sha="same"), others[:3])
    assert c2.independent_contributors == 1 and c2.status == "CORROBORATED"
    only_dup = community(rep("a", sha="same"), others[:1])
    assert only_dup.status == "NOT_CORROBORATED" and only_dup.independent_contributors == 0


def test_anonymous_reports_are_not_counted_unless_configured(monkeypatch):
    others = [rep("b", mins=5, client=None, dm=20, sha="2")]
    c = community(rep("a"), others)
    assert c.unattributed_reports == 1 and c.independent_contributors == 0 and c.similar_reports == 1
    monkeypatch.setattr(C, "VERIFY_COUNT_ANONYMOUS", True)
    assert community(rep("a"), others).independent_contributors == 1


def test_conflicting_nearby_reports():
    c = community(rep("a"), [rep("p", "other", mins=10, client="client-bbbbbbbbbbbb02", dm=30, obs="passable")])
    assert c.status == "CONFLICTING" and c.conflicting_reports == 1
    disputed = community(rep("a"), [rep("b", mins=10, client="client-bbbbbbbbbbbb02", dm=30, status="DISPUTED")])
    assert disputed.status == "CONFLICTING"
    outweighed = community(rep("a"), [rep("p", "other", mins=10, client="client-bbbbbbbbbbbb02", dm=30, obs="passable"),
                                      rep("b", mins=5, client="client-cccccccccccc03", dm=30, sha="2"), rep("c", mins=6, client="client-dddddddddddd04", dm=30, sha="3")])
    assert outweighed.status == "CORROBORATED" and outweighed.conflicting_reports == 1


def test_seed_and_simulated_reports_are_never_corroboration():
    c = community(rep("a"), [rep("s", mins=5, client="client-bbbbbbbbbbbb02", dm=20, source="seed_demo"), rep("t", mins=5, client="client-cccccccccccc03", dm=20, source="simulation")])
    assert c.similar_reports == 0


def test_different_hazard_kinds_are_not_similar():
    assert community(rep("a", "waterlogging"), [rep("b", "fallen_tree", mins=5, client="client-bbbbbbbbbbbb02", dm=20)]).similar_reports == 0


def test_configurable_radius_and_window(monkeypatch):
    other = [rep("b", mins=90, client="client-bbbbbbbbbbbb02", dm=250, sha="2")]
    assert community(rep("a"), other).status == "CORROBORATED"
    monkeypatch.setattr(C, "VERIFY_SIMILAR_RADIUS_M", 200.0)
    assert community(rep("a"), other).status == "NOT_CORROBORATED"
    monkeypatch.setattr(C, "VERIFY_SIMILAR_RADIUS_M", 300.0)
    monkeypatch.setattr(C, "VERIFY_SIMILAR_WINDOW_MIN", 60.0)
    assert community(rep("a"), other).older_reports == 1


# ============================================================ combine
def parts(v=None, w=None, c=None, r=None):
    r = r or rep("a")
    v = vf.assess_visual(r, v, True) if isinstance(v, ImageAnalysis) else vf.assess_visual(r, None, False)
    return r, v, w or vf.classify_weather(r, wxd({-1: 2.0}), now=NOW), c or community(r, [])


CORR = [rep("b", mins=5, client="client-bbbbbbbbbbbb02", dm=30, sha="2")]


def test_combine_all_three_support_is_community_corroborated():
    r = rep("a")
    a = vf.combine(r, vf.assess_visual(r, ana(), True), vf.classify_weather(r, wxd({-1: 2.0}), now=NOW), community(r, CORR), NOW)
    assert a.assessment_status == "COMMUNITY_CORROBORATED"
    assert a.visual_assessment.status == "SUPPORTS_REPORT" and a.weather_assessment.status == "SUPPORTS_REPORT" and a.community_assessment.independent_contributors == 1
    assert "not an official or human verification" in a.explanation and "authenticate" in a.disclaimer and a.assessed_at == iso(NOW)


def test_combine_image_alone_is_only_ai_supported():
    r, v, w, c = parts(ana())
    a = vf.combine(r, v, w, c, NOW)
    assert a.assessment_status == "AI_SUPPORTED" and "not independently corroborated or human-verified" in a.explanation


def test_combine_is_not_an_average_weak_weather_cannot_rescue_a_contradicting_image():
    r, v, w, c = parts(ana("fallen_tree", water=False))
    assert w.status == "SUPPORTS_REPORT"
    assert vf.combine(r, v, w, c, NOW).assessment_status == "CONTRADICTED"


def test_combine_image_contradicts_but_community_corroborates_needs_review():
    r = rep("a")
    a = vf.combine(r, vf.assess_visual(r, ana("fallen_tree", water=False), True), vf.classify_weather(r, wxd({-1: 2.0}), now=NOW), community(r, CORR), NOW)
    assert a.assessment_status == "NEEDS_REVIEW"


def test_combine_conflicting_community_needs_review():
    r = rep("a")
    c = community(r, [rep("p", "other", mins=10, client="client-bbbbbbbbbbbb02", dm=30, obs="passable")])
    assert vf.combine(r, vf.assess_visual(r, ana(), True), vf.classify_weather(r, wxd({-1: 2.0}), now=NOW), c, NOW).assessment_status == "NEEDS_REVIEW"


def test_combine_standing_water_with_no_rain_and_no_corroboration_needs_review():
    r = rep("a")
    a = vf.combine(r, vf.assess_visual(r, ana(), True), vf.classify_weather(r, wxd({}), now=NOW), community(r, []), NOW)
    assert a.assessment_status == "NEEDS_REVIEW" and a.weather_assessment.status == "DOES_NOT_SUPPORT_REPORT"


def test_combine_no_rain_does_not_invalidate_an_obstruction_photo():
    r = rep("a", "fallen_tree")
    a = vf.combine(r, vf.assess_visual(r, ana("fallen_tree", water=False, obstructed=True), True), vf.classify_weather(r, wxd({}), now=NOW), community(r, []), NOW)
    assert a.assessment_status == "AI_SUPPORTED"


def test_combine_inconclusive_image_and_provider_down():
    r = rep("a")
    for analysis in (ana(inconclusive=True), ana(fallback=True), None):
        v = vf.assess_visual(r, analysis, analysis is not None)
        assert vf.combine(r, v, vf.classify_weather(r, wxd({-1: 2.0}), now=NOW), community(r, []), NOW).assessment_status == "INCONCLUSIVE"
    v = vf.assess_visual(r, ana(fallback=True), True)             # AI down but independent reports exist: corroboration still stands
    assert vf.combine(r, v, vf.classify_weather(r, None, "x", NOW), community(r, CORR), NOW).assessment_status == "COMMUNITY_CORROBORATED"


def test_rain_alone_never_supports_a_report():
    r, v, w, c = parts(None)
    assert w.status == "SUPPORTS_REPORT"
    assert vf.combine(r, v, w, c, NOW).assessment_status == "INCONCLUSIVE"


def test_passable_report_is_never_called_safe():
    r = rep("p", "other", obs="passable")
    a = vf.combine(r, vf.assess_visual(r, ana("other", hazard=False, water=False), True), vf.classify_weather(r, wxd({}), now=NOW), community(r, []), NOW)
    assert a.assessment_status == "AI_SUPPORTED" and "not a safety guarantee" in a.explanation
    assert a.weather_assessment.relevance == "not_determining"


# ============================================================ orchestration (mocked vision + weather)
IMG = StoredImage("/uploads/x.jpg", b"\xff\xd8\xff-fake", "image/jpeg", "f" * 64)


def mock_services(monkeypatch, analysis=None, weather=None, vision_exc=None, weather_exc=None):
    async def fake_vision(data, mt):
        if vision_exc:
            raise vision_exc
        return analysis or vision.demo_fallback("x")

    async def fake_weather(lat, lng):
        if weather_exc:
            raise weather_exc
        return weather

    monkeypatch.setattr(vision, "analyze_image", fake_vision)
    monkeypatch.setattr(wx, "fetch_report_weather", fake_weather)


@pytest.fixture(autouse=True)
def clean_store():
    store.reports.clear(); store.journeys.clear(); store.hash_index.clear(); store.hash_analysis.clear()
    yield
    store.reports.clear(); store.journeys.clear(); store.hash_index.clear(); store.hash_analysis.clear()


def test_verify_end_to_end_with_mocks(monkeypatch):
    mock_services(monkeypatch, ana(), wxd({-1: 1.5}))
    r = rep("a", sha=IMG.sha256)
    a = asyncio.run(vf.verify(r, IMG, [r, *CORR], NOW))
    assert a.assessment_status == "COMMUNITY_CORROBORATED" and a.visual_assessment.provider == "anthropic:test"
    assert a.visual_assessment.image_sha256 == IMG.sha256 and a.weather_assessment.status == "SUPPORTS_REPORT"
    dumped = a.model_dump()
    assert {"assessment_status", "visual_assessment", "weather_assessment", "community_assessment", "explanation"} <= set(dumped)
    assert dumped["community_assessment"]["similar_reports"] == 1


def test_verify_survives_ai_provider_and_weather_failures(monkeypatch):
    mock_services(monkeypatch, vision_exc=RuntimeError("provider down"), weather_exc=wx.WeatherUnavailable("HTTP 503"))
    r = rep("a")
    a = asyncio.run(vf.verify(r, IMG, [r], NOW))
    assert a.assessment_status == "INCONCLUSIVE"
    assert a.visual_assessment.status == "UNAVAILABLE" and "RuntimeError" in a.visual_assessment.explanation
    assert a.weather_assessment.status == "INSUFFICIENT_DATA" and a.weather_assessment.recent_precipitation_mm is None and "503" in a.weather_assessment.error


def test_verify_without_credentials_uses_labelled_fallback_not_a_fake_analysis():
    r = rep("a")                                     # conftest disables vision + weather; no API key anywhere
    a = asyncio.run(vf.verify(r, IMG, [r], NOW))
    assert a.visual_assessment.status == "UNAVAILABLE" and a.visual_assessment.is_fallback and a.assessment_status == "INCONCLUSIVE"


# ============================================================ pipeline: create -> assess -> persist -> publish -> reassess
def make_client_report(monkeypatch, client, sha_byte, dm=0.0, category="blocked_pedestrian_path", analysis=None):
    img = StoredImage(f"/uploads/{sha_byte}.jpg", b"\xff\xd8\xff" + sha_byte.encode(), "image/jpeg", sha_byte * 64)
    body = ReportCreate(category=category, severity="high", latitude=LAT + dm * LAT_PER_M, longitude=LNG, client_id=client)

    async def go():
        rep_ = await rs.create_report(body, img)
        await rs.drain()
        return rep_
    return asyncio.run(go())


def test_pipeline_saves_assessment_and_corroboration_upgrades_the_first_report(monkeypatch):
    mock_services(monkeypatch, ana("blocked_pedestrian_path", water=False, obstructed=True), wxd({}))
    sent = []

    async def spy_broadcast(event, data, only_located=False):
        sent.append((event, only_located, data))

    async def spy_room(jid, event, data):
        sent.append((f"room:{jid}", event, data))

    monkeypatch.setattr(manager, "broadcast", spy_broadcast)
    monkeypatch.setattr(manager, "send_room", spy_room)
    first = make_client_report(monkeypatch, "client-aaaaaaaaaaaa01", "1")
    assert store.reports[first.id].assessment_state == "complete"
    assert store.reports[first.id].assessment.assessment_status == "AI_SUPPORTED"              # image only; not human-verified
    assert store.reports[first.id].status != "COMMUNITY_CORROBORATED"                          # community votes stay separate
    second = make_client_report(monkeypatch, "client-bbbbbbbbbbbb02", "2", dm=60)
    assert store.reports[second.id].assessment.assessment_status == "COMMUNITY_CORROBORATED"
    upgraded = store.reports[first.id].assessment                                              # the earlier report is re-assessed
    assert upgraded.assessment_status == "COMMUNITY_CORROBORATED" and upgraded.community_assessment.independent_contributors == 1
    assessed = [x for x in sent if x[0] == "report.assessed"]
    assert len(assessed) >= 3 and all(x[1] is True for x in assessed)                           # located clients only, never a global broadcast
    assert Report.model_validate_json(store.reports[first.id].model_dump_json()).assessment.assessment_status == "COMMUNITY_CORROBORATED"
    assert "client_id" not in store.reports[first.id].model_dump_json()


def test_pipeline_third_report_by_same_contributor_or_same_photo_does_not_corroborate(monkeypatch):
    mock_services(monkeypatch, ana("blocked_pedestrian_path", water=False, obstructed=True), wxd({}))
    make_client_report(monkeypatch, "client-aaaaaaaaaaaa01", "1")
    again = make_client_report(monkeypatch, "client-aaaaaaaaaaaa01", "2", dm=30)             # same person, new photo
    assert store.reports[again.id].assessment.community_assessment.same_contributor_repeats == 1
    assert store.reports[again.id].assessment.assessment_status == "AI_SUPPORTED"
    dup = make_client_report(monkeypatch, "client-bbbbbbbbbbbb02", "1", dm=30)               # someone else, identical photo
    assert store.reports[dup.id].duplicate_of and store.reports[dup.id].assessment.community_assessment.duplicate_images >= 1
    assert store.reports[dup.id].assessment.assessment_status != "COMMUNITY_CORROBORATED"


def test_corroborated_report_changes_the_decision_and_expired_ones_lose_relevance(monkeypatch):
    mock_services(monkeypatch, ana("blocked_pedestrian_path", water=False, obstructed=True), wxd({}))
    make_client_report(monkeypatch, "client-aaaaaaaaaaaa01", "1")
    r2 = make_client_report(monkeypatch, "client-bbbbbbbbbbbb02", "2", dm=20)
    coords = [[LAT, LNG - 0.002], [LAT, LNG + 0.002]]
    live = store.reports[r2.id]
    status, expl, _ = decision.decide_segment(coords, [live], [], None, datetime.now(timezone.utc))
    assert status == "BLOCKED" and "independently corroborated" in expl
    later = datetime.now(timezone.utc) + timedelta(hours=13)                                     # 13 h on: the evidence has expired
    status, expl, ev = decision.decide_segment(coords, [live], [], None, later)
    assert status == "UNKNOWN" and ev[0].effect == "ignored_stale"
    assert live.id in store.reports                                                                # kept as a historical record


def test_only_relevant_journeys_are_told_and_reassessed(monkeypatch):
    mock_services(monkeypatch, ana("blocked_pedestrian_path", water=False, obstructed=True), wxd({}))
    from tests.test_reassess import _entry
    store.journeys["near"] = _entry(LAT, LNG - 0.001)
    store.journeys["far"] = _entry(12.80, 77.40)
    rooms, calls = [], []

    async def spy_room(jid, event, data):
        rooms.append((jid, event))

    async def fake_assess(routes, provider, note, jid, *a, **k):
        calls.append(jid)
        return journeys.get(jid) or store.journeys[jid]["response"]

    monkeypatch.setattr(manager, "send_room", spy_room)
    monkeypatch.setattr(journeys, "assess", fake_assess)
    make_client_report(monkeypatch, "client-aaaaaaaaaaaa01", "1")
    make_client_report(monkeypatch, "client-bbbbbbbbbbbb02", "2", dm=40)
    assert ("near", "report.assessed") in rooms and not any(j == "far" for j, _ in rooms)
    assert "near" in calls and "far" not in calls


def test_pipeline_failure_leaves_report_unverified(monkeypatch):
    async def boom(*a, **k):
        raise RuntimeError("bug")
    monkeypatch.setattr(vf, "verify", boom)
    r = make_client_report(monkeypatch, "client-aaaaaaaaaaaa01", "1")
    assert store.reports[r.id].assessment_state == "failed" and store.reports[r.id].assessment is None
    assert store.reports[r.id].status in ("UNVERIFIED", "AI_ANALYZED")


def test_verification_can_be_switched_off(monkeypatch):
    monkeypatch.setattr(C, "VERIFY_REPORTS", False)
    r = make_client_report(monkeypatch, "client-aaaaaaaaaaaa01", "1")
    assert store.reports[r.id].assessment is None and store.reports[r.id].assessment_state == "not_requested"
