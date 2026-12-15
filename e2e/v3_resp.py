import os, re, json
from playwright.sync_api import sync_playwright
APP=os.environ["APP"]; SS="screenshots/"
INIT="sessionStorage.setItem('rainroute.introSeen','1');"
OVER="()=>({sw:document.documentElement.scrollWidth,iw:innerWidth})"
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path="/usr/bin/google-chrome")
    for w,h in [(768,1024),(390,844)]:
        c=b.new_context(viewport={"width":w,"height":h},is_mobile=(w<500),has_touch=(w<500),permissions=["geolocation"],geolocation={"latitude":13.1337,"longitude":77.5683}); c.add_init_script(INIT); p=c.new_page()
        p.goto(APP+"/explore"); p.wait_for_timeout(1500); p.get_by_role("button",name="Yeshwanthpur").click(); p.wait_for_timeout(9000)
        p.screenshot(path=f"{SS}v3_95_explore_result_{w}.png"); print(w,"explore",p.evaluate(OVER))
        # expand sheet: scroll inside sheet
        p.evaluate("(()=>{const s=[...document.querySelectorAll('*')].filter(e=>e.scrollHeight>e.clientHeight+50&&getComputedStyle(e).overflowY.match(/auto|scroll/));s.forEach(e=>e.scrollTop=700)})()"); p.wait_for_timeout(500); p.screenshot(path=f"{SS}v3_96_explore_scrolled_{w}.png")
        p.get_by_role("button",name="Start navigation").first.click(); p.wait_for_timeout(2500)
        p.get_by_role("button",name=re.compile("Demo walk")).click(); p.wait_for_timeout(3000); p.screenshot(path=f"{SS}v3_97_nav_{w}.png"); print(w,"nav",p.evaluate(OVER))
