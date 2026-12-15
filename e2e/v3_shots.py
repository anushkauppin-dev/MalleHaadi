import re,sys
from playwright.sync_api import sync_playwright
APP="http://localhost:5173"; SS="screenshots/"
OVER="""()=>({sw:document.documentElement.scrollWidth,iw:innerWidth})"""
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path="/usr/bin/google-chrome")
    for w,h in [(1280,800),(768,1024),(390,844)]:
        c=b.new_context(viewport={"width":w,"height":h},permissions=["geolocation"],geolocation={"latitude":13.0725,"longitude":77.5845})
        p=c.new_page(); errs=[]
        p.on("console",lambda m: errs.append(m.text[:120]) if m.type in("error",) else None); p.on("pageerror",lambda e: errs.append("PE "+str(e)[:150]))
        p.add_init_script("sessionStorage.setItem('rainroute.introSeen','1')")
        for path in ["/","/explore","/navigate","/weather","/flood","/underpasses","/reports","/contributions","/simulator"]:
            p.goto(APP+path); p.wait_for_timeout(3500)
            name=(path.strip("/") or "landing")
            p.screenshot(path=f"{SS}v3_s_{name}_{w}.png")
            print(w,path,p.evaluate(OVER),"title:",p.locator("h1").first.inner_text()[:60] if p.locator("h1").count() else None)
        print(w,"errs",errs)
