"""Main journeys of the one-map workspace. See conftest.py for setup."""
import copy
import re
import time

import httpx
import pytest
from playwright.sync_api import expect

from conftest import APP, CORS, V1, fail_with, goto, idle, section, source_count, tap_map, visible

TRIP = "from=13.0725,77.5800&to=13.0620,77.5930"           # the car route uses the Sahakar Nagar railway underpass
START, END = {"lat": 13.0725, "lng": 77.58}, {"lat": 13.062, "lng": 77.593}
UNRESOLVED = ["Anand Rao Circle", "Kodigehalli", "Lingarajapuram"]
SECTIONS = [("Explore", "Where are you walking?"), ("Live Navigation", "No route selected yet"), ("Weather", "Weather"), ("Flood Intelligence", "Flood history"), ("Underpasses", "Underpasses"),
            ("Community Reports", "Report conditions"), ("My Contributions", "What you have reported"), ("What-if Simulator", "What if it floods?")]
PATHS = ["explore", "navigate", "weather", "flood", "underpasses", "reports", "contributions", "simulator"]
http = httpx.Client(timeout=60)


def api(path):
    r = http.get(V1 + path)
    assert r.status_code == 200, r.text
    return r.json()


def state_hash():
    return api("/sim/state-hash")["hash"]


def drive(page):
    page.get_by_role("radio", name="Drive").click()
    expect(page.get_by_role("heading", name="Our pick")).to_be_visible()


def timeline(page):
    return page.get_by_label("Map time")


def rain_with(mm_first):
    """The real rain grid with chosen values: hour 0 and later hours of every cell, None = no data."""
    d = copy.deepcopy(api("/geo/rainfall"))
    for i, f in enumerate(d["cells"]["features"]):
        f["properties"]["mm"] = [mm_first(i, h) for h in range(len(d["hours"]))]
    return d


def mock_rain(page, data):
    page.route("**/api/v1/geo/rainfall", lambda r: r.fulfill(headers=CORS, json=data))


# ---------------------------------------------------------------- workspace
def test_sections_share_one_map(open_page):
    p = open_page("/explore")
    for link, title in SECTIONS:
        section(p, link)
        expect(p.get_by_role("heading", name=title).first).to_be_visible()
        assert p.evaluate("window.__rrMapInstances") == 1
    idle(p)


@pytest.mark.parametrize("size", [(1280, 820), (768, 1024), (390, 844)], ids=["desktop", "tablet", "phone"])
def test_no_horizontal_scroll(open_page, size):
    p = open_page(width=size[0], height=size[1])
    for path in PATHS:
        p.goto(f"{APP}/{path}")
        expect(p.get_by_role("heading").first).to_be_visible()
        assert p.evaluate("document.documentElement.scrollWidth - innerWidth") <= 0, path


def test_search_opens_underpass(open_page):
    p = open_page("/explore")
    box = p.get_by_role("combobox", name="Search the map")
    box.fill("KR Circle")
    p.get_by_role("option", name=re.compile("KR Circle underpass Underpass")).click()        # the place is also listed as a past incident
    expect(p.get_by_text("Flooding on record")).to_be_visible()
    expect(p.get_by_text("Matched to the exact road")).to_be_visible()


# ---------------------------------------------------------------- layers and time
@pytest.mark.parametrize("label,layer,prop", [
    ("Road susceptibility", "roads-susc", "line-opacity"), ("Community reports", "reports-clear", "icon-opacity"), ("Documented underpasses", "up-doc", "icon-opacity"),
    ("Other mapped underpasses", "up-osm", "icon-opacity"), ("Past flood incidents", "incidents", "icon-opacity"), ("Rainfall grid", "rain-fill", "fill-opacity"),
    ("Lakes and drains", "hydro-water", "fill-opacity"), ("3D buildings", "buildings-3d-mapped", "fill-extrusion-opacity"), ("Hillshade", "hillshade", "hillshade-exaggeration")])
def test_layer_switch_and_opacity(open_page, label, layer, prop):
    p = open_page("/explore")
    p.get_by_role("button", name="Map layers").click()
    sw = p.get_by_role("switch", name=f"{label} layer")
    before = sw.get_attribute("aria-checked") == "true"
    assert visible(p, layer) == before
    sw.click()
    expect(sw).to_have_attribute("aria-checked", str(not before).lower())
    assert visible(p, layer) != before
    if before:
        sw.click()
    a = p.evaluate("([l, k]) => JSON.stringify(__rrMap.getPaintProperty(l, k))", [layer, prop])
    p.get_by_label(f"{label} opacity").fill("0.3")
    assert p.evaluate("([l, k]) => JSON.stringify(__rrMap.getPaintProperty(l, k))", [layer, prop]) != a


def test_presets_and_layer_memory(open_page):
    p = open_page("/explore")
    p.get_by_role("button", name="Map layers").click()
    p.get_by_role("button", name="Flood history").click()
    expect(timeline(p).get_by_role("tab", name="Past")).to_have_attribute("aria-selected", "true")
    assert visible(p, "incidents") and not visible(p, "reports-clear")
    p.get_by_role("button", name="Clean").click()
    assert not visible(p, "incidents")
    section(p, "Underpasses")
    expect(p.get_by_text("8 of 8 documented")).to_be_visible()
    assert visible(p, "up-osm")
    section(p, "Explore")
    expect(p.get_by_text("Choose a destination")).to_be_visible()
    assert not visible(p, "incidents") and not visible(p, "up-osm")


def test_past_year_filter(open_page):
    p = open_page("/flood")
    recs = api("/historical-locations")["locations"]
    year = max(r["source_year"] for r in recs if r["source_year"])
    n = sum(r["source_year"] == year for r in recs)
    timeline(p).get_by_role("button", name=str(year)).click()
    expect(p.get_by_text(f"{n} of {len(recs)} records")).to_be_visible()
    assert str(year) in str(p.evaluate("JSON.stringify(__rrMap.getFilter('incidents'))"))


def test_forecast_scrub_play_and_missing_data(open_page):
    """Hour 2 is dry in half of the cells and missing in the rest; hour 3 has no data at all; hour 4 rains 12 mm."""
    p = open_page()
    mock_rain(p, rain_with(lambda i, h: {2: 0 if i % 2 else None, 3: None, 4: 12.0}.get(h, 0)))
    goto(p, "/weather")
    t, hour = timeline(p), p.get_by_role("slider", name="Forecast hour")
    cells = len(api("/geo/rainfall")["cells"]["features"])
    hour.fill("2")
    expect(t).to_contain_text(f"{(cells + 1) // 2} of {cells} cells have no data")
    hour.fill("3")
    expect(t).to_contain_text("No data for this hour.")
    expect(p.get_by_label("Weather", exact=True).get_by_text("No data").first).to_be_visible()
    idle(p)
    assert p.evaluate("__rrMap.queryRenderedFeatures({layers: ['rain-fill']}).length") == 0
    assert p.evaluate("__rrMap.queryRenderedFeatures({layers: ['rain-null']}).length") > 0
    hour.fill("4")
    expect(t).to_contain_text("Up to 12 mm")
    p.get_by_role("button", name="Play forecast").click()
    expect(p.get_by_role("button", name="Pause forecast")).to_be_visible()
    expect(hour).not_to_have_value("4", timeout=5000)


# ---------------------------------------------------------------- trips
def test_drive_route_matches_api(open_page):
    p = open_page("/explore?" + TRIP)
    drive(p)
    d = http.post(V1 + "/nav/route", json={"start": START, "end": END, "profile": "car", "objective": "balanced"}).json()
    best = next(r for r in d["routes"] if r["id"] == d["recommended_id"])
    card = p.get_by_role("article").filter(has_text="Recommended")
    expect(card).to_contain_text(f"{round(best['duration_s'] / 60)} min")
    idle(p)
    assert source_count(p, "routes") == len(d["routes"])
    p.get_by_role("button", name="Swap origin and destination").click()
    expect(p.get_by_role("combobox", name="Origin")).to_have_value("13.0620, 77.5930")


def test_walk_route_shows_ground_evidence(open_page):
    p = open_page("/explore?" + TRIP)
    expect(p.get_by_role("heading", name="Compare routes")).to_be_visible(timeout=45000)
    expect(p.get_by_text(re.compile("Best route right now|No route can be confidently recommended")).first).to_be_visible()
    idle(p)
    assert source_count(p, "routes") >= 1


def test_map_pick_sets_destination(open_page):
    p = open_page("/explore")
    p.get_by_role("button", name="Pick destination on map").click()
    expect(p.get_by_text("Tap the map to set the destination.")).to_be_visible()
    idle(p)
    p.mouse.click(850, 400)
    expect(p.get_by_role("combobox", name="Destination")).to_have_value(re.compile(r"^1[23]\.\d{4}, 77\.\d{4}$"))


def test_out_of_area_trip_is_refused(open_page):
    p = open_page()
    p.expect_errors = True
    goto(p, "/explore?from=12.0,77.6&to=13.0620,77.5930")
    p.get_by_role("radio", name="Drive").click()
    expect(p.get_by_text("Could not find routes")).to_be_visible()
    expect(p.get_by_text("inside the Bengaluru service area")).to_be_visible()


# ---------------------------------------------------------------- simulator
def open_simulator(open_page, preset=None, **kw):
    p = open_page("/explore?" + TRIP, **kw)
    drive(p)
    p.get_by_role("link", name="What if conditions change on this trip?").click()
    expect(p.get_by_text("In real conditions:")).to_be_visible()
    if preset:
        run(p, preset)
    return p


def run(p, preset):
    p.get_by_role("button", name=re.compile("^" + re.escape(preset))).click()
    p.get_by_role("button", name="Run simulation").click()
    expect(p.get_by_role("button", name="Reset to real conditions")).to_be_visible(timeout=45000)


def test_underpass_closure_reroutes_and_resets(open_page):
    h = state_hash()
    p = open_simulator(open_page, "Underpass on my route closes")
    expect(p.get_by_text("The route changes", exact=True)).to_be_visible()
    expect(p.get_by_text("SIMULATED: not real conditions")).to_be_visible()
    expect(timeline(p).get_by_role("tab", name="Simulation")).to_have_attribute("aria-selected", "true")
    idle(p)
    assert source_count(p, "closed-points") == 1 and visible(p, "sim-tint")
    p.get_by_role("tab", name="Before").click()
    expect(p.get_by_text("SIMULATED: not real conditions")).to_have_count(0)
    p.get_by_role("button", name="Reset to real conditions").click()
    expect(p.get_by_text("it is identical")).to_be_visible()
    assert source_count(p, "closed-points") == 0 and not visible(p, "sim-tint")
    expect(timeline(p).get_by_role("tab", name="Simulation")).to_be_disabled()
    assert state_hash() == h


def test_every_preset_runs_and_matches_api(open_page):
    title = {"rerouted": "The route changes", "unchanged_higher_risk": "Same route, higher hazard", "unchanged": "Nothing changes for this trip", "no_feasible_route": "No way through"}
    h = state_hash()
    p = open_simulator(open_page)
    for s in api("/sim/presets")["presets"]:
        want = http.post(V1 + "/sim/run", json={"start": START, "end": END, "profile": "car", "objective": "balanced", "events": s["events"]}).json()
        run(p, s["label"])
        expect(p.get_by_text(want["run_id"]).first).to_be_visible()             # same inputs, same run id
        expect(p.get_by_text(title[want["decision"]], exact=True)).to_be_visible()
        p.get_by_role("button", name="Reset to real conditions").click()
        expect(p.get_by_text("it is identical")).to_be_visible()
    assert state_hash() == h


def test_leaving_simulator_drops_simulation(open_page):
    p = open_simulator(open_page, "Underpass on my route closes")
    idle(p)
    section(p, "Explore")
    expect(p.get_by_text("SIMULATED: not real conditions")).to_have_count(0)
    expect(p.get_by_role("heading", name="Our pick")).to_be_visible()
    assert source_count(p, "closed-points") == 0 and source_count(p, "affected") == 0 and not visible(p, "sim-tint")


@pytest.mark.parametrize("tab", ["Now", "Past", "Forecast"])
def test_simulated_closures_hide_outside_simulation_time(open_page, tab):
    """With another time selected the simulation banner goes away, so simulated closures must go too."""
    p = open_simulator(open_page, "Underpass on my route closes")
    expect(p.get_by_text("SIMULATED: not real conditions")).to_be_visible()
    timeline(p).get_by_role("tab", name=tab).click()
    expect(p.get_by_text("SIMULATED: not real conditions")).to_have_count(0)
    drawn = [x for x in ("closed-icon", "closed-line", "affected-line", "event-fill") if visible(p, x)]
    assert not drawn or source_count(p, "closed-points") == 0, f"simulated closures still drawn on {tab}: {drawn}"


@pytest.mark.parametrize("name", UNRESOLVED)
def test_unresolved_underpass_cannot_be_closed(open_page, name):
    p = open_page("/simulator")
    p.get_by_role("combobox", name="Search the map").fill(name)
    p.get_by_role("option", name=re.compile(f"{name}.*underpass", re.I)).filter(has_text=re.compile("Underpass,")).first.click()
    expect(p.get_by_text("This underpass cannot be blocked")).to_be_visible()
    expect(p.get_by_role("button", name="Block this underpass")).to_have_count(0)


def test_block_a_road_from_the_map(open_page):
    p = open_simulator(open_page)
    idle(p)
    p.get_by_role("combobox", name="Search the map").fill("Sahakaranagar Road")
    p.get_by_role("option", name=re.compile("^Sahakaranagar Road")).first.click()
    p.get_by_role("button", name="Flood this road and close it").click()
    expect(p.get_by_label("Your scenario")).to_contain_text("floods and closes")
    p.get_by_role("button", name="Run simulation").click()
    expect(p.get_by_text("Roads that changed")).to_be_visible(timeout=45000)


# ---------------------------------------------------------------- live navigation
def test_navigation_follows_gps(open_page):
    p = open_page("/explore?" + TRIP, permissions=["geolocation"], geolocation={"latitude": 13.0725, "longitude": 77.58, "accuracy": 8})
    p.get_by_role("button", name=re.compile("^Start (navigation|.* anyway)")).first.click(timeout=45000)
    p.get_by_role("button", name="Start with my location").click()
    expect(p.get_by_role("progressbar", name="Route progress")).to_be_visible()
    expect(p.get_by_text("SIMULATED GPS")).to_have_count(0)                      # real geolocation, not the demo walk
    coords = p.evaluate("async () => (await __rrMap.getSource('routes').getData()).features[0].geometry.coordinates")
    lng, lat = coords[len(coords) // 2]
    p.context.set_geolocation({"latitude": lat, "longitude": lng, "accuracy": 8})
    expect(p.get_by_role("progressbar", name="Route progress")).not_to_have_attribute("aria-valuenow", "0")
    for i in range(4):                                                           # off route needs three good fixes in a row
        p.context.set_geolocation({"latitude": lat + 0.004 + i * 1e-5, "longitude": lng, "accuracy": 8})
        p.wait_for_timeout(400)
    expect(p.get_by_text("You have deviated from your planned route")).to_be_visible()
    p.get_by_role("button", name="Reroute from here").click()
    expect(p.get_by_text("Alternative routes")).to_be_visible()
    p.get_by_role("button", name="Exit navigation").click()
    expect(p.get_by_role("heading", name="Where are you walking?")).to_be_visible()


# ---------------------------------------------------------------- reports
def test_report_reaches_a_second_browser_and_can_be_voted_on(open_page):
    note = f"qa {time.time():.0f}"
    other = open_page("/reports?tab=dashboard")
    p = open_page("/reports")
    expect(p.get_by_role("button", name="Confirm location")).to_be_disabled()
    p.mouse.click(850, 400)
    p.get_by_role("button", name="Confirm location").click()
    p.get_by_role("button", name="Skip photo").click()
    expect(p.get_by_role("button", name="Next")).to_be_disabled()
    p.get_by_text("Waterlogging", exact=True).click()
    p.get_by_role("button", name="Next").click()
    p.get_by_label("Description").fill(note)
    p.get_by_role("button", name="Next").click()
    expect(p.get_by_role("button", name="Submit report")).to_be_disabled()
    p.get_by_text("I confirm this is what I saw").click()
    p.get_by_role("button", name="Submit report").click()
    expect(p.get_by_text("Report submitted")).to_be_visible()
    row = other.get_by_role("button", name=re.compile(note))
    expect(row).to_be_visible()                                                  # no reload in the second browser
    row.click()
    other.get_by_role("button", name="It is true").click()
    expect(other.get_by_text("Your confirmation was recorded")).to_be_visible()
    p.get_by_role("button", name="See it on the map").click()
    expect(p.get_by_text("1 confirm, 0 dispute")).to_be_visible()
    other.get_by_role("button", name="Not any more").click()
    expect(p.get_by_text("0 confirm, 1 dispute")).to_be_visible()                # live update; the same person changing their mind withdraws the confirmation
    http.post(V1 + "/demo/reset")


def test_one_person_cannot_corroborate_alone(open_page):
    """The app says two more PEOPLE make a report corroborated, so two clicks in one browser must not."""
    f = {"category": "flooding", "latitude": "12.98", "longitude": "77.63", "description": "qa vote", "severity": "high", "observation": "hazard", "client_id": "qa-client-00000001", "location_source": "map"}
    rep = http.post(V1 + "/reports", files={k: (None, v) for k, v in f.items()}).json()["id"]
    try:
        p = open_page()
        p.expect_errors = True
        goto(p, f"/reports?tab=dashboard&report={rep}")
        yes = p.get_by_role("button", name="It is true")
        for _ in range(2):
            yes.click()
            p.wait_for_timeout(1200)
        assert api(f"/reports/{rep}")["status"] != "COMMUNITY_CORROBORATED"
    finally:
        http.post(V1 + "/demo/reset")


def test_failed_submit_keeps_the_report(open_page):
    p = open_page()
    goto(p, "/reports?lat=12.98&lng=77.63&category=waterlogging")
    p.get_by_role("button", name="Confirm location").click()
    p.get_by_role("button", name="Skip photo").click()
    p.get_by_role("button", name="Next").click()
    p.get_by_label("Description").fill("qa retry")
    p.get_by_role("button", name="Next").click()
    p.get_by_text("I confirm this is what I saw").click()
    fail_with(p, r"/api/v1/reports$", 500, {"detail": "Storage failed."})
    p.get_by_role("button", name="Submit report").click()
    expect(p.get_by_role("alert")).to_contain_text("Storage failed.")
    p.get_by_role("button", name="Back to review").click()
    expect(p.get_by_text("qa retry")).to_be_visible()


# ---------------------------------------------------------------- failures
def test_fallback_weather_is_labelled(open_page):
    c = api("/weather/collection")
    c["is_live"], c["api_status"]["ok"], c["api_status"]["error"] = False, False, "timeout"
    p = open_page()
    p.route("**/api/v1/weather/collection*", lambda r: r.fulfill(headers=CORS, json=c))
    goto(p, "/weather")
    expect(p.get_by_text("Fallback data, not live.")).to_be_visible()


def test_geo_outage_is_not_shown_as_no_reports(open_page):
    """Unknown must not read as none: contract section 0."""
    p = open_page()
    fail_with(p, r"/api/v1/geo/features")
    goto(p, "/explore")
    expect(p.get_by_text("could not be loaded")).to_be_visible()
    expect(timeline(p)).not_to_contain_text("No community reports")


def test_geo_outage_on_drive(open_page):
    p = open_page()
    fail_with(p, r"/api/v1/nav/route")
    goto(p, "/explore?" + TRIP)
    p.get_by_role("radio", name="Drive").click()
    expect(p.get_by_text("Could not find routes")).to_be_visible()
    expect(p.get_by_text("The road database is not available.")).to_be_visible()
    assert source_count(p, "routes") == 0


def test_rain_outage_reads_as_unknown(open_page):
    p = open_page()
    fail_with(p, r"/api/v1/geo/rainfall", body={"detail": "Weather provider failed."})
    goto(p, "/weather")
    expect(timeline(p)).to_contain_text("No rain forecast available.")
    expect(p.get_by_text("Missing data is not the same as no rain.").first).to_be_visible()
    timeline(p).get_by_role("tab", name="Now").click()
    expect(timeline(p)).to_contain_text("No rain forecast:")


def test_old_rain_is_not_called_this_hour(open_page):
    """The grid says dry now and 9 mm three hours later. Three hours pass while the provider fails: "this hour" must not still be the dry one."""
    p = open_page()
    p.expect_errors = True
    p.clock.install()
    mock_rain(p, rain_with(lambda i, h: 0 if h < 2 else 9.0))
    goto(p, "/explore")
    expect(timeline(p)).to_contain_text("Rain forecast this hour: none expected")
    p.unroute("**/api/v1/geo/rainfall")
    p.route("**/api/v1/geo/rainfall", lambda r: r.fulfill(status=503, headers=CORS, json={"detail": "Weather provider failed."}))
    p.clock.fast_forward("03:00:00")
    p.wait_for_timeout(1500)
    expect(timeline(p)).not_to_contain_text("this hour: none expected")


def test_tiles_down_says_so(open_page):
    p = open_page()
    p.expect_errors = True
    p.route(re.compile(r":3010/"), lambda r: r.abort())
    p.goto(APP + "/explore")
    expect(p.get_by_text("Map tiles are not loading")).to_be_visible(timeout=45000)


def test_offline_says_so(open_page):
    p = open_page("/explore")
    p.expect_errors = True
    p.context.set_offline(True)
    p.get_by_role("button", name="Hebbal").click()
    expect(p.get_by_text("Could not find routes")).to_be_visible()


# ---------------------------------------------------------------- phone and accessibility
def test_phone_route_is_framed_in_the_free_map(open_page):
    """Both ends of a fitted trip must be between the timeline and the bottom sheet."""
    p = open_page("/explore?" + TRIP, mobile=True)
    expect(p.get_by_role("heading", name="Compare routes")).to_be_visible(timeout=45000)
    idle(p)
    top = timeline(p).bounding_box()
    sheet = p.get_by_label("Trip planner").bounding_box()
    ys = p.evaluate("pts => pts.map(c => __rrMap.project(c).y + __rrMap.getCanvas().getBoundingClientRect().top)", [[START["lng"], START["lat"]], [END["lng"], END["lat"]]])
    for y in ys:
        assert top["y"] + top["height"] <= y <= sheet["y"], (ys, top, sheet)


@pytest.mark.parametrize("mode", ["Walk", "Drive"])
def test_desktop_route_is_framed_in_the_free_map(open_page, mode):
    """Both ends of a fitted trip must be right of the panel and inside the window."""
    p = open_page("/explore?" + TRIP)
    p.get_by_role("radio", name=mode).click()
    expect(p.get_by_role("heading", name="Our pick" if mode == "Drive" else "Compare routes")).to_be_visible(timeout=45000)
    p.wait_for_timeout(1500)
    idle(p)
    panel = p.get_by_label("Trip planner").bounding_box()
    pts = p.evaluate("pts => pts.map(c => { const q = __rrMap.project(c), b = __rrMap.getCanvas().getBoundingClientRect(); return [q.x + b.left, q.y + b.top] })", [[START["lng"], START["lat"]], [END["lng"], END["lat"]]])
    for x, y in pts:
        assert panel["x"] + panel["width"] < x < 1280 and 0 < y < timeline(p).bounding_box()["y"], (pts, panel)


def test_phone_sheet_and_more_menu(open_page):
    p = open_page("/explore", mobile=True)
    sheet = p.get_by_label("Trip planner")
    half = sheet.bounding_box()["height"]
    p.get_by_role("button", name="Expand panel to full height").click()
    p.wait_for_timeout(500)
    assert sheet.bounding_box()["height"] > half * 1.5
    p.get_by_role("button", name="More").click()
    p.get_by_role("dialog", name="More pages").get_by_role("link", name="What-if Simulator").click()
    expect(p.get_by_role("heading", name="What if it floods?")).to_be_visible()


def test_covered_map_controls_leave_the_tab_order(open_page):
    p = open_page("/contributions")
    expect(p.get_by_role("heading", name="What you have reported")).to_be_visible()
    hidden = []
    for _ in range(40):
        p.keyboard.press("Tab")
        r = p.evaluate("""() => { const e = document.activeElement; if (!e || e === document.body) return null; const b = e.getBoundingClientRect();
          const t = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return t && !e.contains(t) && !t.contains(e) ? (e.getAttribute('aria-label') || e.textContent || e.tagName) : null }""")
        if r:
            hidden.append(r)
    assert not hidden, f"focus reaches controls hidden under the page: {hidden}"


def test_icon_buttons_are_named(open_page):
    p = open_page("/explore?" + TRIP)
    for path in ["Explore", "Weather", "Community Reports", "What-if Simulator"]:
        section(p, path)
        bad = p.evaluate("""() => [...document.querySelectorAll('button, a, input, select')].filter(e => e.offsetParent && !(e.getAttribute('aria-label') || e.innerText.trim() || e.title || e.labels?.length)).map(e => e.outerHTML.slice(0, 140))""")
        assert not bad, (path, bad)


def test_keyboard_reaches_search_with_visible_focus(open_page):
    p = open_page("/explore", reduced_motion="reduce")
    names = []
    for _ in range(45):
        p.keyboard.press("Tab")
        f = p.evaluate("""() => { const e = document.activeElement; if (!e || e === document.body) return null; const ring = x => { const c = getComputedStyle(x); return c.outlineStyle !== 'none' || c.boxShadow !== 'none' };
          return { n: e.getAttribute('aria-label') || e.labels?.[0]?.innerText || e.innerText.slice(0, 40) || e.tagName, ring: ring(e) || (e.parentElement && ring(e.parentElement)) } }""")
        if f:
            names.append(f)
    seen = {f["n"] for f in names}
    assert {"Search the map", "Map layers", "Explore"} <= seen, seen
    assert not [f["n"] for f in names if not f["ring"]], "no visible focus"
    box = p.get_by_role("combobox", name="Search the map")
    box.fill("Hebbal")
    expect(p.get_by_role("option").first).to_be_visible()
    box.press("ArrowDown")
    box.press("Enter")
    expect(p.get_by_role("button", name="Go here")).to_be_visible()


def test_reduced_motion_skips_animation(open_page):
    p = open_page("/explore", reduced_motion="reduce")
    p.get_by_role("radio", name="2D").click()
    p.wait_for_timeout(150)
    assert p.evaluate("__rrMap.getPitch()") == 0
