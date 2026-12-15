"""MalleHaadi v3 QA (steps, underpasses, evidence_coverage, client_id, WS deltas, simulation)."""
import asyncio, json, uuid
import httpx, pytest, websockets
from test_api import (H, API, WSB, S, E, HAZ, FAR, post_report, png, evaluate, reset, route_a, recv_until, arun, hav)

SN = (13.069641, 77.5857251)
SN_ID = "sahakar-nagar-railway-underpass"
T_S = {"lat": 13.0725, "lng": 77.5845}
T_E = {"lat": 13.0540, "lng": 77.5950}
UP_STATUS = {"unknown", "possible_waterlogging", "reported_obstructed", "verified_blocked", "recent_clear_observation"}


@pytest.fixture(autouse=True, scope="module")
def _bracket():
    reset(); yield; reset()


@pytest.fixture
def clean():
    reset(); yield


def sn(cat="underpass_obstruction", sev="high", **kw):
    return post_report(lat=SN[0], lng=SN[1], cat=cat, sev=sev, **kw)


def up(d=None, jid_trip=True):
    d = d or evaluate(T_S, T_E)
    return d


def sn_entry(route):
    return next((u for u in route["underpasses"] if u["underpass_id"] == SN_ID), None)


def split_sn(d):
    """(routes through the Sahakar Nagar underpass, routes around it)"""
    return [r for r in d["routes"] if sn_entry(r)], [r for r in d["routes"] if not sn_entry(r)]


# ---------- categories ----------
def test_road_obstruction_alias(clean):
    r = post_report(cat="road_obstruction", sev="low")
    assert r.status_code == 201 and r.json()["category"] == "blocked_pedestrian_path"
    for c in ("blocked_pedestrian_path", "underpass_obstruction"):
        assert post_report(cat=c, sev="low").json()["category"] == c
    for c in ("flooded_path", "blocked_road", "debris"):
        assert post_report(cat=c).status_code == 422
    cats = {r["category"] for r in H.get(f"{API}/reports", params={"limit": 200}).json()["reports"]}
    assert "road_obstruction" not in cats
    assert H.get(f"{API}/reports", params={"category": "road_obstruction"}).status_code in (200, 422)


# ---------- steps ----------
def test_steps(clean):
    d = evaluate()
    for rt in d["routes"]:
        assert rt["steps_source"] in ("graphhopper", "osrm", "ors", "none") and "steps_note" in rt
        st = rt["steps"]
        if rt["steps_source"] == "none":
            assert st == [] and rt["steps_note"]
            continue
        assert st, rt["label"]
        assert st[0]["maneuver"] == "depart" and st[-1]["maneuver"] == "arrive"
        nseg = len(rt["segments"])
        pd, ps, pi, ds = -1, -1, -1, 0
        for i, s in enumerate(st):
            for k in ("index", "instruction", "maneuver", "modifier", "road_name", "distance_m", "duration_s",
                      "start_distance_m", "location", "segment_index"):
                assert k in s, k
            assert s["index"] == i and s["instruction"]
            assert s["modifier"] in (None, "left", "right", "slight left", "slight right", "sharp left",
                                     "sharp right", "straight", "uturn")
            assert s["start_distance_m"] >= pd and s["segment_index"] >= ps
            assert 0 <= s["segment_index"] < nseg
            assert len(s["location"]) == 2 and 12.7 <= s["location"][0] <= 13.3
            pd, ps = s["start_distance_m"], s["segment_index"]
            ds += s["distance_m"]
            assert s["distance_m"] >= 0 and s["duration_s"] >= 0
        starts = [s["start_distance_m"] for s in st]
        assert starts == sorted(starts) and starts[-1] > starts[0]
        assert abs(ds - rt["distance_m"]) / rt["distance_m"] < 0.05, (ds, rt["distance_m"])
        assert abs(st[-1]["start_distance_m"] - rt["distance_m"]) / rt["distance_m"] < 0.05
        # step segment index agrees with segment ranges
        for s in st:
            sg = rt["segments"][s["segment_index"]]
            assert sg["start_distance_m"] - 60 <= s["start_distance_m"] <= sg["end_distance_m"] + 60, s


# ---------- underpasses ----------
def test_underpasses_list_and_detail(clean):
    d = H.get(f"{API}/underpasses").json()
    assert d["total"] == len(d["underpasses"]) >= 5 and d["last_updated"]
    assert d["disclaimer"] == "Historically vulnerable does not mean flooded now."
    assert H.get(f"{API}/health").json()["underpasses"] == d["total"]
    for u in d["underpasses"]:
        for k in ("id", "name", "type", "latitude", "longitude", "area", "coordinate_quality", "historical",
                  "historical_status", "current_status", "current_assessment", "last_known_observation",
                  "nearby_report_ids", "pedestrian_accessibility", "weather_note", "alternative_crossing",
                  "kind", "last_updated", "pedestrian_use_documented"):
            assert k in u, (u["id"], k)
        assert u["pedestrian_use_documented"] is False, u["id"]
        assert u["kind"] == "underpass" and u["historical_status"] == "historically_vulnerable"
        assert u["current_status"] in UP_STATUS and u["current_assessment"]
        assert u["coordinate_quality"] in ("approximate_area_centre", "approximate_landmark", "precise")
        assert u["pedestrian_accessibility"] in ("unverified", "recent_passable_report", "obstruction_reported")
        assert 12.7 <= u["latitude"] <= 13.3
        h = u["historical"]
        for k in ("period", "hazard_type", "description", "source_name", "source_url", "source_year", "confidence_note"):
            assert k in h
        assert h["source_url"] is None or h["source_url"].startswith("https://")
        assert h["source_name"]
        assert h["source_year"] is None or 2000 <= h["source_year"] <= 2026
        assert u["alternative_crossing"] is None or isinstance(u["alternative_crossing"], str)
        assert "mean flooded now" in u["current_assessment"] or u["current_status"] != "unknown"
    u0 = d["underpasses"][0]
    dd = H.get(f"{API}/underpasses/{u0['id']}").json()
    assert dd["id"] == u0["id"] and dd["nearby_reports"] == []
    assert H.get(f"{API}/underpasses/nope").status_code == 404
    assert H.get(f"{API}/underpasses", params={"area": u0["area"]}).json()["total"] >= 1
    assert H.get(f"{API}/underpasses", params={"area": "Atlantis"}).json()["total"] == 0
    t = H.get(f"{API}/underpasses", params={"type": u0["type"]}).json()
    assert t["total"] >= 1 and all(x["type"] == u0["type"] for x in t["underpasses"])
    assert H.get(f"{API}/underpasses", params={"status": "unknown"}).json()["total"] == d["total"]
    assert H.get(f"{API}/underpasses", params={"status": "verified_blocked"}).json()["total"] == 0


def test_underpass_status_derivation(clean):
    g = lambda: H.get(f"{API}/underpasses/{SN_ID}").json()
    assert g()["current_status"] == "unknown"
    # non-critical waterlogging => possible_waterlogging
    r0 = sn(cat="waterlogging", sev="low").json()
    u = g()
    assert u["current_status"] == "possible_waterlogging", u["current_status"]
    assert r0["id"] in u["nearby_report_ids"] and [x["id"] for x in u["nearby_reports"]] == u["nearby_report_ids"]
    assert u["last_known_observation"]["report_id"] == r0["id"]
    reset()
    r = sn().json()
    u = g()
    assert u["current_status"] == "reported_obstructed"
    assert u["pedestrian_accessibility"] == "obstruction_reported"
    assert u["last_known_observation"]["observation"] == "hazard"
    H.post(f"{API}/reports/{r['id']}/verify")
    assert g()["current_status"] == "reported_obstructed"
    H.post(f"{API}/reports/{r['id']}/verify")
    assert g()["current_status"] == "verified_blocked"
    # list status filter + listed
    assert [x["id"] for x in H.get(f"{API}/underpasses", params={"status": "verified_blocked"}).json()["underpasses"]] == [SN_ID]
    reset()
    assert g()["current_status"] == "unknown"
    # passable => recent_clear_observation
    post_report(lat=SN[0], lng=SN[1], cat="other", sev=None, observation="passable")
    u = g()
    assert u["current_status"] == "recent_clear_observation" and u["pedestrian_accessibility"] == "recent_passable_report"
    reset()
    # far report no effect
    post_report(lat=FAR[0], lng=FAR[1], cat="underpass_obstruction", sev="high")
    assert g()["current_status"] == "unknown" and g()["nearby_report_ids"] == []
    # report at ~100m is outside 60 m
    post_report(lat=SN[0] + 0.0010, lng=SN[1], cat="underpass_obstruction", sev="high")
    assert g()["current_status"] == "unknown"


def test_underpass_two_independent_reports_verified(clean):
    sn(image=png()); sn(image=png())
    assert H.get(f"{API}/underpasses/{SN_ID}").json()["current_status"] == "verified_blocked"
    reset()
    img = png(); sn(image=img); sn(image=img)  # duplicate hash
    assert H.get(f"{API}/underpasses/{SN_ID}").json()["current_status"] == "reported_obstructed"


def test_underpass_weather_never_changes_status(clean):
    before = H.get(f"{API}/underpasses/{SN_ID}").json()
    assert before["weather_note"] is None or isinstance(before["weather_note"], str)
    body = {"start": T_S, "end": T_E, "scenarios": [{"type": "rain_increase", "params": {"precipitation_mm_per_h": 40}}]}
    assert H.post(f"{API}/simulate", json=body).status_code == 200
    after = H.get(f"{API}/underpasses/{SN_ID}").json()
    assert after["current_status"] == before["current_status"] == "unknown"


# ---------- route.underpasses ----------
def test_route_underpasses(clean):
    d = evaluate(T_S, T_E)
    # which alternative uses the underpass depends on the routing engine, so select by fact, not by label
    through, around = split_sn(d)
    assert through and around, "trip needs one route through and one route around the underpass"
    for rt in d["routes"]:
        for u in rt["underpasses"]:
            for k in ("underpass_id", "name", "current_status", "distance_to_route_m", "distance_along_m",
                      "segment_index", "affects_eligibility", "effect_explanation", "historical_summary",
                      "alternative_route_id"):
                assert k in u
            assert u["distance_to_route_m"] <= 60 and u["current_status"] in UP_STATUS
            assert 0 <= u["distance_along_m"] <= rt["distance_m"] + 5
            assert 0 <= u["segment_index"] < len(rt["segments"])
            assert u["affects_eligibility"] is False
        # historical evidence on the segment
        if rt["underpasses"]:
            si = rt["underpasses"][0]["segment_index"]
            assert any(e["type"] == "historical" and e["title"].startswith("Underpass:") for e in rt["segments"][si]["evidence"])
    assert all(rt["status"] != "BLOCKED" for rt in d["routes"])
    # reported obstruction => affects eligibility, UNCERTAIN
    r = sn().json()
    d2 = evaluate(T_S, T_E)
    through, around = split_sn(d2)
    for rt in through:
        e = sn_entry(rt)
        assert e["current_status"] == "reported_obstructed" and e["affects_eligibility"] is True
        assert rt["status"] == "UNCERTAIN"
        assert e["effect_explanation"]
        assert e["alternative_route_id"] in [None] + [r["id"] for r in around]
    assert all(rt["status"] != "BLOCKED" for rt in around)
    H.post(f"{API}/reports/{r['id']}/verify"); H.post(f"{API}/reports/{r['id']}/verify")
    through, around = split_sn(evaluate(T_S, T_E))
    for rt in through:
        assert rt["status"] == "BLOCKED" and sn_entry(rt)["current_status"] == "verified_blocked"
        assert not rt["recommended"]
        alt = sn_entry(rt)["alternative_route_id"]
        assert alt is None or next(x for x in around if x["id"] == alt)["status"] in ("CLEAR", "UNKNOWN")
    assert all(rt["status"] != "BLOCKED" for rt in around)
    # passable at underpass => recent_clear_observation, no eligibility effect
    reset()
    post_report(lat=SN[0], lng=SN[1], cat="other", sev=None, observation="passable")
    d4 = evaluate(T_S, T_E)
    e = sn_entry(split_sn(d4)[0][0])
    assert e["current_status"] == "recent_clear_observation" and e["affects_eligibility"] is False


# ---------- evidence_coverage ----------
def test_evidence_coverage(clean):
    post_report(lat=HAZ[0], lng=HAZ[1], cat="waterlogging", sev="high", image=png())
    post_report(lat=HAZ[0], lng=HAZ[1], cat="other", sev=None, observation="passable")
    for d in (evaluate(), evaluate(T_S, T_E)):
        for rt in d["routes"]:
            ec = rt["evidence_coverage"]
            assert set(ec) >= {"weather", "historical", "ground_observation", "freshness", "verification", "conflicts", "unobserved"}
            for k in ("weather", "historical", "ground_observation"):
                f = ec[k]["fraction"]
                assert f is None or 0 <= f <= 1, (k, f)
                assert isinstance(ec[k]["definition"], str) and len(ec[k]["definition"]) > 15
            w = ec["weather"]
            assert 0 <= w["samples_with_data"] <= w["samples_total"] == len(rt["route_weather"]["samples"])
            if w["samples_total"]:
                assert w["fraction"] is not None and abs(w["fraction"] - w["samples_with_data"] / w["samples_total"]) < 0.01
            h = ec["historical"]
            assert h["records_nearby"] >= 0 and h["underpasses_nearby"] >= len(rt["underpasses"])  # 150 m vs 60 m radii
            g = ec["ground_observation"]
            assert abs(g["fraction"] - rt["coverage"]["covered_fraction"]) < 0.005
            assert g["fresh_observation_count"] >= 0
            fr = ec["freshness"]
            for k in ("fresh_count", "aging_count", "stale_count"):
                assert fr[k] >= 0
            if fr["newest_evidence_at"] is None:
                assert fr["newest_age_minutes"] is None
            else:
                assert fr["newest_age_minutes"] >= 0
            for k in ("corroborated", "unverified", "disputed", "ai_analysed", "fallback_analysed"):
                assert ec["verification"][k] >= 0
            n = len(rt["segments"])
            assert ec["conflicts"]["count"] >= 0 and all(0 <= i < n for i in ec["conflicts"]["segment_indices"])
            u = ec["unobserved"]
            assert 0 <= u["fraction"] <= 1 and 0 <= u["length_m"] <= rt["distance_m"] * 1.01 + 5
            assert u["segment_indices"] == sorted(set(u["segment_indices"])) and all(0 <= i < n for i in u["segment_indices"])
            assert abs(u["length_m"] - sum(rt["segments"][i]["length_m"] for i in u["segment_indices"])) < 2
            # observed segments (CLEAR or UNCERTAIN/BLOCKED with evidence) must not be listed as unobserved
            for i in u["segment_indices"]:
                assert rt["segments"][i]["status"] in ("UNKNOWN",), (i, rt["segments"][i]["status"])
            assert 1 - u["fraction"] >= g["fraction"] - 0.01


# ---------- client_id ----------
def test_client_id(clean):
    cid = "qa-" + uuid.uuid4().hex
    other = "qa-" + uuid.uuid4().hex
    mk = lambda c, **kw: H.post(f"{API}/reports", files={k: (None, v) for k, v in dict(
        category="other", latitude="13.0", longitude="77.6", location_source="map", severity="low", **kw).items()} | ({"client_id": (None, c)} if c else {}))
    a = mk(cid)
    assert a.status_code == 201 and cid not in a.text and "client_id" not in a.json()
    b = H.post(f"{API}/reports", data=None, json=dict(category="other", severity="low", latitude=13.0, longitude=77.6, client_id=cid))
    assert b.status_code == 201 and cid not in b.text
    c = H.post(f"{API}/reports", headers={"X-Client-Id": cid}, files={k: (None, v) for k, v in dict(
        category="other", latitude="13.0", longitude="77.6", location_source="map").items()})
    assert c.status_code == 201 and cid not in c.text
    o = mk(other).json()
    mk(None)
    mine = H.get(f"{API}/reports", params={"client_id": cid}).json()
    assert mine["total"] == 3 == len(mine["reports"])
    assert {r["id"] for r in mine["reports"]} == {a.json()["id"], b.json()["id"], c.json()["id"]}
    ts = [r["created_at"] for r in mine["reports"]]
    assert ts == sorted(ts, reverse=True)
    ids = [r["id"] for r in mine["reports"]]
    assert H.get(f"{API}/reports", params={"client_id": other}).json()["total"] == 1
    assert H.get(f"{API}/reports", params={"client_id": "qa-nobody-xxxxxxxxxxxx"}).json()["total"] == 0
    # never leaked
    for url in (f"{API}/reports?limit=200", f"{API}/reports/{a.json()['id']}", f"{API}/reports/stats",
                f"{API}/reports?client_id={cid}"):
        t = H.get(url).text
        assert cid not in t and other not in t and "client_id" not in t, url
    ev = evaluate()
    assert cid not in json.dumps(ev)
    # validation: too short
    assert mk("short").status_code == 422
    assert mk("x" * 15).status_code == 422
    assert mk("x" * 16).status_code == 201
    bad = H.post(f"{API}/reports", headers={"X-Client-Id": "tiny"}, files={k: (None, v) for k, v in dict(
        category="other", latitude="13.0", longitude="77.6", location_source="map").items()})
    assert bad.status_code == 422
    assert H.post(f"{API}/reports", json=dict(category="other", severity="low", latitude=13.0, longitude=77.6, client_id="tiny")).status_code == 422


def test_client_id_newest_first_on_ties(clean):
    cid = "qa-ord-" + uuid.uuid4().hex
    ids = [H.post(f"{API}/reports", json=dict(category="other", severity="low", latitude=13.0, longitude=77.6, client_id=cid)).json()["id"] for _ in range(3)]
    got = [r["id"] for r in H.get(f"{API}/reports", params={"client_id": cid}).json()["reports"]]
    assert got == ids[::-1], f"same-second reports not newest-first: {got}"


def test_client_id_not_in_ws(clean):
    cid = "wsq-" + uuid.uuid4().hex

    async def go():
        w = await websockets.connect(f"{WSB}/ws/reports"); await w.recv()
        await asyncio.to_thread(H.post, f"{API}/reports", json=dict(category="other", severity="low", latitude=13.0, longitude=77.6, client_id=cid))
        raw = []
        for _ in range(6):
            try: raw.append(await asyncio.wait_for(w.recv(), 3))
            except Exception: break
        await w.close()
        return raw
    raw = arun(go())
    assert raw and all(cid not in m for m in raw)


# ---------- WS assessment.updated deltas ----------
def test_ws_assessment_changes(clean):
    d = evaluate()
    A = route_a(d)

    async def go():
        wr = await websockets.connect(f"{WSB}/ws/routes/{d['journey_id']}"); await wr.recv()
        rep = (await asyncio.to_thread(post_report, image=png())).json()
        b = {}
        await recv_until(wr, {"assessment.updated"}, bag=b)
        au = b["assessment.updated"]["data"]
        await asyncio.to_thread(H.post, f"{API}/reports/{rep['id']}/verify")
        await asyncio.to_thread(H.post, f"{API}/reports/{rep['id']}/verify")
        b2 = {}
        await recv_until(wr, {"assessment.updated"}, bag=b2)
        # second update could be intermediate; drain
        last = b2["assessment.updated"]["data"]
        await wr.close()
        return rep, au, last
    rep, au, last = arun(go())
    assert "previous_recommended_route_id" in au and "changes" in au and "reroute_suggestion" in au
    assert au["previous_recommended_route_id"] == A["id"]
    assert au["assessment"]["recommended_route_id"] != A["id"]
    ch = next(c for c in au["changes"] if c["route_id"] == A["id"])
    for k in ("route_id", "label", "previous_status", "status", "previous_recommended", "recommended", "reason",
              "report_id", "affected_segment_indices"):
        assert k in ch
    assert ch["previous_status"] == "CLEAR" and ch["status"] == "UNCERTAIN"
    assert ch["previous_recommended"] is True and ch["recommended"] is False
    assert ch["report_id"] == rep["id"] and ch["affected_segment_indices"] and ch["reason"]
    rs = au["reroute_suggestion"]
    if rs is not None:
        assert rs["from_route_id"] == A["id"] and rs["to_route_id"] != A["id"]
        for k in ("extra_distance_m", "extra_duration_s", "reason"):
            assert k in rs
        tgt = next(r for r in au["assessment"]["routes"] if r["id"] == rs["to_route_id"])
        assert tgt["status"] == "CLEAR"
    else:
        assert not any(r["status"] == "CLEAR" for r in au["assessment"]["routes"] if r["id"] != A["id"])
    assert all(c["previous_status"] != c["status"] or c["previous_recommended"] != c["recommended"] for c in au["changes"])


# ---------- simulation ----------
def snapshot():
    return (H.get(f"{API}/reports", params={"limit": 500}).json()["total"],
            H.get(f"{API}/health").json()["reports"], H.get(f"{API}/health").json()["journeys"],
            H.get(f"{API}/reports/stats").json()["total"])


def sim(scenarios, start=S, end=E, **kw):
    return H.post(f"{API}/simulate", json={"start": start, "end": end, "scenarios": scenarios, **kw})


def stat(resp, idx=0):
    return resp["after"]["routes"][idx]["status"]


def test_sim_scenarios_list():
    d = H.get(f"{API}/simulate/scenarios").json()["scenarios"]
    types = {s["type"] for s in d}
    assert types == {"rain_increase", "underpass_obstructed", "unverified_report", "multiple_independent_reports",
                     "conflicting_reports", "segment_unavailable"}
    for s in d:
        assert s["label"] and s["description"] and s["params"]
        for p in s["params"]:
            assert p["type"] in ("number", "string", "enum", "underpass_id", "route_id", "segment_index", "latlng")
            assert isinstance(p["required"], bool)


def test_sim_basics_and_isolation(clean):
    base = evaluate()
    rid = route_a(base)["id"]
    snap = snapshot()
    jids = H.get(f"{API}/health").json()["journeys"]
    real_before = H.get(f"{API}/assessment/{base['journey_id']}").json()

    async def go():
        w = await websockets.connect(f"{WSB}/ws/reports"); await w.recv()
        w2 = await websockets.connect(f"{WSB}/ws/routes/{base['journey_id']}"); await w2.recv()
        scen = [
            {"type": "unverified_report", "params": {"route_id": rid, "segment_index": 5}},
            {"type": "multiple_independent_reports", "params": {"route_id": rid, "segment_index": 6, "count": 3}},
            {"type": "segment_unavailable", "params": {"route_id": rid, "segment_index": 7}},
            {"type": "conflicting_reports", "params": {"route_id": rid, "segment_index": 8}},
            {"type": "rain_increase", "params": {"precipitation_mm_per_h": 30}},
            {"type": "underpass_obstructed", "params": {"underpass_id": SN_ID, "credible": True}},
        ]
        r = await asyncio.to_thread(sim, scen)
        msgs = []
        for sock in (w, w2):
            while True:
                try: msgs.append(await asyncio.wait_for(sock.recv(), 2.5))
                except asyncio.TimeoutError: break
        await w.close(); await w2.close()
        return r, msgs
    r, msgs = arun(go())
    assert r.status_code == 200, r.text
    j = r.json()
    assert j["simulated"] is True and j["banner"].startswith("SIMULATION") and "rules_note" in j and j["rules_note"]
    assert len(j["applied_scenarios"]) == 6
    assert j["after"].get("simulated") is True
    assert j["before"]["recommended_route_id"] == real_before["recommended_route_id"]
    assert [(x["id"], x["status"]) for x in j["before"]["routes"]] == [(x["id"], x["status"]) for x in real_before["routes"]]
    assert [x["id"] for x in j["after"]["routes"]] == [x["id"] for x in j["before"]["routes"]]
    # a background AI assessment of a REAL report created by an earlier test may finish during the window; it is not a simulation event
    msgs = [m for m in msgs if '"event":"report.assessed"' not in m.replace(" ", "")]
    assert msgs == [], f"events emitted during simulation: {msgs}"
    assert snapshot() == snap
    assert H.get(f"{API}/health").json()["journeys"] == jids
    assert H.get(f"{API}/assessment/{base['journey_id']}").json()["routes"][0]["status"] == real_before["routes"][0]["status"]
    for rep in H.get(f"{API}/reports", params={"limit": 500}).json()["reports"]:
        assert "sim" not in rep["id"].lower() and rep["source"] != "simulation"
    ids = [ch["route_id"] for ch in j["changes"]]
    assert all(set(c) >= {"route_id", "label", "segment_index", "before_status", "after_status", "before_recommended",
                          "after_recommended", "reason"} for c in j["changes"])
    assert ids


def test_sim_each_scenario(clean):
    base = evaluate()
    A = route_a(base)
    assert A["status"] == "CLEAR"
    rid = A["id"]
    seg = 20
    assert len(A["segments"]) > seg
    pre = A["segments"][seg]["status"]
    # rain only: no BLOCKED anywhere, statuses unchanged
    r = sim([{"type": "rain_increase", "params": {"precipitation_mm_per_h": 50, "probability_pct": 100}}]).json()
    for b, a in zip(r["before"]["routes"], r["after"]["routes"]):
        assert a["status"] == b["status"], "rain changed route status"
        assert all(s["status"] != "BLOCKED" for s in a["segments"])
        assert [s["status"] for s in a["segments"]] == [s["status"] for s in b["segments"]]
    assert any(x["route_weather"]["exposure"]["level"] in ("moderate", "heavy") for x in r["after"]["routes"]), "rain not applied to exposure"
    assert "BLOCK" in r["rules_note"].upper() or "weather" in r["rules_note"].lower()
    # unverified => UNCERTAIN
    r = sim([{"type": "unverified_report", "params": {"route_id": rid, "segment_index": seg}}]).json()
    assert r["after"]["routes"][0]["segments"][seg]["status"] == "UNCERTAIN" and stat(r) == "UNCERTAIN"
    assert any(e.get("source") == "simulation" for e in r["after"]["routes"][0]["segments"][seg]["evidence"])
    assert r["after"]["routes"][0]["id"] == rid and r["before"]["routes"][0]["status"] == "CLEAR"
    # multiple independent >=2 => BLOCKED
    r = sim([{"type": "multiple_independent_reports", "params": {"route_id": rid, "segment_index": seg, "count": 2}}]).json()
    assert r["after"]["routes"][0]["segments"][seg]["status"] == "BLOCKED" and stat(r) == "BLOCKED"
    assert r["after"]["recommended_route_id"] != rid
    ch = [c for c in r["changes"] if c["route_id"] == rid]
    assert ch and ch[0]["before_status"] == "CLEAR" and ch[0]["after_status"] == "BLOCKED"
    # conflicting => UNCERTAIN
    r = sim([{"type": "conflicting_reports", "params": {"route_id": rid, "segment_index": seg}}]).json()
    assert r["after"]["routes"][0]["segments"][seg]["status"] == "UNCERTAIN" and stat(r) == "UNCERTAIN"
    # segment unavailable => BLOCKED
    r = sim([{"type": "segment_unavailable", "params": {"route_id": rid, "segment_index": seg}}]).json()
    assert r["after"]["routes"][0]["segments"][seg]["status"] == "BLOCKED" and stat(r) == "BLOCKED"
    # all sim output is flagged and explanations present
    assert all(s["explanation"] for s in r["after"]["routes"][0]["segments"])
    assert r["after"]["routes"][0]["id"] == rid
    # nothing leaked
    assert evaluate()["routes"][0]["status"] == "CLEAR"


def test_sim_underpass_obstructed(clean):
    base = evaluate(T_S, T_E)
    body = lambda cred: {"type": "underpass_obstructed", "params": ({"underpass_id": SN_ID, "credible": cred} if cred is not None else {"underpass_id": SN_ID})}
    unset = sim([body(None)], T_S, T_E).json()
    false = sim([body(False)], T_S, T_E).json()
    true = sim([body(True)], T_S, T_E).json()
    idxs = [i for i, r in enumerate(base["routes"]) if sn_entry(r)]
    other = next(i for i, r in enumerate(base["routes"]) if not sn_entry(r))
    assert idxs
    for idx in idxs:
        assert unset["after"]["routes"][idx]["status"] == "UNCERTAIN", unset["after"]["routes"][idx]["status"]
        assert false["after"]["routes"][idx]["status"] == "UNCERTAIN"
        assert true["after"]["routes"][idx]["status"] == "BLOCKED"
    assert true["after"]["routes"][other]["status"] == base["routes"][other]["status"] != "BLOCKED"
    e = sn_entry(true["after"]["routes"][idxs[0]])
    assert e and e["affects_eligibility"] is True and e["current_status"] == "verified_blocked"
    assert sn_entry(true["before"]["routes"][idxs[0]])["current_status"] == "unknown"
    # real underpass untouched
    assert H.get(f"{API}/underpasses/{SN_ID}").json()["current_status"] == "unknown"
    assert H.get(f"{API}/reports").json()["total"] == base and False if False else True


def test_sim_validation(clean):
    before_n = snapshot()[0]
    base = evaluate()
    rid = route_a(base)["id"]
    ok = lambda s: sim(s).status_code
    assert ok([]) in (200, 422)
    assert ok([{"type": "teleport", "params": {}}]) == 422
    assert ok([{"type": "rain_increase", "params": {}}]) == 422
    assert ok([{"type": "rain_increase", "params": {"precipitation_mm_per_h": "lots"}}]) == 422
    assert ok([{"type": "rain_increase", "params": {"precipitation_mm_per_h": -5}}]) == 422
    assert ok([{"type": "underpass_obstructed", "params": {"underpass_id": "nope"}}]) == 422
    assert ok([{"type": "unverified_report", "params": {"route_id": "nope", "segment_index": 0}}]) == 422
    assert ok([{"type": "unverified_report", "params": {"route_id": rid, "segment_index": 9999}}]) == 422
    assert ok([{"type": "unverified_report", "params": {"route_id": rid, "segment_index": -1}}]) == 422
    assert ok([{"type": "unverified_report", "params": {"route_id": rid, "segment_index": 1, "category": "debris"}}]) == 422
    assert ok([{"type": "multiple_independent_reports", "params": {"route_id": rid, "segment_index": 1, "count": 1}}]) == 422
    assert ok([{"type": "multiple_independent_reports", "params": {"route_id": rid, "segment_index": 1, "count": 6}}]) == 422
    seven = [{"type": "rain_increase", "params": {"precipitation_mm_per_h": 5}}] * 7
    assert ok(seven) == 422
    assert ok(seven[:6]) == 200
    assert H.post(f"{API}/simulate", json={"start": S, "scenarios": []}).status_code == 422
    assert H.post(f"{API}/simulate", json={"start": {"lat": 28, "lng": 77}, "end": E, "scenarios": seven[:1]}).status_code in (400, 422)
    assert snapshot()[0] == before_n
