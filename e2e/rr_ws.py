"""Item 10: WebSocket reconnect + refetch."""
import re, time
from playwright.sync_api import sync_playwright
APP="http://localhost:5173"; SS="screenshots/"
INIT="""window.__ws=[];const W=window.WebSocket;
window.WebSocket=function(u,p){const s=p?new W(u,p):new W(u);window.__ws.push(s);return s};
window.WebSocket.prototype=W.prototype;Object.assign(window.WebSocket,{CONNECTING:0,OPEN:1,CLOSING:2,CLOSED:3});"""
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path="/usr/bin/google-chrome")
    c=b.new_context(viewport={"width":1280,"height":900})
    c.add_init_script(INIT)
    p=c.new_page(); reqs=[]
    p.on("request",lambda r: reqs.append((round(time.time(),1),r.url.split("8010")[-1])) if "/api/" in r.url else None)
    errs=[]; p.on("pageerror",lambda e: errs.append(str(e)))
    p.goto(APP); p.wait_for_timeout(1500); p.get_by_role("button",name="Yeshwanthpur").click(); p.wait_for_timeout(7000)
    pill=lambda: p.locator("aside, nav").first.inner_text().split("\n")[-1:] 
    live=lambda: re.findall(r"\n(Live|Reconnecting[^\n]*|Offline|Connecting[^\n]*)\n",p.locator("body").inner_text())
    print("sockets:",p.evaluate("window.__ws.map(w=>[w.url.split('8010')[1],w.readyState])")); print("pill before:",live())
    n0=len(reqs); t0=time.time()
    p.evaluate("window.__ws.filter(w=>w.url.includes('/ws/')).forEach(w=>w.close())")
    seen=[]
    for i in range(40):
        s=live(); 
        if not seen or seen[-1][1]!=s: seen.append((round(time.time()-t0,1),s))
        if i>3 and s==["Live"]: break
        p.wait_for_timeout(250)
    print("pill transitions:",seen)
    p.screenshot(path=SS+"v2_80_ws_reconnected.png")
    print("sockets after:",p.evaluate("window.__ws.map(w=>[w.url.split('8010')[1],w.readyState])"))
    print("requests after close:",[r[1][:70] for r in reqs[n0:]])
    # capture the reconnecting state via screenshot: close and shot quickly
    p.evaluate("window.__ws.filter(w=>w.url.includes('/ws/')).forEach(w=>w.close())"); p.wait_for_timeout(150); p.screenshot(path=SS+"v2_81_ws_reconnecting.png"); print("quick pill:",live())
    # reports dashboard
    p.goto(APP+"/reports"); p.wait_for_timeout(1500); p.get_by_role("tab",name="Community dashboard").click(); p.wait_for_timeout(2500)
    n0=len(reqs); p.evaluate("window.__ws.filter(w=>w.url.includes('/ws/')).forEach(w=>w.close())"); p.wait_for_timeout(200)
    print("dash pill during:",re.findall(r"(Live updates on|Reconnecting|Offline)",p.locator("main").inner_text()))
    p.wait_for_timeout(8000)
    print("dash pill after:",re.findall(r"(Live updates on|Reconnecting|Offline)",p.locator("main").inner_text()),"refetch:",[r[1][:60] for r in reqs[n0:]])
    print(errs)
