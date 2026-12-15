"""v3 items 5+6: wizard, live propagation, contributions (clientId), underpass status changes."""
import os, re, json, httpx
from playwright.sync_api import sync_playwright
APP=os.environ["APP"]; API=os.environ["API"]; SS="screenshots/"
ARGS=["--use-fake-ui-for-media-stream","--use-fake-device-for-media-stream"]
INIT="sessionStorage.setItem('rainroute.introSeen','1');"
LAT,LNG=13.069641,77.5857251
def note(*a): print(*a,flush=True)
httpx.post(API+"/api/v1/demo/reset",timeout=90)
def mk(b,cam=False):
    c=b.new_context(viewport={"width":1280,"height":900},permissions=["geolocation","camera"] if cam else ["geolocation"],geolocation={"latitude":LAT,"longitude":LNG}); p=c.new_page(); p.add_init_script(INIT); p.errs=[]
    p.on("console",lambda m: p.errs.append(m.text[:120]) if m.type=="error" else None); p.on("pageerror",lambda e: p.errs.append("PE "+str(e)[:150])); return c,p
def up_status(p):
    p.get_by_text("Sahakar Nagar railway underpass").first.click(); p.wait_for_timeout(700)
    t=p.locator("body").inner_text(); k=t.find("CURRENT ASSESSMENT"); return t[k:k+900].replace("\n"," | ")
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path="/usr/bin/google-chrome",args=ARGS)
    c1,p1=mk(b,True); c2,p2=mk(b); c3,p3=mk(b); c4,p4=mk(b)
    p2.goto(APP+"/reports"); p2.wait_for_timeout(1200); p2.locator("main button").filter(has_text="Community dashboard").first.click(); p2.wait_for_timeout(2000)
    n_before=int(re.search(r"TOTAL REPORTS\s*\n?\s*(\d+)",p2.locator("main").inner_text(),re.I).group(1)) if re.search(r"TOTAL REPORTS\s*\n?\s*(\d+)",p2.locator("main").inner_text(),re.I) else None; note("c2 total before:",n_before)
    p3.goto(APP+"/contributions"); p3.wait_for_timeout(1500)
    p4.goto(APP+"/underpasses"); p4.wait_for_timeout(2500); note("UNDERPASS BEFORE:",up_status(p4)[:300])
    # wizard
    p1.goto(APP+"/reports"); p1.wait_for_timeout(1500)
    note("steps:",re.findall(r"\b([1-6])\s*\n?\s*(Location|Photo|Category|Description|Review|Submit)",p1.locator("main").inner_text()))
    p1.get_by_role("button",name="Use my GPS").click(); p1.wait_for_timeout(1000); p1.get_by_role("button",name=re.compile("Confirm location")).click()
    p1.get_by_role("button",name="Open camera").click(); p1.wait_for_timeout(2000); p1.get_by_role("button",name="Capture photo").click(); p1.wait_for_timeout(500); p1.get_by_role("button",name="Next").click()
    cats=[x.inner_text().split("\n")[0] for x in p1.locator("main label").all()][:8]; note("categories:",len(cats),cats)
    p1.locator("label").filter(has_text="Underpass obstruction").click(); p1.locator("label").filter(has_text=re.compile("^high$",re.I)).click()
    p1.get_by_role("button",name="Next").click(); p1.get_by_placeholder(re.compile(".",re.I)).first.fill("QA underpass blocked"); p1.get_by_role("button",name="Next").click(); p1.wait_for_timeout(500)
    t=p1.locator("main").inner_text(); note("REVIEW has 'starts unverified':", "starts unverified" in t.lower()); 
    sub=p1.get_by_role("button",name="Submit report"); note("submit disabled before confirm:",sub.is_disabled())
    p1.screenshot(path=SS+"v3_54_review.png")
    p1.get_by_role("checkbox").check(); note("submit enabled after confirm:",sub.is_enabled())
    sub.click(); p1.wait_for_timeout(250); note("progress text during upload:",re.findall(r"(Uploading[^\n]*|Submitting[^\n]*|\d+%)",p1.locator("main").inner_text())[:3]); p1.screenshot(path=SS+"v3_55_uploading.png")
    p1.wait_for_selector("text=/Report (submitted|received|sent)/i",timeout=15000); p1.wait_for_timeout(500)
    t=p1.locator("main").inner_text(); note("SUCCESS:",t[200:1200].replace("\n"," | ")); note("id shown:",re.findall(r"rep_\d+",t),"| 'Demo analysis':",bool(re.search("demo (fallback )?analysis",t,re.I))); p1.screenshot(path=SS+"v3_56_success.png")
    rid=httpx.get(API+"/api/v1/reports?limit=300").json()["reports"][0]["id"]; note("newest report id (API):",rid)
    p2.wait_for_timeout(2500); t2=p2.locator("main").inner_text(); note("c2 live sees it:",rid in t2 or "Underpass obstruction" in t2, "| toast:",[x for x in p2.locator("body").inner_text().split("\n") if "New" in x and "report" in x.lower()][:2]); p2.screenshot(path=SS+"v3_57_c2_live.png")
    # contributions
    p1.goto(APP+"/contributions"); p1.wait_for_timeout(2500); t=p1.locator("main").inner_text(); note("c1 contributions:",t[:700].replace("\n"," | ")); p1.screenshot(path=SS+"v3_58_contrib_c1.png")
    p3.reload(); p3.wait_for_timeout(2500); note("c3 (other clientId) contributions:",p3.locator("main").inner_text()[:400].replace("\n"," | ")); 
    cid=[p1.evaluate("localStorage.getItem('rainroute.clientId')"),p3.evaluate("localStorage.getItem('rainroute.clientId')")]; note("clientIds differ:",cid[0]!=cid[1],len(cid[0] or ""))
    note("API by client_id:",httpx.get(API+"/api/v1/reports",params={"client_id":cid[0]}).json()["total"],httpx.get(API+"/api/v1/reports",params={"client_id":cid[1]}).json()["total"],"| public list leaks client_id:",any("client_id" in r for r in httpx.get(API+"/api/v1/reports?limit=5").json()["reports"]))
    # underpass status after report (live, no reload) 
    p4.wait_for_timeout(2500); note("UNDERPASS AFTER REPORT (c4 live):",up_status(p4)[:700]); p4.screenshot(path=SS+"v3_61_up_reported.png")
    # 2 verifies
    for i in range(2): httpx.post(f"{API}/api/v1/reports/{rid}/verify",timeout=60)
    p4.wait_for_timeout(4000); note("UNDERPASS AFTER 2 VERIFIES:",up_status(p4)[:700]); p4.screenshot(path=SS+"v3_62_up_blocked.png")
    note("errs",[p.errs for p in (p1,p2,p3,p4)])
httpx.post(API+"/api/v1/demo/reset",timeout=90)
