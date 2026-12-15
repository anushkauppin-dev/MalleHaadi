"""v3 item 3b: underpass trip + layer + drawer."""
import os, re, json, httpx
from playwright.sync_api import sync_playwright
APP=os.environ["APP"]; API=os.environ["API"]; SS="screenshots/"
def note(*a): print(*a,flush=True)
httpx.post(API+"/api/v1/demo/reset",timeout=90)
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path="/usr/bin/google-chrome")
    c=b.new_context(viewport={"width":1280,"height":900}); p=c.new_page(); errs=[]
    p.add_init_script("sessionStorage.setItem('rainroute.introSeen','1')")
    p.on("console",lambda m: errs.append(m.text[:120]) if m.type=="error" else None); p.on("pageerror",lambda e: errs.append("PE "+str(e)[:150]))
    p.goto(APP+"/explore?from=13.0725,77.5845&to=13.0540,77.5950&fromName=Trip%20start&toName=Trip%20end"); p.wait_for_timeout(12000)
    ls=json.loads(p.evaluate("localStorage.getItem('rainroute.lastJourney')"))
    for r in ls["routes"]: note(r["label"],r["status"],"underpasses:",[(u["name"],u["current_status"],round(u["distance_to_route_m"])) for u in r.get("underpasses",[])])
    t=p.locator("body").inner_text(); note("UI underpass mentions:",re.findall(r"[^\n]*Sahakar Nagar[^\n]*",t)[:6])
    p.screenshot(path=SS+"v3_24_trip.png")
    # click route cards and read "Underpasses on this route"
    for lab in ["Route A","Route B","Route C"]:
        card=p.locator("[aria-label^='"+lab+",']").first
        if card.count()==0: note(lab,"no card"); continue
        card.click(); p.wait_for_timeout(1200); t=p.locator("body").inner_text(); k=t.find("Underpasses on this route"); note(lab,"selected ->",t[k:k+420].replace("\n"," | "))
    p.screenshot(path=SS+"v3_25_trip_sel.png")
    # layers
    p.get_by_label("Map layers").first.click(); p.wait_for_timeout(500); p.screenshot(path=SS+"v3_26_layers.png"); note("layers:",p.locator("[role=dialog][aria-label='Map layers']").inner_text().replace("\n"," | "))
    n0=p.locator(".leaflet-marker-icon").count()
    p.get_by_label("Underpasses",exact=False).filter(has=p.locator("xpath=self::input")).first.uncheck() if False else None
    box=p.locator("[role=dialog][aria-label='Map layers'] label").filter(has_text="Underpasses").locator("input"); st=box.is_checked(); note("underpass layer on by default:",st)
    box.click(); p.wait_for_timeout(600); n1=p.locator(".leaflet-marker-icon").count(); box.click(); p.wait_for_timeout(600); n2=p.locator(".leaflet-marker-icon").count(); note("markers before/off/on:",n0,n1,n2)
    p.keyboard.press("Escape"); p.wait_for_timeout(300); still=p.locator("[role=dialog][aria-label='Map layers']").count(); note("Esc closes layers panel:",still==0)
    if still: p.mouse.click(700,500); p.wait_for_timeout(300)
    # marker click -> drawer: find a marker with U / tunnel icon
    done=False
    for i in range(p.locator(".leaflet-marker-icon").count()):
        m=p.locator(".leaflet-marker-icon").nth(i)
        try: m.click(timeout=700,force=True)
        except Exception: continue
        p.wait_for_timeout(600)
        if p.locator("[role=dialog]").count() and "nderpass" in p.locator("[role=dialog]").last.inner_text():
            d=p.locator("[role=dialog]").last.inner_text(); note("UNDERPASS DRAWER:",d.replace("\n"," | ")[:1800]); p.screenshot(path=SS+"v3_27_underpass_drawer.png"); done=True; break
    note("drawer found:",done)
    note("errors",errs)
