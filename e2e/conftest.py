"""Browser suite for the MalleHaadi map workspace.

    cd rainroute/e2e && .venv/bin/python -m pytest -q
Needs a build that exposes window.__rrMap (dev server, or VITE_E2E=1) and an ISOLATED backend: the suite files and resets reports.
Env: RAINROUTE_APP (default http://localhost:5174), RAINROUTE_API (default http://localhost:8020), RAINROUTE_SHOTS (screenshots on failure).
"""
import os
import re
import time
from pathlib import Path

import httpx
import pytest
from playwright.sync_api import sync_playwright

APP = os.getenv("RAINROUTE_APP", "http://localhost:5174").rstrip("/")
API = os.getenv("RAINROUTE_API", "http://localhost:8020").rstrip("/")
V1 = API + "/api/v1"
SHOTS = os.getenv("RAINROUTE_SHOTS")
LIVE = re.compile(r":(8010|5173)(/|$)")          # the user's own app: never touched by tests
ARGS = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
CORS = {"access-control-allow-origin": "*"}

collect_ignore_glob = ["e2e*.py", "rr_*.py", "v3_*.py"]      # scripts for the previous UI


def pytest_configure(config):
    for url in (APP, API):
        if LIVE.search(url):
            pytest.exit(f"Refusing to run against {url}: ports 8010 and 5173 hold live data. Use an isolated backend and build.", 2)


@pytest.fixture(scope="session")
def browser():
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=ARGS)
        yield b
        b.close()


@pytest.fixture(scope="session", autouse=True)
def servers():
    """Skip nothing: a server that is down is an error, not a pass."""
    assert httpx.get(V1 + "/health", timeout=10).status_code == 200
    html = httpx.get(APP, timeout=10)
    assert html.status_code == 200
    httpx.post(V1 + "/demo/reset", timeout=60)
    yield
    httpx.post(V1 + "/demo/reset", timeout=60)


@pytest.fixture
def open_page(browser, request):
    """Factory for pages in their own context. Fails the test on page errors, unexpected console errors or requests to live ports."""
    made = []

    def make(path=None, width=1280, height=820, mobile=False, **kw):
        if mobile:
            kw = {"has_touch": True, "is_mobile": True, **kw}
            width, height = 390, 844
        ctx = browser.new_context(viewport={"width": width, "height": height}, **kw)
        page = ctx.new_page()
        page.set_default_timeout(20000)
        page.problems, page.expect_errors = [], False
        page.on("pageerror", lambda e: page.problems.append(f"page error: {e}"))
        page.on("console", lambda m: page.problems.append(f"console: {m.text[:300]}") if m.type == "error" else None)
        page.on("response", lambda r: page.problems.append(f"HTTP {r.status} {r.url[:200]}") if r.status >= 400 else None)
        page.live_hits = []
        page.on("request", lambda r: page.live_hits.append(r.url) if LIVE.search(r.url) else None)
        ctx.route(LIVE, lambda r: r.abort())
        made.append(page)
        if path:
            goto(page, path)
        return page

    yield make
    failed = getattr(request.node, "rep_call", None) is not None and request.node.rep_call.failed
    try:
        for i, page in enumerate(made):
            if failed and SHOTS:
                Path(SHOTS).mkdir(parents=True, exist_ok=True)
                page.screenshot(path=f"{SHOTS}/FAIL-{request.node.name}-{i}.png")
        hits = [u for p in made for u in p.live_hits]
        assert not hits, f"page called live ports: {hits[:3]}"
        if not failed:
            for page in made:
                if not page.expect_errors:
                    assert not page.problems, page.problems[:5]
    finally:
        for page in made:
            page.context.close()


@pytest.hookimpl(hookwrapper=True)
def pytest_runtest_makereport(item, call):
    out = yield
    rep = out.get_result()
    setattr(item, "rep_" + rep.when, rep)


# ---------------------------------------------------------------- helpers
def idle(page, timeout=45):
    """Wait until the map has tiles and stands still."""
    page.wait_for_function("window.__rrMap && window.__rrMap.isStyleLoaded()", timeout=60000)
    end, calm = time.time() + timeout, 0
    while time.time() < end and calm < 2:
        calm = calm + 1 if page.evaluate("__rrMap.loaded() && __rrMap.areTilesLoaded() && !__rrMap.isMoving()") else 0
        page.wait_for_timeout(200)


def goto(page, path):
    page.goto(APP + path)
    idle(page)


def section(page, name):
    """Change section inside the app, so the shared map and stores survive."""
    page.get_by_role("navigation", name="Primary").get_by_role("link", name=name, exact=True).click()


def visible(page, layer):
    return page.evaluate("id => __rrMap.getLayoutProperty(id, 'visibility') !== 'none'", layer)


def source_count(page, source):
    """Features in a GeoJSON source, independent of what is on screen."""
    return page.evaluate("async id => (await __rrMap.getSource(id).getData()).features.length", source)


def tap_map(page, lng, lat):
    """Click the map canvas at a coordinate."""
    pt = page.evaluate("([x, y]) => { const p = __rrMap.project([x, y]), b = __rrMap.getCanvas().getBoundingClientRect(); return [p.x + b.left, p.y + b.top] }", [lng, lat])
    page.mouse.click(*pt)


def fail_with(page, pattern, status=503, body=None):
    """Answer matching API calls with an error, including the CORS header a real answer has."""
    page.expect_errors = True
    page.route(re.compile(pattern), lambda r: r.fulfill(status=status, headers=CORS, json=body or {"detail": "The road database is not available.", "code": "GEO_UNAVAILABLE"}))
