import re, os, httpx
from playwright.sync_api import sync_playwright
os.chdir(os.path.dirname(os.path.abspath(__file__)))
API="http://localhost:8010"; APP="http://localhost:5173"; SS="screenshots/"
errs={"c1":[],"c2":[],"m":[]}
def note(*a): print(*a, flush=True)
def ctx(b,name,**kw):
    c=b.new_context(permissions=["geolocation"], geolocation={"latitude":12.91932,"longitude":77.63575}, **kw)
    p=c.new_page()
    p.on("console", lambda m: errs[name].append(("console."+m.type,m.text)) if m.type in("error","warning") else None)
    p.on("pageerror", lambda e: errs[name].append(("pageerror",str(e))))
    p.on("requestfailed", lambda r: errs[name].append(("reqfailed",r.url+" "+str(r.failure))))
    p.on("response", lambda r: errs[name].append(("http%d"%r.status,r.url)) if r.status>=400 else None)
    return c,p
def popup_marker(p, text):
    mk=p.locator(".leaflet-marker-icon")
    for i in range(mk.count()):
        try: mk.nth(i).click(timeout=1000, force=True)
        except Exception: continue
        p.wait_for_timeout(250)
        if p.locator(".leaflet-popup-content").count() and text in p.locator(".leaflet-popup-content").inner_text():
            return i
    return None
def pop(p): return p.locator(".leaflet-popup-content").inner_text().replace("\n"," | ") if p.locator(".leaflet-popup-content").count() else None
httpx.post(API+"/api/v1/demo/reset")
with sync_playwright() as pw:
    b=pw.chromium.launch()
    c1,p1=ctx(b,"c1",viewport={"width":1280,"height":800}); c2,p2=ctx(b,"c2",viewport={"width":1280,"height":800})
    for p in (p1,p2): p.goto(APP)
    p1.wait_for_timeout(4000); p2.wait_for_timeout(1000)
    # S3
    i1=popup_marker(p1,"Water pooling"); i2=popup_marker(p2,"Water pooling"); note("S3 markers",i1,i2, pop(p2))
    p1.get_by_role("button",name=re.compile(r"Verify \(")).click(); p1.wait_for_timeout(2000)
    note("c1 after verify:",pop(p1)); note("c2 popup (open) :",pop(p2))
    p2.screenshot(path=SS+"03a_c2_synced.png")
    p2.locator(".leaflet-popup-close-button").click(); popup_marker(p2,"Water pooling"); note("c2 reopened:",pop(p2))
    p1.get_by_role("button",name=re.compile(r"Verify \(")).click(); p1.wait_for_timeout(1500)
    note("c1 verify x2:",pop(p1))
    p2.locator(".leaflet-popup-close-button").click(); popup_marker(p2,"Water pooling"); note("c2 reopened:",pop(p2))
    p1.get_by_role("button",name=re.compile(r"Dispute \(")).click(); p1.wait_for_timeout(1500); note("c1 dispute:",pop(p1))
    p1.screenshot(path=SS+"03b_c1_popup.png")
    api=[r for r in httpx.get(API+"/api/v1/reports").json()["reports"] if r["id"]=="rep_seed_5"][0]; note("API seed5:",api["verify_count"],api["dispute_count"],api["verification"])
    # S4 passable
    p1.keyboard.press("Escape")
    p1.get_by_role("button",name="Report",exact=True).click(); p1.wait_for_timeout(400)
    p1.get_by_text("Path is passable").click()
    p1.get_by_role("button",name="My location",exact=True).click(); p1.wait_for_timeout(800)
    p1.fill("#desc","Dry and walkable (QA)")
    p1.screenshot(path=SS+"04a_passable_form.png")
    p1.get_by_role("button",name=re.compile("Submit: path is passable")).click(); p1.wait_for_timeout(3000)
    rs=httpx.get(API+"/api/v1/reports").json()["reports"]; note("passable report:",[ (r["observation"],r["category"],r["severity"],r["source"]) for r in rs if r["description"].startswith("Dry")])
    note("c2 toasts:",p2.locator("[role=status]").all_inner_texts()); p2.screenshot(path=SS+"04b_c2_after_passable.png")
    # S4 offline
    c2.set_offline(True); p2.wait_for_timeout(4000)
    note("OFFLINE pill title:",p2.locator("[role=status]").first.get_attribute("title"), "|", p2.locator("[role=status]").first.inner_text())
    p2.screenshot(path=SS+"04c_offline.png")
    # create report while c2 offline, then come back and check it re-syncs w/o reload
    httpx.post(API+"/api/v1/reports",json=dict(category="debris",severity="low",latitude=12.9400,longitude=77.6300,description="while offline QA"))
    n_off=p2.locator(".leaflet-marker-icon").count()
    c2.set_offline(False); p2.wait_for_timeout(14000)
    note("ONLINE pill:",p2.locator("[role=status]").first.get_attribute("title"),"markers off/on:",n_off,p2.locator(".leaflet-marker-icon").count(), "api count",len(httpx.get(API+"/api/v1/reports").json()["reports"]))
    p2.screenshot(path=SS+"04d_reconnected.png")
    # reset via menu
    p1.get_by_role("button",name="Menu").click(); p1.wait_for_timeout(300); p1.screenshot(path=SS+"04e_menu.png")
    p1.on("dialog", lambda d: d.accept())
    p1.get_by_role("menuitem",name=re.compile("Reset",re.I)).click(); p1.wait_for_timeout(3500)
    note("after reset api count:",len(httpx.get(API+"/api/v1/reports").json()["reports"]),"c1 markers",p1.locator(".leaflet-marker-icon").count(),"c2 markers",p2.locator(".leaflet-marker-icon").count())
    note("c2 body route A:", re.sub(r"\s+"," ",p2.inner_text("body"))[ p2.inner_text("body").find("Route A is")-0:][:120])
    p2.screenshot(path=SS+"04f_c2_after_reset.png"); p1.screenshot(path=SS+"04g_c1_after_reset.png")
    # S5 mobile
    c3,p3=ctx(b,"m",viewport={"width":390,"height":844},has_touch=True,is_mobile=True)
    p3.goto(APP); p3.wait_for_timeout(4000); p3.screenshot(path=SS+"05a_mobile.png")
    note("mobile overflow:", p3.evaluate("document.documentElement.scrollWidth>window.innerWidth"))
    p3.get_by_role("button",name="Report",exact=True).click(); p3.wait_for_timeout(500); p3.screenshot(path=SS+"05b_mobile_report.png")
    note("mobile drawer box:",p3.get_by_role("dialog").bounding_box())
    p3.set_input_files("#photo","puddle.png"); p3.wait_for_timeout(2500); p3.screenshot(path=SS+"05c_mobile_analysis.png")
    for k,v in errs.items(): note("ERRS",k,[e for e in v if "tile.openstreetmap" not in e[1]])
    b.close()
httpx.post(API+"/api/v1/demo/reset")
