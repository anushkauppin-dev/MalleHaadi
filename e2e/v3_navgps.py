"""v3 item 4b: real-geolocation mode: weak accuracy, deviation->reroute, denied."""
import re, json, httpx
from playwright.sync_api import sync_playwright
import os; APP=os.environ.get("APP","http://localhost:5173"); API=os.environ.get("API","http://localhost:8010"); SS="screenshots/"
def note(*a): print(*a,flush=True)
INIT="sessionStorage.setItem('rainroute.introSeen','1');"
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path="/usr/bin/google-chrome")
    c=b.new_context(viewport={"width":1280,"height":900},permissions=["geolocation"],geolocation={"latitude":13.1337,"longitude":77.5683,"accuracy":10}); p=c.new_page(); errs=[]
    p.add_init_script(INIT); p.on("pageerror",lambda e: errs.append(str(e)[:150])); p.on("console",lambda m: errs.append(m.text[:120]) if m.type=="error" else None)
    p.goto(APP+"/explore"); p.wait_for_timeout(1500); p.get_by_role("button",name="Yeshwanthpur").click(); p.wait_for_timeout(9000)
    p.get_by_role("button",name="Start navigation").click(); p.wait_for_timeout(2000)
    ls=json.loads(p.evaluate("localStorage.getItem('rainroute.lastJourney')")); act=json.loads(p.evaluate("localStorage.getItem('rainroute.activeRoute')")); rt=[r for r in ls["routes"] if r["id"]==act["route_id"]][0]; co=rt["coordinates"]
    p.get_by_role("button",name=re.compile("Start with my location")).click(); p.wait_for_timeout(2500)
    t=p.locator("body").inner_text(); note("GPS nav:", "SIMULATED" in t, re.findall(r"(Turn [a-z ]+|Continue[^\n]*|Head [^\n]*)",t)[:2], p.locator("[role=progressbar]").get_attribute("aria-valuenow"))
    # walk along route with good accuracy
    for k in (20,60,120):
        c.set_geolocation({"latitude":co[k][0],"longitude":co[k][1],"accuracy":10}); p.wait_for_timeout(1800)
        note(" fix idx",k,"progress",p.locator("[role=progressbar]").get_attribute("aria-valuenow"))
    p.screenshot(path=SS+"v3_36_gps_good.png")
    # weak accuracy
    c.set_geolocation({"latitude":co[200][0],"longitude":co[200][1],"accuracy":300}); p.wait_for_timeout(2000)
    t=p.locator("body").inner_text(); note("weak GPS banner:",re.findall(r"GPS signal is weak[^\n]*",t), "progress",p.locator("[role=progressbar]").get_attribute("aria-valuenow")); p.screenshot(path=SS+"v3_37_gps_weak.png")
    # deviation: ~400 m east of the route, 3+ fixes
    la,ln=co[120]
    for i in range(4):
        c.set_geolocation({"latitude":la,"longitude":ln+0.004+i*0.00001,"accuracy":10}); p.wait_for_timeout(1500)
    t=p.locator("body").inner_text(); note("deviation:",re.findall(r"(You have deviated[^\n]*|You are far from[^\n]*)",t)); p.screenshot(path=SS+"v3_38_deviation.png")
    n0=p.evaluate("performance.getEntriesByType('resource').length")
    p.get_by_role("button",name=re.compile("Reroute from here")).click(); p.wait_for_timeout(25000)
    res=[x for x in p.evaluate("performance.getEntriesByType('resource').map(r=>r.name)") if "evaluate" in x]; note("evaluate calls:",len(res))
    t=p.locator("body").inner_text(); note("after reroute:",t[t.find("Routes"):t.find("Routes")+500].replace("\n"," | ")); p.screenshot(path=SS+"v3_39_reroute.png"); note("picker:",p.locator("[role=dialog]").first.inner_text().replace("\n"," | ") if p.locator("[role=dialog]").count() else None)
    # denied
    c2=b.new_context(viewport={"width":1280,"height":900}); q=c2.new_page(); q.add_init_script(INIT)
    q.goto(APP+"/navigate?journey="+act["journey_id"]+"&route="+act["route_id"]); q.wait_for_timeout(3000)
    note("denied ctx url ok; start card:",q.locator("body").inner_text()[q.locator("body").inner_text().find("LIVE NAV"):][:200].replace("\n"," | "))
    if q.get_by_role("button",name=re.compile("Start with my location")).count():
        q.get_by_role("button",name=re.compile("Start with my location")).click(); q.wait_for_timeout(3000)
    t=q.locator("body").inner_text(); note("DENIED:",re.findall(r"(Location is blocked[^\n]*|GPS is not available[^\n]*|Location permission[^\n]*|Try my location again)",t)); q.screenshot(path=SS+"v3_40_denied.png")
    note("errors",errs)
