"""MalleHaadi v2 API/WS QA. Run: RAINROUTE_API=http://localhost:8020 backend/.venv/bin/python -m pytest tests -q"""
import asyncio, json, math, os, struct, zlib, uuid
from datetime import datetime
import httpx, pytest, websockets

BASE = os.environ.get("RAINROUTE_API", "http://localhost:8020")      # never the API you use: these tests reset all reports
WSB = BASE.replace("http", "ws", 1)
API = "/api/v1"
S = {"lat": 13.1337434, "lng": 77.5681741}
E = {"lat": 13.03006, "lng": 77.54047}
HAZ = (13.12273, 77.56408)      # DEMO_PHOTO_SPOT on the GraphHopper demo route
FAR = (12.9116, 77.6474)
H = httpx.Client(base_url=BASE, timeout=60)
STATUSES = {"CLEAR", "BLOCKED", "UNCERTAIN", "UNKNOWN"}
CATS = {"waterlogging", "flooding", "fallen_tree", "damaged_footpath", "blocked_pedestrian_path", "open_manhole", "underpass_obstruction", "other"}
RSTAT = {"UNVERIFIED", "AI_ANALYZED", "COMMUNITY_CORROBORATED", "DISPUTED", "EXPIRED"}


def png(seed=None):
    n = seed if seed is not None else uuid.uuid4().int
    px = bytes([0, n & 255, (n >> 8) & 255, (n >> 16) & 255])

    def ch(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    return (b"\x89PNG\r\n\x1a\n" + ch(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0))
            + ch(b"IDAT", zlib.compress(px)) + ch(b"IEND", b""))


def jpeg():
    return b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00" + os.urandom(32) + b"\xff\xd9"


def webp():
    body = b"WEBPVP8 " + struct.pack("<I", 10) + os.urandom(10)
    return b"RIFF" + struct.pack("<I", len(body)) + body


def reset():
    assert H.post(f"{API}/demo/reset").json() == {"ok": True}


def evaluate(s=S, e=E, **kw):
    r = H.post(f"{API}/routes/evaluate", json={"start": s, "end": e, **kw})
    assert r.status_code == 200, r.text
    return r.json()


def post_report(lat=HAZ[0], lng=HAZ[1], cat="waterlogging", sev="high", image=None, ctype="image/png", **kw):
    data = dict(category=cat, latitude=str(lat), longitude=str(lng), description="qa", location_source="map", **kw)
    if sev:
        data["severity"] = sev
    files = {k: (None, v) for k, v in data.items()}
    if image is not None:
        files["image"] = ("p.png", image, ctype)
    return H.post(f"{API}/reports", files=files)


def rid(d, idx=0):
    return d["routes"][idx]


def wait_assess(jid, cond, timeout=25):
    """Poll GET /assessment/{jid} until cond(assessment) is truthy (reassessment is a background task)."""
    import time
    end = time.time() + timeout
    a = None
    while time.time() < end:
        a = H.get(f"{API}/assessment/{jid}").json()
        if cond(a):
            return a
        time.sleep(0.2)
    return a


def route_a(d):
    return d["routes"][0]


@pytest.fixture(autouse=True, scope="module")
def _bracket():
    reset(); yield; reset()


@pytest.fixture
def clean():
    reset(); yield


# ---------------- health / geocode / places ----------------
def test_health():
    d = H.get(f"{API}/health").json()
    assert d["status"] == "ok"
    assert d["routing_provider"] in ("graphhopper", "ors", "osrm")
    assert d["vision_provider"] in ("anthropic", "demo-fallback")
    assert d["weather_provider"] == "open-meteo" and d["geocoder"] == "open-meteo+nominatim"
    for k in ("time", "ws_clients", "reports", "journeys"):
        assert k in d


def test_geocode_yeshwanthpur():
    d = H.get(f"{API}/geocode", params={"q": "Yeshwanthpur"}).json()
    assert d["query"] == "Yeshwanthpur" and d["results"]
    r = d["results"][0]
    assert abs(r["latitude"] - 13.03) < 0.05 and abs(r["longitude"] - 77.54) < 0.05
    assert r["source"] in ("open-meteo", "nominatim", "gazetteer")
    assert {"id", "name", "display_name", "area", "is_approximate"} <= r.keys()
    assert {"provider", "ok", "error"} <= d["provider_status"].keys()


def test_geocode_gibberish_and_empty():
    r = H.get(f"{API}/geocode", params={"q": "zzqqxxyyvv"})
    assert r.status_code == 200 and r.json()["results"] == []
    assert H.get(f"{API}/geocode", params={"q": ""}).status_code in (400, 422)
    assert H.get(f"{API}/geocode").status_code in (400, 422)


def test_geocode_bbox_only():
    for q in ("Mumbai", "Chennai", "Delhi", "Whitefield", "MG Road"):
        for x in H.get(f"{API}/geocode", params={"q": q, "limit": 10}).json()["results"]:
            assert 12.7 <= x["latitude"] <= 13.3 and 77.3 <= x["longitude"] <= 77.9, (q, x)


def test_geocode_limit():
    d = H.get(f"{API}/geocode", params={"q": "Layout", "limit": 2}).json()
    assert len(d["results"]) <= 2


NAMED = ["BMSIT", "Yelahanka", "Yeshwanthpur", "Hebbal", "Jakkur", "Mathikere", "Rajajinagar", "Malleshwaram",
         "Majestic", "MG Road", "Indiranagar", "Koramangala", "HSR Layout", "BTM Layout", "Electronic City",
         "Whitefield", "Marathahalli", "Bellandur", "Sarjapur Road", "Banashankari", "Jayanagar", "Vijayanagar",
         "Peenya", "Kengeri", "KR Puram", "Silk Board", "Varthur"]


def test_places_popular():
    d = H.get(f"{API}/places/popular").json()
    assert d["origin_default"]["name"] == "BMSIT"
    assert abs(d["origin_default"]["latitude"] - 13.13) < 0.02
    names = {p["name"] for p in d["places"]}
    assert set(NAMED) <= names, set(NAMED) - names
    for p in d["places"]:
        assert {"id", "name", "latitude", "longitude", "area", "is_approximate"} <= p.keys()
        assert 12.7 <= p["latitude"] <= 13.3 and 77.3 <= p["longitude"] <= 77.9
        if p["name"] != "BMSIT":
            assert p["is_approximate"] is True


# ---------------- routes ----------------
def hav(a, b):
    R = 6371000
    p1, p2 = math.radians(a[0]), math.radians(b[0])
    dp, dl = p2 - p1, math.radians(b[1] - a[1])
    x = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * R * math.asin(math.sqrt(x))


def test_routes_endpoint():
    r = H.get(f"{API}/routes", params=dict(start_lat=S["lat"], start_lng=S["lng"], end_lat=E["lat"], end_lng=E["lng"]))
    assert r.status_code == 200
    d = r.json()
    assert d["provider"] in ("graphhopper", "ors", "osrm", "demo-fallback") and d["routes"]
    assert "provider_note" in d
    for rt in d["routes"]:
        assert rt["source"] in ("graphhopper", "ors", "osrm", "demo-fallback") and len(rt["coordinates"]) >= 2


def test_routes_validation():
    assert H.get(f"{API}/routes", params=dict(start_lat=40, start_lng=-70, end_lat=13, end_lng=77.5)).status_code == 400  # v1 contract: 400
    assert H.get(f"{API}/routes", params=dict(start_lat=13.1)).status_code == 422


def test_evaluate_validation():
    assert H.post(f"{API}/routes/evaluate", json={"start": S}).status_code == 422
    assert H.post(f"{API}/routes/evaluate", json={"start": {"lat": 28.6, "lng": 77.2}, "end": E}).status_code in (400, 422)
    assert H.post(f"{API}/routes/evaluate", json={"start": S, "end": E, "departure_time": "garbage"}).status_code == 422


def test_evaluate_full_invariants(clean):
    d = evaluate(start_name="BMSIT", end_name="Yeshwanthpur")
    assert d["start_name"] == "BMSIT" and d["end_name"] == "Yeshwanthpur"
    assert d["provider"] in ("graphhopper", "ors", "osrm", "demo-fallback")
    assert d["recommendation_summary"]
    assert d["weather"]["source"] in ("open-meteo", "demo-fallback")
    assert len(d["routes"]) >= 1
    for rt in d["routes"]:
        assert rt["status"] in STATUSES
        segs = rt["segments"]
        assert segs
        pos = 0.0
        total = 0.0
        last_eta = None
        for i, sg in enumerate(segs):
            assert sg["index"] == i
            assert abs(sg["start_distance_m"] - pos) < 1.5, (rt["id"], i, sg["start_distance_m"], pos)
            assert sg["end_distance_m"] > sg["start_distance_m"]
            assert abs(sg["length_m"] - (sg["end_distance_m"] - sg["start_distance_m"])) < 1.5
            pos = sg["end_distance_m"]
            total += sg["length_m"]
            assert sg["status"] in STATUSES
            assert sg["explanation"] and isinstance(sg["explanation"], str)
            assert len(sg["coordinates"]) >= 2
            eta = datetime.fromisoformat(sg["eta"].replace("Z", "+00:00"))
            if last_eta:
                assert eta >= last_eta
            last_eta = eta
            if i < len(segs) - 1:
                assert sg["length_m"] <= 700, sg["length_m"]
            for ev in sg["evidence"]:
                assert ev["type"] in ("ground_report", "vision", "historical", "weather")
                assert ev["effect"] in ("blocks", "raises_concern", "supports_clear", "informational",
                                        "ignored_stale", "ignored_duplicate")
                assert ev["freshness"] in ("fresh", "aging", "stale", "historical", "forecast")
        # contiguity of geometry between segments
        for a, b in zip(segs, segs[1:]):
            assert hav(a["coordinates"][-1], b["coordinates"][0]) < 30
        assert abs(total - rt["distance_m"]) / rt["distance_m"] < 0.03, (total, rt["distance_m"])
        # segment weather eta matches
        for sg in segs:
            w = sg["weather"]
            if w:
                assert w["exposure"] in ("none", "light", "moderate", "heavy", "unknown")
        cov = rt["coverage"]
        assert 0 <= cov["covered_fraction"] <= 1 and cov["policy"]
        clear_len = sum(s["length_m"] for s in segs if s["status"] == "CLEAR")
        assert abs(clear_len / rt["distance_m"] - cov["covered_fraction"]) < 0.05
        # aggregation policy
        ss = {s["status"] for s in segs}
        if "BLOCKED" in ss:
            assert rt["status"] == "BLOCKED"
        elif "UNCERTAIN" in ss:
            assert rt["status"] == "UNCERTAIN"
        elif rt["status"] == "CLEAR":
            assert cov["covered_fraction"] >= 0.6
        else:
            assert rt["status"] == "UNKNOWN"
        if cov["covered_fraction"] < 0.6 and not ss & {"BLOCKED", "UNCERTAIN"}:
            assert rt["status"] == "UNKNOWN"
        es = rt["evidence_summary"]
        for k in ("fresh_reports", "stale_reports", "historical_hotspots", "unverified_reports",
                  "corroborated_reports", "newest_evidence_at"):
            assert k in es
        assert isinstance(rt["reasons"], list)
        # route_weather
        rw = rt["route_weather"]
        assert rw["source"] == "open-meteo" and rw["sample_spacing_m"] == 500 and "km" in rw["note"]
        assert rw["samples"]
        ids = {s["id"] for s in rw["samples"]}
        for s in rw["samples"]:
            assert {"lat", "lng"} <= s["requested"].keys() and {"lat", "lng", "elevation_m"} <= s["returned"].keys()
            assert s["grid_cell_key"]
            if rw["is_live"]:
                assert s["returned"]["lat"] is not None
            assert 12.7 <= s["requested"]["lat"] <= 13.3
        in_groups = [i for g in rw["grid_groups"] for i in g["sample_ids"]]
        assert sorted(in_groups) == sorted(ids), "grid_groups must partition samples"
        keys = {s["id"]: s["grid_cell_key"] for s in rw["samples"]}
        for g in rw["grid_groups"]:
            assert all(keys[i] == g["grid_cell_key"] for i in g["sample_ids"])
        assert len({g["grid_cell_key"] for g in rw["grid_groups"]}) == len(rw["grid_groups"])
        api = rw["api_status"]
        assert {"ok", "http_status", "latency_ms", "requested_points", "deduplicated_points", "error"} <= api.keys()
        assert api["deduplicated_points"] <= api["requested_points"]
        assert rw["exposure"]["level"] in ("none", "light", "moderate", "heavy", "unknown")
    # recommendation consistency
    rec = [r for r in d["routes"] if r["recommended"]]
    if d["recommended_route_id"]:
        assert len(rec) == 1 and rec[0]["id"] == d["recommended_route_id"] and rec[0]["status"] == "CLEAR"
        assert d["no_safe_recommendation"] is False
    else:
        assert not rec and d["no_safe_recommendation"] is True


def test_weather_nulls_not_zero_when_unknown(clean):
    d = evaluate()
    for rt in d["routes"]:
        for s in rt["route_weather"]["samples"]:
            for k, v in s["expected"].items():
                if k.endswith("_mm") or k.endswith("_pct") or k in ("temperature_c", "wind_kmh"):
                    assert v is None or isinstance(v, (int, float))
            if not rt["route_weather"]["is_live"]:
                assert s["expected"]["precipitation_mm"] is None and s["expected"]["exposure"] == "unknown"


def test_assessment_by_journey(clean):
    d = evaluate()
    a = H.get(f"{API}/assessment/{d['journey_id']}")
    assert a.status_code == 200 and a.json()["journey_id"] == d["journey_id"]
    assert H.get(f"{API}/assessment/does-not-exist").status_code == 404
    assert evaluate()["journey_id"] == d["journey_id"]  # same bucket reuses id


# ---------------- weather ----------------
def test_weather_point():
    d = H.get(f"{API}/weather", params=dict(lat=13.13, lng=77.56)).json()
    assert d["source"] in ("open-meteo", "demo-fallback") and d["is_live"] == (d["source"] == "open-meteo")
    assert {"requested", "returned", "grid_cell_key"} <= d["grid"].keys()
    assert d["grid"]["requested"] == {"lat": 13.13, "lng": 77.56}
    for k in ("units", "timezone", "utc_offset_seconds", "current", "forecast_hourly"):
        assert k in d
    assert H.get(f"{API}/weather", params=dict(lat=95, lng=77)).status_code == 422


def test_weather_locations():
    d = H.get(f"{API}/weather/locations").json()["locations"]
    assert len(d) >= 14 and sum(1 for x in d if x["is_default_origin"]) == 1


def test_weather_collection():
    d = H.get(f"{API}/weather/collection", params={"refresh": "true"}).json()
    assert d["cache_hit"] is False and d["source"] == "open-meteo" and d["kind"] == "forecast_model"
    assert d["is_live"] is True, d["api_status"]
    assert d["api_status"]["ok"] and d["api_status"]["http_status"] == 200
    assert "key" not in d["api_status"]["url"].lower() and "apikey" not in d["api_status"]["url"].lower()
    assert len(d["points"]) >= 14
    for p in d["points"]:
        assert {"lat", "lng"} <= p["requested"].keys() and p["returned"]["lat"] is not None
        c = p["current"]
        for k in ("time", "temperature_2m", "precipitation", "rain", "weather_code", "wind_speed_10m",
                  "relative_humidity_2m", "summary"):
            assert k in c
        assert 1 <= len(p["hourly"]) <= 24
        assert p["rain_level"] in ("none", "light", "moderate", "heavy", "unknown")
    ids = {p["id"] for p in d["points"]}
    seen = [i for g in d["grid_groups"] for i in g["point_ids"]]
    assert sorted(seen) == sorted(ids)
    for g in d["grid_groups"]:
        assert len(g["point_ids"]) == len(g["point_names"])
    assert {"avg_temperature_c", "max_precipitation_mm", "max_probability_pct", "wettest_point_id",
            "points_with_rain"} <= d["summary"].keys()
    d2 = H.get(f"{API}/weather/collection").json()
    assert d2["cache_hit"] is True and d2["collected_at"] == d["collected_at"]
    d3 = H.get(f"{API}/weather/collection", params={"refresh": "true"}).json()
    assert d3["cache_hit"] is False and d3["collected_at"] >= d["collected_at"]


def test_weather_history():
    d = H.get(f"{API}/weather/history", params=dict(lat=13.1, lng=77.5)).json()
    assert d["source"] == "open-meteo-archive" and d["kind"] == "historical_reanalysis"
    assert d["api_status"]["ok"] and d["daily_totals"] and d["hourly"]
    assert all("date" in x and "precipitation_sum_mm" in x for x in d["daily_totals"])
    p = dict(lat=13.1, lng=77.5)
    assert H.get(f"{API}/weather/history", params={**p, "start_date": "bad", "end_date": "2025-01-02"}).status_code == 422
    assert H.get(f"{API}/weather/history", params={**p, "start_date": "2025-02-01", "end_date": "2025-01-02"}).status_code == 422
    ok = H.get(f"{API}/weather/history", params={**p, "start_date": "2025-06-01", "end_date": "2025-06-03"}).json()
    assert len(ok["daily_totals"]) == 3 and ok["api_status"]["ok"]


# ---------------- historical ----------------
def test_historical():
    d = H.get(f"{API}/historical-locations").json()
    assert d["total"] == len(d["locations"]) > 0 and d["disclaimer"] and d["last_updated"]
    for r in d["locations"]:
        for k in ("id", "name", "latitude", "longitude", "area", "hazard_type", "historical_period", "risk_level",
                  "description", "source_name", "source_url", "source_year", "coordinate_quality",
                  "confidence_note", "is_illustrative", "kind", "last_updated"):
            assert k in r, (r["id"], k)
        assert r["risk_level"] in ("high", "medium", "low", "unclassified")
        assert r["kind"] == "historical"
        assert r["source_url"] is None or r["source_url"].startswith("https://")
        assert r["coordinate_quality"] in ("approximate_area_centre", "approximate_landmark", "precise")
        assert r["hazard_type"] in ("lake_overflow", "road_waterlogging", "underpass_flooding",
                                    "stormwater_drain_overflow", "residential_inundation", "other")
        assert r["source_year"] is None or 1990 <= r["source_year"] <= 2026
        if r["source_url"] is None:
            assert r["risk_level"] == "unclassified" or r["is_illustrative"]
        assert r["risk_level"] != "high" or r["source_url"]
    one = d["locations"][0]
    assert H.get(f"{API}/historical-locations/{one['id']}").json()["id"] == one["id"]
    assert H.get(f"{API}/historical-locations/nope").status_code == 404
    f = H.get(f"{API}/historical-locations", params={"area": one["area"]}).json()
    assert f["total"] >= 1 and all(x["area"] == one["area"] for x in f["locations"])
    f = H.get(f"{API}/historical-locations", params={"hazard_type": one["hazard_type"]}).json()
    assert all(x["hazard_type"] == one["hazard_type"] for x in f["locations"])
    assert H.get(f"{API}/historical-locations", params={"risk_level": "high"}).json()["total"] == \
        len([x for x in d["locations"] if x["risk_level"] == "high"])
    assert H.get(f"{API}/historical-locations", params={"area": "Atlantis"}).json()["total"] == 0
    s = H.get(f"{API}/historical-locations/summary").json()
    assert s["total"] == d["total"] == sum(s["by_risk_level"].values()) == sum(s["by_area"].values())
    assert s["with_source_url"] == len([x for x in d["locations"] if x["source_url"]])
    assert sum(s["by_coordinate_quality"].values()) == s["total"] and s["disclaimer"]


# ---------------- reports ----------------
def test_seed_data_v2(clean):
    d = H.get(f"{API}/reports", params={"limit": 200}).json()
    assert d["total"] == len(d["reports"]) and d["total"] > 0
    for r in d["reports"]:
        assert r["category"] in CATS and r["status"] in RSTAT
        assert r["source"] == "seed_demo" and r["kind"] == "current_report"
        assert r["observation"] in ("hazard", "passable")
        assert r["location_source"] in ("gps", "map", "search", "seed")
        assert "area" in r and "duplicate_of" in r and "image_sha256" in r


def test_create_report_image_types(clean):
    for img, ct in ((png(), "image/png"), (jpeg(), "image/jpeg"), (webp(), "image/webp")):
        r = post_report(image=img, ctype=ct, cat="fallen_tree", sev="medium")
        assert r.status_code == 201, (ct, r.text)
        j = r.json()
        assert j["image_url"] and j["image_sha256"] and j["analysis"] is not None
        assert j["source"] == "community" and j["status"] in ("AI_ANALYZED",)
        assert j["analysis"]["limitations"] and j["analysis"]["visible_evidence"] is not None
        assert isinstance(j["analysis"]["is_fallback"], bool)
        assert H.get(j["image_url"] if j["image_url"].startswith("/") else "/" + j["image_url"]).status_code == 200
        assert H.get(f"{API}/reports/{j['id']}").json()["id"] == j["id"]


def test_report_rejections(clean):
    assert post_report(image=b"GIF89a" + b"\x00" * 20, ctype="image/gif").status_code == 415
    assert post_report(image=b"hello text", ctype="text/plain").status_code == 415
    assert post_report(image=png() + b"\x00" * (8 * 1024 * 1024 + 10), ctype="image/png").status_code == 413
    assert post_report(lat=28.6, lng=77.2).status_code == 422
    assert post_report(lat=12.0, lng=77.5).status_code == 422
    assert post_report(cat="flooded_path").status_code == 422
    assert post_report(cat="debris").status_code == 422
    assert post_report(sev="catastrophic").status_code == 422
    mp = lambda **k: H.post(f"{API}/reports", files={a: (None, b) for a, b in k.items()})
    assert mp(category="other", latitude="abc", longitude="77.5").status_code == 422
    assert mp(category="other").status_code == 422
    r = post_report(cat="other", sev=None, observation="weird")
    assert r.status_code == 422, r.text
    r = H.post(f"{API}/reports", files={k: (None, v) for k, v in dict(category="other", latitude="13.1", longitude="77.5", location_source="telepathy").items()})
    assert r.status_code == 422, r.text


def test_report_without_image_and_json(clean):
    r = post_report(sev="low", cat="damaged_footpath")
    assert r.status_code == 201
    j = r.json()
    assert j["image_url"] is None and j["status"] == "UNVERIFIED" and j["analysis"] is None
    assert j["area"] is None or isinstance(j["area"], str)
    assert j["verify_count"] == 0 and j["dispute_count"] == 0 and j["observation"] == "hazard"
    jr = H.post(f"{API}/reports", json=dict(category="other", severity="low", latitude=13.0, longitude=77.6,
                                             description="json body"))
    assert jr.status_code == 201, jr.text
    r = post_report(sev=None, cat="other", captured_at="2026-12-14T08:00:00Z")
    assert r.status_code == 201 and r.json()["captured_at"]
    r = post_report(lat=13.03006, lng=77.54047, sev="low", cat="other")
    assert r.json()["area"] == "Yeshwanthpur"


def test_report_stats_filters(clean):
    s0 = H.get(f"{API}/reports/stats").json()
    post_report(lat=13.03, lng=77.54, cat="open_manhole", sev="high")
    s1 = H.get(f"{API}/reports/stats").json()
    assert s1["total"] == s0["total"] + 1 and s1["by_category"]["open_manhole"] == 1
    assert sum(s1["by_category"].values()) == s1["total"] == sum(s1["by_status"].values())
    assert {"by_area", "last_24h", "with_images", "generated_at"} <= s1.keys()
    f = H.get(f"{API}/reports", params={"category": "open_manhole"}).json()
    assert f["total"] == 1 and f["reports"][0]["category"] == "open_manhole"
    f = H.get(f"{API}/reports", params={"status": "EXPIRED"}).json()
    assert all(r["status"] == "EXPIRED" for r in f["reports"])
    f = H.get(f"{API}/reports", params={"lat": 13.03, "lng": 77.54, "radius_km": 0.5}).json()
    assert f["total"] >= 1 and all(hav((13.03, 77.54), (r["latitude"], r["longitude"])) <= 520 for r in f["reports"])
    assert len(H.get(f"{API}/reports", params={"limit": 3}).json()["reports"]) <= 3
    f = H.get(f"{API}/reports", params={"area": "Yeshwanthpur"}).json()
    assert all(r["area"] == "Yeshwanthpur" for r in f["reports"])
    assert H.get(f"{API}/reports", params={"category": "bogus"}).status_code in (200, 422)
    assert H.get(f"{API}/reports/nope/verify").status_code in (404, 405)
    assert H.post(f"{API}/reports/nope/verify").status_code == 404
    assert H.post(f"{API}/reports/nope/dispute").status_code == 404


def test_analyze_endpoint(clean):
    r = H.post(f"{API}/reports/analyze", files={"image": ("a.png", png(), "image/png")})
    assert r.status_code == 200
    j = r.json()
    assert j["image_url"] and j["analysis"]["limitations"]
    assert H.post(f"{API}/reports/analyze", files={"image": ("a.gif", b"GIF89a", "image/gif")}).status_code == 415


def test_duplicate_hash(clean):
    img = png()
    a = post_report(image=img, cat="other", sev="low", lat=13.0, lng=77.6).json()
    b = post_report(image=img, cat="other", sev="low", lat=13.0, lng=77.6).json()
    assert a["duplicate_of"] is None and b["duplicate_of"] == a["id"]
    assert a["image_sha256"] == b["image_sha256"]
    assert H.get(f"{API}/reports/{b['id']}").status_code == 200  # still stored


def test_duplicate_not_independent_evidence(clean):
    d = evaluate()
    img = png()
    post_report(image=img, cat="flooding", sev="high", lat=HAZ[0], lng=HAZ[1])
    post_report(image=img, cat="flooding", sev="high", lat=HAZ[0], lng=HAZ[1])
    a = wait_assess(d["journey_id"], lambda a: any(ev["effect"] == "ignored_duplicate" for sg in route_a(a)["segments"] for ev in sg["evidence"]))
    # two critical reports but same image hash => not credible => must not be BLOCKED
    assert route_a(a)["status"] != "BLOCKED", route_a(a)["status"]
    effects = {ev["effect"] for sg in route_a(a)["segments"] for ev in sg["evidence"]}
    assert "ignored_duplicate" in effects, effects


def test_verify_dispute_status(clean):
    r = post_report(cat="fallen_tree", sev="medium", lat=13.0, lng=77.6).json()
    v1 = H.post(f"{API}/reports/{r['id']}/verify").json()
    assert v1["verify_count"] == 1 and v1["status"] == "UNVERIFIED"
    v2 = H.post(f"{API}/reports/{r['id']}/verify").json()
    assert v2["status"] == "COMMUNITY_CORROBORATED" and v2["verify_count"] == 2
    d1 = H.post(f"{API}/reports/{r['id']}/dispute").json()
    assert d1["dispute_count"] == 1
    r2 = post_report(cat="fallen_tree", sev="medium", lat=13.0, lng=77.6).json()
    H.post(f"{API}/reports/{r2['id']}/dispute")
    x = H.post(f"{API}/reports/{r2['id']}/dispute").json()
    assert x["status"] == "DISPUTED" and x["dispute_count"] == 2
    # legacy body
    r3 = post_report(cat="other", sev="low", lat=13.0, lng=77.6).json()
    y = H.post(f"{API}/reports/{r3['id']}/verify", json={"action": "verify"}).json()
    assert y["verify_count"] == 1
    # net rule: 2 verifies + 1 dispute is net 1 => not corroborated
    r4 = post_report(cat="other", sev="low", lat=13.0, lng=77.6).json()
    for act in ("verify", "verify", "dispute"):
        z = H.post(f"{API}/reports/{r4['id']}/{act}").json()
    assert z["status"] != "COMMUNITY_CORROBORATED", z["status"]


# ---------------- decision scenarios ----------------
def test_scenario_waterlogging_flow(clean):
    d = evaluate()
    A = route_a(d)
    assert A["status"] == "CLEAR", (A["status"], A["coverage"])
    assert d["recommended_route_id"] == A["id"] and not d["no_safe_recommendation"]
    jid = d["journey_id"]
    rep = post_report(image=png(), cat="waterlogging", sev="high").json()
    a = wait_assess(jid, lambda a: route_a(a)["status"] == "UNCERTAIN")
    assert route_a(a)["status"] == "UNCERTAIN", route_a(a)["status"]
    assert a["recommended_route_id"] != A["id"]
    assert "UNCERTAIN" in {s["status"] for s in route_a(a)["segments"]}
    assert any("UNCERTAIN" in s["explanation"] or "report" in s["explanation"].lower()
               for s in route_a(a)["segments"] if s["status"] == "UNCERTAIN")
    H.post(f"{API}/reports/{rep['id']}/verify")
    assert route_a(evaluate())["status"] == "UNCERTAIN"
    v = H.post(f"{API}/reports/{rep['id']}/verify").json()
    assert v["status"] == "COMMUNITY_CORROBORATED"
    a = wait_assess(jid, lambda a: route_a(a)["status"] == "BLOCKED")
    assert route_a(a)["status"] == "BLOCKED"
    assert not any(r["recommended"] and r["status"] != "CLEAR" for r in a["routes"])
    for r in a["routes"]:
        if r["status"] == "BLOCKED":
            assert not r["recommended"]
    if a["no_safe_recommendation"]:
        assert a["recommended_route_id"] is None and a["recommendation_summary"]
    # fresh evaluate agrees
    assert route_a(evaluate())["status"] == "BLOCKED"
    reset()
    assert route_a(evaluate())["status"] == "CLEAR"
    assert H.get(f"{API}/reports/{rep['id']}").status_code == 404


def test_scenario_far_and_passable(clean):
    d = evaluate()
    post_report(lat=FAR[0], lng=FAR[1], cat="flooding", sev="high")
    a = evaluate()
    assert route_a(a)["status"] == "CLEAR"
    import time; time.sleep(3)
    assert route_a(H.get(f"{API}/assessment/{d['journey_id']}").json())["status"] == "CLEAR"
    # passable report near the route must not worsen anything
    post_report(lat=13.10, lng=77.575, cat="other", sev=None, observation="passable")
    assert route_a(evaluate())["status"] in ("CLEAR", "UNCERTAIN")
    # hazard + passable at same spot => conflict => UNCERTAIN, never CLEAR
    reset()
    post_report(lat=HAZ[0], lng=HAZ[1], cat="other", sev="low", observation="passable")
    post_report(lat=HAZ[0], lng=HAZ[1], cat="waterlogging", sev="low")
    assert route_a(evaluate())["status"] == "UNCERTAIN"


def test_low_severity_unverified_is_uncertain_not_blocked(clean):
    post_report(lat=HAZ[0], lng=HAZ[1], cat="damaged_footpath", sev="low")
    st = route_a(evaluate())["status"]
    assert st == "UNCERTAIN", st


def test_heavy_critical_without_credibility_not_blocked(clean):
    post_report(lat=HAZ[0], lng=HAZ[1], cat="open_manhole", sev="high")
    assert route_a(evaluate())["status"] == "UNCERTAIN"


def test_two_independent_critical_reports_blocked(clean):
    post_report(lat=HAZ[0], lng=HAZ[1], cat="road_obstruction", sev="high", image=png())
    post_report(lat=HAZ[0], lng=HAZ[1], cat="fallen_tree", sev="high", image=png())
    assert route_a(evaluate())["status"] == "BLOCKED"


def test_disputed_report_not_blocking(clean):
    r = post_report(lat=HAZ[0], lng=HAZ[1], cat="flooding", sev="high").json()
    H.post(f"{API}/reports/{r['id']}/dispute"); H.post(f"{API}/reports/{r['id']}/dispute")
    st = route_a(evaluate())["status"]
    assert st != "BLOCKED"


def test_no_blocked_from_weather_or_history_alone(clean):
    d = evaluate()
    for rt in d["routes"]:
        for sg in rt["segments"]:
            if sg["status"] == "BLOCKED":
                assert any(ev["effect"] == "blocks" and ev["type"] in ("ground_report", "vision")
                           for ev in sg["evidence"]), sg["explanation"]
            for ev in sg["evidence"]:
                if ev["type"] in ("weather", "historical"):
                    assert ev["effect"] not in ("blocks", "supports_clear"), ev


def test_honesty_labels(clean):
    d = evaluate()
    assert d["weather"]["is_live"] in (True, False)
    for rt in d["routes"]:
        assert rt["route_weather"]["is_live"] in (True, False)
        assert "disclaimer" in json.dumps(rt).lower() or "not a safety guarantee" in json.dumps(rt).lower()
    seeds = [r for r in H.get(f"{API}/reports", params={"limit": 200}).json()["reports"]]
    assert all(r["source"] == "seed_demo" for r in seeds)
    j = post_report(image=png()).json()
    a = j["analysis"]
    if H.get(f"{API}/health").json()["vision_provider"] == "demo-fallback":
        assert a["is_fallback"] is True
    txt = " ".join(a["limitations"]).lower()
    assert "authentic" in txt and "depth" in txt and "safe" in txt, a["limitations"]
    h = H.get(f"{API}/historical-locations").json()
    assert "not" in h["disclaimer"].lower()


# ---------------- WebSockets ----------------
async def recv_until(ws, types, timeout=15, bag=None):
    out = bag if bag is not None else {}
    end = asyncio.get_event_loop().time() + timeout
    while not types <= out.keys():
        left = end - asyncio.get_event_loop().time()
        if left <= 0:
            break
        try:
            m = json.loads(await asyncio.wait_for(ws.recv(), left))
        except asyncio.TimeoutError:
            break
        out.setdefault(m.get("event"), []).append(m) if False else out.setdefault(m.get("event"), m)
    return out


def arun(c):
    return asyncio.run(c)


def post_async(*a, **k):
    return asyncio.to_thread(post_report, *a, **k)


def test_ws_full_flow(clean):
    d = evaluate()
    jid = d["journey_id"]

    async def go():
        w1 = await websockets.connect(f"{WSB}/ws/reports")
        w2 = await websockets.connect(f"{WSB}/ws/reports")
        wr = await websockets.connect(f"{WSB}/ws/routes/{jid}")
        r1 = json.loads(await w1.recv()); r2 = json.loads(await w2.recv()); rr = json.loads(await wr.recv())
        assert r1["event"] == r2["event"] == rr["event"] == "connection.ready"
        resp = await post_async(image=png())
        rep = resp.json()
        got = [{}, {}]
        await asyncio.gather(
            recv_until(w1, {"report.created", "hazard.detected", "route.alert"}, bag=got[0]),
            recv_until(w2, {"report.created", "hazard.detected", "route.alert"}, bag=got[1]))
        for g in got:
            assert g["report.created"]["data"]["report"]["id"] == rep["id"], g.keys()
            assert "hazard.detected" in g and "route.alert" in g, g.keys()
        ra = got[0]["route.alert"]["data"]
        wrb = await recv_until(wr, {"assessment.updated"})
        au = wrb["assessment.updated"]["data"]
        assert au["journey_id"] == jid and au["reason"] == "report.created"
        assert route_a(d)["id"] in au["changed_route_ids"]
        assert au["assessment"]["journey_id"] == jid
        assert au["assessment"]["routes"][0]["status"] == "UNCERTAIN"
        # verify / dispute
        await asyncio.to_thread(H.post, f"{API}/reports/{rep['id']}/verify")
        b = {}
        await recv_until(w1, {"report.verified"}, bag=b)
        assert b["report.verified"]["data"]["report"]["id"] == rep["id"]
        await asyncio.to_thread(H.post, f"{API}/reports/{rep['id']}/dispute")
        b = {}
        await recv_until(w1, {"report.disputed"}, bag=b)
        assert b["report.disputed"]["data"]["report"]["id"] == rep["id"]
        wrb = {}
        await recv_until(wr, {"assessment.updated"}, timeout=5, bag=wrb)
        # reset
        await asyncio.to_thread(H.post, f"{API}/demo/reset")
        b = {}
        await recv_until(w1, {"state.reset"}, bag=b)
        assert "state.reset" in b
        b2 = {}
        await recv_until(w2, {"state.reset"}, bag=b2)
        assert "state.reset" in b2
        wr_ev = {}
        await recv_until(wr, {"assessment.updated"}, timeout=8, bag=wr_ev)
        for w in (w1, w2, wr):
            await w.close()
        return ra
    ra = arun(go())
    assert ra is not None


def test_ws_reset_reason_on_route_socket(clean):
    d = evaluate()
    post_report(image=png())  # make a change so reset changes something
    wait_assess(d["journey_id"], lambda a: route_a(a)["status"] == "UNCERTAIN")

    async def go():
        wr = await websockets.connect(f"{WSB}/ws/routes/{d['journey_id']}")
        await wr.recv()
        await asyncio.to_thread(H.post, f"{API}/demo/reset")
        b = {}
        await recv_until(wr, {"assessment.updated"}, bag=b)
        await wr.close()
        return b
    b = arun(go())
    assert "assessment.updated" in b, "no assessment.updated after state.reset that changed route status"
    assert b["assessment.updated"]["data"]["reason"] == "state.reset"


def test_ws_unknown_journey_4404():
    async def go():
        ws = await websockets.connect(f"{WSB}/ws/routes/unknown-journey")
        try:
            await asyncio.wait_for(ws.recv(), 5)
        except websockets.ConnectionClosed:
            pass
        return ws.close_code
    code = arun(go())
    assert code == 4404, code


def test_ws_geo_filter(clean):
    async def go():
        w = await websockets.connect(f"{WSB}/ws/reports?lat=13.03&lng=77.54&radius_km=1")
        await w.recv()
        await post_async(lat=FAR[0], lng=FAR[1], cat="other", sev="low")
        await asyncio.sleep(1.5)
        near = (await post_async(lat=13.0302, lng=77.5405, cat="other", sev="low")).json()
        b = {}
        await recv_until(w, {"report.created"}, timeout=6, bag=b)
        await w.close()
        return near, b
    near, b = arun(go())
    assert b["report.created"]["data"]["report"]["id"] == near["id"], "far report leaked through geo filter or near missing"
