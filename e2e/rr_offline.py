"""Item 8: API unreachable -> error states not blank."""
import re
from playwright.sync_api import sync_playwright
APP="http://localhost:5173"; SS="screenshots/"
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path="/usr/bin/google-chrome")
    c=b.new_context(viewport={"width":1280,"height":900},permissions=["geolocation"],geolocation={"latitude":13.12273,"longitude":77.56408})
    c.route(re.compile(r".*:8010/api/.*"),lambda r: r.abort("connectionrefused"))
    c.route_web_socket(re.compile(r".*:8010/ws/.*"),lambda ws: ws.close())
    p=c.new_page(); errs=[]
    p.on("console",lambda m: errs.append(m.text[:140]) if m.type=="error" else None)
    p.on("pageerror",lambda e: errs.append("PAGEERROR "+str(e)[:200]))
    for name,path in [("explore","/"),("weather","/weather"),("flood","/flood"),("reports","/reports")]:
        p.goto(APP+path); p.wait_for_timeout(4000)
        txt=p.locator("body").inner_text(); main=p.locator("main").inner_text() if p.locator("main").count() else txt
        p.screenshot(path=f"{SS}v2_70_offline_{name}.png")
        print("==",name,"| root children:",p.evaluate("document.getElementById('root').children.length"),"| text len",len(txt))
        print("  ",txt[:700].replace("\n"," | "))
    # explore: pick destination while offline
    p.goto(APP); p.wait_for_timeout(2000); p.get_by_label("Pick destination on map").click(); p.mouse.click(900,500); p.wait_for_timeout(4000)
    p.screenshot(path=SS+"v2_71_offline_explore_dest.png"); print("== explore+dest:",p.locator("body").inner_text()[:900].replace("\n"," | "))
    # reports: dashboard & search & submit offline
    p.goto(APP+"/reports"); p.wait_for_timeout(1500); p.get_by_role("tab",name="Community dashboard").click(); p.wait_for_timeout(3000)
    p.screenshot(path=SS+"v2_72_offline_dashboard.png"); print("== dashboard:",p.locator("main").inner_text()[100:600].replace("\n"," | "))
    p.get_by_role("tab",name="Report ground conditions").click(); p.wait_for_timeout(500)
    p.get_by_role("button",name="Use my GPS").click(); p.wait_for_timeout(1000); p.get_by_role("button",name="Next").click()
    p.get_by_label("Waterlogging").check(force=True); p.get_by_role("button",name="Next").click(); p.get_by_role("button",name="Skip photo").click()
    p.get_by_role("button",name="Submit report").click(); p.wait_for_timeout(3000)
    p.screenshot(path=SS+"v2_73_offline_submit.png"); print("== submit offline:",p.locator("[role=alert]").all_inner_texts())
    print("console errors:",len(errs),errs[:6])
