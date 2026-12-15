from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path="/usr/bin/google-chrome")
    p=b.new_page(viewport={"width":1280,"height":900}); ev=[]
    p.on("console",lambda m: ev.append((m.type,m.text[:130])) if m.type in("error","warning") else None)
    p.on("pageerror",lambda e: ev.append(("pageerror",str(e)[:130])))
    p.on("response",lambda r: ev.append(("http%d"%r.status,r.url)) if r.status>=400 else None)
    p.on("requestfailed",lambda r: ev.append(("reqfailed",r.url[:100])))
    for path in ["/","/weather","/flood","/reports"]:
        ev.clear(); p.goto("http://localhost:5173"+path); p.wait_for_timeout(5000)
        print(path,ev)
    p.goto("http://localhost:5173/"); p.wait_for_timeout(1500); p.get_by_role("button",name="Hebbal").click(); p.wait_for_timeout(8000)
    t=p.locator("body").inner_text(); import re
    print("Hebbal card text synthetic mentions:",re.findall(r"[^\n]*(?:synthetic|demo-fallback|Demo route|detour)[^\n]*",t,re.I)); print(ev)
