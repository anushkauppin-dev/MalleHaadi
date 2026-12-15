"""v3 item 7: simulator."""
import os, re, json, httpx
from playwright.sync_api import sync_playwright
APP=os.environ["APP"]; API=os.environ["API"]; SS="screenshots/"
def note(*a): print(*a,flush=True)
httpx.post(API+"/api/v1/demo/reset",timeout=90)
INIT="sessionStorage.setItem('rainroute.introSeen','1');window.__msgs=[];const W=window.WebSocket;window.WebSocket=function(u,p){const s=p?new W(u,p):new W(u);if(u.includes('/ws/'))s.addEventListener('message',e=>window.__msgs.push(String(e.data).slice(0,60)));return s};window.WebSocket.prototype=W.prototype;"
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path="/usr/bin/google-chrome")
    c1=b.new_context(viewport={"width":1280,"height":900}); p=c1.new_page(); p.add_init_script(INIT); errs=[]
    p.on("console",lambda m: errs.append(m.text[:120]) if m.type=="error" else None); p.on("pageerror",lambda e: errs.append("PE "+str(e)[:150]))
    c2=b.new_context(viewport={"width":1280,"height":900}); q=c2.new_page(); q.add_init_script(INIT)
    q.goto(APP+"/explore"); q.wait_for_timeout(1500); q.get_by_role("button",name="Yeshwanthpur").click(); q.wait_for_timeout(9000); q.evaluate("window.__msgs.length=0")
    cnt0=httpx.get(API+"/api/v1/reports?limit=1").json()["total"]
    p.goto(APP+"/simulator"); p.wait_for_timeout(2000); p.get_by_role("button",name=re.compile("Load current assessment")).click(); p.wait_for_timeout(9000)
    t=p.locator("main").inner_text(); note("S3 header present:", "Add what-if scenarios" in t); k=t.find("Add what-if"); note(t[k:k+1500].replace("\n"," | ")); p.screenshot(path=SS+"v3_70_sim_scenarios.png")
    def run(label):
        p.get_by_text(label,exact=True).first.click(); p.wait_for_timeout(700)
        p.screenshot(path=SS+"v3_71_sim_added_%s.png"%label.split()[0])
        p.get_by_role("button",name=re.compile("Run simulation")).click(); p.wait_for_timeout(9000)
        t=p.locator("main").inner_text(); k=t.upper().find("BEFORE"); note("RESULT",label,":",t[k-100:k+1600].replace("\n"," | ")); p.screenshot(path=SS+"v3_72_sim_result_%s.png"%label.split()[0])
    run("Heavier rain")
    p.get_by_role("button",name=re.compile("^Reset")).click(); p.wait_for_timeout(600); note("after Reset:",re.findall("No scenarios yet[^\n]*",p.locator("main").inner_text()))
    run("Segment unavailable")
    # isolation
    cnt1=httpx.get(API+"/api/v1/reports?limit=1").json()["total"]; note("report count before/after:",cnt0,cnt1)
    p.goto(APP+"/reports"); p.wait_for_timeout(1500); p.locator("main button").filter(has_text="Community dashboard").first.click(); p.wait_for_timeout(2000); note("dashboard total:",re.findall(r"TOTAL REPORTS\s*\n?\s*(\d+)",p.locator("main").inner_text(),re.I), "simulat in dashboard:", "simulat" in p.locator("main").inner_text().lower())
    note("other context WS messages during sim:",q.evaluate("window.__msgs"))
    note("explore ctx still:",re.findall(r"(Take Route A|No route can be confidently recommended)",q.locator("body").inner_text()))
    note("errs",errs)
