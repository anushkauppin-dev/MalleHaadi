import json, re, sys, time, httpx
from playwright.sync_api import sync_playwright
API="http://localhost:8010"; APP="http://localhost:5173"; SS="screenshots/"
import os; os.chdir(os.path.dirname(os.path.abspath(__file__)))
log=[]; errs={"c1":[],"c2":[]}
def note(*a): print(*a, flush=True)
def ctx(b,name,**kw):
    c=b.new_context(permissions=["geolocation"], geolocation={"latitude":12.91932,"longitude":77.63575}, **kw)
    p=c.new_page()
    p.on("console", lambda m: errs[name].append(("console."+m.type,m.text)) if m.type in("error","warning") else None)
    p.on("pageerror", lambda e: errs[name].append(("pageerror",str(e))))
    p.on("requestfailed", lambda r: errs[name].append(("reqfailed",r.url+" "+str(r.failure))))
    p.on("response", lambda r: errs[name].append(("http%d"%r.status,r.url)) if r.status>=400 else None)
    return c,p
httpx.post(API+"/api/v1/demo/reset")
with sync_playwright() as pw:
    b=pw.chromium.launch()
    c1,p1=ctx(b,"c1",viewport={"width":1280,"height":800})
    c2,p2=ctx(b,"c2",viewport={"width":1280,"height":800})
    for p in (p1,p2): p.goto(APP)
    p1.wait_for_timeout(5000); p2.wait_for_timeout(1000)
    p1.screenshot(path=SS+"01_load.png")
    body=p1.inner_text("body"); open(SS+"01_body.txt","w").write(body)
    note("BODY1:\n",body[:2500])
    p2.screenshot(path=SS+"01_load_c2.png")
    note("leaflet markers:",p1.locator(".leaflet-marker-icon").count(), "paths",p1.locator("path.leaflet-interactive").count())

    # weather chip expand + historical/demo popups
    p1.get_by_text("No rain").click(); p1.wait_for_timeout(500)
    note("WEATHER:", p1.inner_text("body")[p1.inner_text("body").find("No rain"):][:400])
    p1.screenshot(path=SS+"01b_weather.png")
    p1.get_by_text("No rain").click()
    # click a seed marker (the red ! near route A) and a historical marker
    mk=p1.locator(".leaflet-marker-icon")
    for i in range(mk.count()):
        try:
            mk.nth(i).click(timeout=1500, force=True); p1.wait_for_timeout(300)
            t=p1.locator(".leaflet-popup-content").inner_text() if p1.locator(".leaflet-popup-content").count() else ""
            if t: note("POPUP",i,repr(t[:200]).replace("\\n"," | "))
        except Exception as e: pass
    p1.screenshot(path=SS+"01c_popup.png")
    p1.keyboard.press("Escape")
    p1.reload(); p1.wait_for_timeout(3500)
    n1=p1.locator(".leaflet-marker-icon").count()
    note("markers before",n1, "c2",p2.locator(".leaflet-marker-icon").count())

    # === scenario 2 ===
    p1.get_by_role("button",name="Report",exact=True).click(); p1.wait_for_timeout(500)
    p1.set_input_files("#photo","puddle.png"); p1.wait_for_timeout(3000)
    p1.screenshot(path=SS+"02a_analysis.png")
    d=p1.get_by_role("dialog").inner_text(); note("DRAWER:",d[:1200])
    p1.get_by_role("button",name="My location",exact=True).click(); p1.wait_for_timeout(1500)
    p1.select_option("#cat","waterlogging"); p1.select_option("#sev","high")
    note("LOC:", [l for l in p1.get_by_role("dialog").inner_text().splitlines() if "Selected" in l])
    p1.screenshot(path=SS+"02b_form.png")
    p1.get_by_role("button",name=re.compile("Submit hazard")).click()
    t0=time.time(); p2.wait_for_timeout(4000)
    p2.screenshot(path=SS+"02c_ctx2_after.png"); p1.screenshot(path=SS+"02d_ctx1_after.png")
    b2=p2.inner_text("body"); note("C2 body has no-confident:", "No route can be confidently recommended" in b2, "Blocked" in b2)
    note("C2 toasts:", [t for t in p2.locator("[role=status]").all_inner_texts()])
    note("C1 toasts:", [t for t in p1.locator("[role=status]").all_inner_texts()])
    note("markers c2 after", p2.locator(".leaflet-marker-icon").count(), "c1", p1.locator(".leaflet-marker-icon").count())
    i=b2.find("Route A"); note("C2 route A:", b2[i:i+200].replace("\n"," | "))
    note("API recommended:", httpx.post(API+"/api/v1/routes/evaluate",json={"start":{"lat":12.9352,"lng":77.6245},"end":{"lat":12.9116,"lng":77.6474}}).json()["recommended_route_id"])
    b.close()
