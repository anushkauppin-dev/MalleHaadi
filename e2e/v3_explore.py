"""v3 item 3: Explore."""
import re, json, httpx
from playwright.sync_api import sync_playwright
import os; APP=os.environ.get("APP","http://localhost:5173"); API=os.environ.get("API","http://localhost:8010"); SS="screenshots/"
def note(*a): print(*a,flush=True)
def ev_api(s,e):
    return httpx.post(API+"/api/v1/routes/evaluate",json={"start":{"lat":s[0],"lng":s[1]},"end":{"lat":e[0],"lng":e[1]}},timeout=90).json()
httpx.post(API+"/api/v1/demo/reset",timeout=60)
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path="/usr/bin/google-chrome")
    c=b.new_context(viewport={"width":1280,"height":900}); p=c.new_page(); errs=[]
    p.add_init_script("sessionStorage.setItem('rainroute.introSeen','1')")
    p.on("console",lambda m: errs.append(m.text[:120]) if m.type=="error" else None); p.on("pageerror",lambda e: errs.append("PE "+str(e)[:150]))
    p.goto(APP+"/explore"); p.wait_for_timeout(2000)
    note("origin default:",p.locator("input").first.input_value())
    for name in ["Yeshwanthpur","Hebbal","Whitefield","Koramangala"]:
        d=p.get_by_placeholder("Where to? Search Bengaluru"); 
        if not d.count(): d=p.locator("input").nth(1)
        d.fill(""); d.click(); d.type(name,delay=40); p.locator("[role=option]").first.wait_for(timeout=15000)
        opts=p.locator("[role=option]"); note(name,"options:",opts.count())
        opts.first.click(); p.wait_for_timeout(11000)
        t=p.locator("body").inner_text()
        note("  hero:", "Take Route" in t, re.findall(r"(Take Route [A-C]|No route can be confidently recommended|No route is clear[^\n]*)",t)[:2], "| cards:",re.findall(r"\n(Route [A-C])\n(?:RECOMMENDED\n)?\n?(\d+ h \d+ min|\d+ min)",t))
        p.screenshot(path=f"{SS}v3_21_explore_{name}.png")
    # map click
    p.get_by_label("Pick destination on map").click(); p.mouse.click(1000,500); p.wait_for_timeout(11000)
    note("map-click dest:",p.locator("input").nth(1).input_value()); p.screenshot(path=SS+"v3_22_mapclick.png")
    note("errors",errs)
    # evidence coverage compare on BMSIT->Yeshwanthpur
    p.get_by_role("button",name="Yeshwanthpur").click(); p.wait_for_timeout(9000)
    ls=json.loads(p.evaluate("localStorage.getItem('rainroute.lastJourney')")); s=ls["start"]; e=ls["end"]
    api=ev_api((s["lat"],s["lng"]),(e["lat"],e["lng"])); ra=[r for r in api["routes"] if r["id"]==api["recommended_route_id"]] or api["routes"][:1]; ra=ra[0]; ec=ra["evidence_coverage"]
    t=p.locator("body").inner_text(); seg=t[t.find("Evidence coverage"):t.find("Evidence coverage")+900]
    note("API ec:",json.dumps(ec)[:900]); note("UI panel:",seg.replace("\n"," | "))
    exp={"weather %":round(ec["weather"]["fraction"]*100) if ec["weather"]["fraction"] is not None else None,"weather n":(ec["weather"]["samples_with_data"],ec["weather"]["samples_total"]),
     "hist %":round(ec["historical"]["fraction"]*100) if ec["historical"]["fraction"] is not None else None,"ground %":round(ec["ground_observation"]["fraction"]*100),"fresh n":ec["ground_observation"]["fresh_observation_count"],
     "ver":ec["verification"],"unobs":(round(ec["unobserved"]["fraction"]*100),round(ec["unobserved"]["length_m"]/1000,1),len(ec["unobserved"]["segment_indices"])),"conf":ec["conflicts"]["count"],"fresh/aging/stale":(ec["freshness"]["fresh_count"],ec["freshness"]["aging_count"],ec["freshness"]["stale_count"])}
    note("EXPECTED from API:",exp)
    # segment click
    p.get_by_label(re.compile("^Segment 3, ")).first.click(); p.wait_for_timeout(900); p.screenshot(path=SS+"v3_23_segment.png"); note("segment drawer:",(p.locator("[role=dialog]").first.inner_text()[:500] if p.locator("[role=dialog]").count() else p.locator("body").inner_text()[-600:]).replace("\n"," | "))
