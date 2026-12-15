"""Item 7: 3 browser contexts, real-time propagation, CLEAR->UNCERTAIN->BLOCKED."""
import re, httpx, sys
from playwright.sync_api import sync_playwright
API="http://localhost:8010"; APP="http://localhost:5173"; SS="screenshots/"
ARGS=["--use-fake-ui-for-media-stream","--use-fake-device-for-media-stream"]
def note(*a): print(*a, flush=True)
def ctx(b,errs,name,cam=False):
    c=b.new_context(viewport={"width":1280,"height":900},permissions=["geolocation","camera"] if cam else ["geolocation"],geolocation={"latitude":13.12273,"longitude":77.56408})
    p=c.new_page()
    p.on("console",lambda m: errs[name].append(m.text) if m.type=="error" else None)
    p.on("pageerror",lambda e: errs[name].append("pageerror "+str(e)))
    return c,p
def route_state(p):
    t=p.locator("body").inner_text()
    return {"headline":re.findall(r"(Route [AB] is recommended|No route can be confidently recommended)",t)[:1],
            "badges":re.findall(r"\n(CLEAR|BLOCKED|UNCERTAIN|UNKNOWN)\n",t)[:4]}
httpx.post(API+"/api/v1/demo/reset",timeout=60)
errs={"c1":[],"c2":[],"c3":[]}
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path="/usr/bin/google-chrome",args=ARGS)
    c2,p2=ctx(b,errs,"c2"); c3,p3=ctx(b,errs,"c3"); c1,p1=ctx(b,errs,"c1",cam=True)
    p2.goto(APP); p2.wait_for_timeout(1500); p2.get_by_role("button",name="Yeshwanthpur").click(); p2.wait_for_timeout(8000)
    note("C2 before:",route_state(p2)); p2.screenshot(path=SS+"v2_60_c2_before.png")
    p3.goto(APP+"/reports"); p3.wait_for_timeout(1500); p3.get_by_role("tab",name="Community dashboard").click(); p3.wait_for_timeout(2500)
    n_before=p3.locator("main").inner_text().split("TOTAL REPORTS")[1][:8].split()[0]; note("C3 total before:",n_before)
    # C1 submits
    p1.goto(APP+"/reports"); p1.wait_for_timeout(2000)
    p1.get_by_role("button",name="Use my GPS").click(); p1.wait_for_timeout(1000); p1.get_by_role("button",name="Next").click()
    p1.get_by_label("Waterlogging").check(force=True); p1.locator("input[name=sev]").nth(2).check(force=True)
    p1.get_by_placeholder(re.compile("What should others know")).fill("QA realtime waterlogging")
    p1.get_by_role("button",name="Next").click(); p1.wait_for_timeout(400)
    p1.get_by_role("button",name="Open camera").click(); p1.wait_for_timeout(2000)
    p1.get_by_role("button",name="Capture photo").click(); p1.wait_for_timeout(500)
    p1.get_by_role("button",name="Next").click(); p1.get_by_role("button",name="Submit report").click()
    p1.wait_for_selector("text=Report submitted",timeout=10000); note("C1 submitted")
    p2.wait_for_timeout(4000)  # NO RELOAD
    p2.screenshot(path=SS+"v2_61_c2_after_report.png"); p3.screenshot(path=SS+"v2_62_c3_after_report.png")
    note("C2 after:",route_state(p2)); 
    note("C2 toasts:",[x for x in p2.locator("[aria-live], [role=status], [role=alert]").all_inner_texts() if x.strip()])
    t3=p3.locator("main").inner_text(); note("C3 total after:",t3.split("TOTAL REPORTS")[1][:8].split()[0],"| first card:",t3.split("29 shown")[-1][:120].replace("\n"," | ") if "shown" in t3 else "")
    note("C3 toasts:",[x for x in p3.locator("[role=status], [role=alert], .rr-feat-in").all_inner_texts() if "New report" in x])
    t2=p2.locator("body").inner_text(); i=t2.find("UNCERTAIN"); note("C2 UNCERTAIN reasons:",t2[max(0,i-200):i+600].replace("\n"," | "))
    r=httpx.get(API+"/api/v1/reports").json()["reports"]; mine=[x for x in r if x["description"]=="QA realtime waterlogging"][0]; rid=mine["id"]; note("report",rid,mine["status"],mine["area"])
    # corroborate from c3 (dashboard)
    p3.locator("main button").filter(has_text="just now").first.click()
    p3.wait_for_timeout(800)
    p3.get_by_role("button",name=re.compile("Corroborate")).click(); p3.wait_for_timeout(2500)
    p3.screenshot(path=SS+"v2_63_c3_corroborate1.png")
    rr=httpx.get(f"{API}/api/v1/reports/{rid}").json(); note("after c3 vote:",rr["status"],rr["verify_count"]); note("C2 after vote1:",route_state(p2))
    # corroborate from c2 (Explore): find marker/drawer with Verify
    found=False
    p2.get_by_label(re.compile("uncertain, ")).first.click(); p2.wait_for_timeout(800)
    p2.screenshot(path=SS+"v2_64a_c2_segment_drawer.png")
    note("C2 segment drawer:",p2.locator("[role=dialog]").first.inner_text()[:700].replace("\n"," | "))
    p2.get_by_text("Open details").nth(1).click(); p2.wait_for_timeout(800)
    found=p2.get_by_role("button",name=re.compile("^Verify")).count()>0
    note("C2 found report drawer:",found); p2.screenshot(path=SS+"v2_64_c2_drawer.png")
    if found:
        p2.get_by_role("button",name=re.compile("^Verify")).first.click(); p2.wait_for_timeout(3500)
    rr=httpx.get(f"{API}/api/v1/reports/{rid}").json(); note("after c2 vote:",rr["status"],rr["verify_count"])
    p2.screenshot(path=SS+"v2_65_c2_blocked.png"); note("C2 final:",route_state(p2))
    t2=p2.locator("body").inner_text(); note("No-route banner:", "No route can be confidently recommended" in t2, "| BLOCKED shown:", "BLOCKED" in t2)
    i=t2.find("BLOCKED"); note("C2 BLOCKED reasons:",t2[max(0,i-100):i+500].replace("\n"," | "))
    p3.wait_for_timeout(1500); p3.screenshot(path=SS+"v2_66_c3_final.png")
    note("C3 report badge:", p3.locator("main").inner_text().split("29 shown")[-1][:200].replace("\n"," | "))
    note("ERRORS",errs)
httpx.post(API+"/api/v1/demo/reset",timeout=60)
