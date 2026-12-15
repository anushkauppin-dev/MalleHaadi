"""v3 item 1 + 2: intro, landing CTAs, shell nav, mobile More sheet."""
import re
from playwright.sync_api import sync_playwright
import os; APP=os.environ.get("APP","http://localhost:5173"); SS="screenshots/"
dlg=lambda p: p.locator("[role=dialog]").count()
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path="/usr/bin/google-chrome")
    # skip
    c=b.new_context(viewport={"width":1280,"height":800}); p=c.new_page(); p.goto(APP); p.wait_for_timeout(600)
    print("first visit dialog:",dlg(p)); p.get_by_role("button",name=re.compile("^Skip")).click(); p.wait_for_timeout(1200)
    print("after Skip dialog:",dlg(p),"seen:",p.evaluate("sessionStorage.getItem('rainroute.introSeen')"))
    p.goto(APP+"/explore"); p.wait_for_timeout(500); p.goto(APP+"/"); p.wait_for_timeout(800); print("second visit (same tab) dialog:",dlg(p))
    p2=c.new_page(); p2.goto(APP); p2.wait_for_timeout(800); print("new tab same context dialog:",dlg(p2),"(sessionStorage is per tab)")
    # reload in same tab
    p.reload(); p.wait_for_timeout(800); print("reload same tab dialog:",dlg(p))
    # Esc
    c=b.new_context(viewport={"width":1280,"height":800}); p=c.new_page(); p.goto(APP); p.wait_for_timeout(600); p.keyboard.press("Escape"); p.wait_for_timeout(1200); print("Esc dialog:",dlg(p))
    # natural end
    c=b.new_context(viewport={"width":1280,"height":800}); p=c.new_page(); p.goto(APP); 
    for i in range(20):
        p.wait_for_timeout(500)
        if not dlg(p): print("auto-ends after ~%.1fs"%((i+1)*.5)); break
    else: print("intro still open after 10 s")
    # reduced motion
    c=b.new_context(viewport={"width":1280,"height":800},reduced_motion="reduce"); p=c.new_page(); p.goto(APP); p.wait_for_timeout(500); print("reduced-motion dialog at 0.5s:",dlg(p), "landing visible:",p.locator("h1").first.inner_text()[:30]); p.screenshot(path=SS+"v3_11_reduced.png")
    # landing CTAs
    c=b.new_context(viewport={"width":1280,"height":800}); p=c.new_page(); p.keyboard.press("Escape"); p.goto(APP); p.wait_for_timeout(500); p.keyboard.press("Escape"); p.wait_for_timeout(1000)
    for cta,exp in [("Start navigating","/explore"),("Explore Bengaluru intelligence",None)]:
        p.goto(APP); p.wait_for_timeout(800); 
        p.get_by_role("link",name=re.compile(cta)).first.click() if p.get_by_role("link",name=re.compile(cta)).count() else p.get_by_role("button",name=re.compile(cta)).first.click()
        p.wait_for_timeout(1500); print("CTA",cta,"->",p.url.replace(APP,""))
    p.goto(APP); p.wait_for_timeout(800)
    print("landing links:",[(a.inner_text().strip()[:25],a.get_attribute("href")) for a in p.locator("a").all()])
    # nav desktop
    p.goto(APP+"/explore"); p.wait_for_timeout(1500)
    names=["Explore","Live Navigation","Weather","Flood Intelligence","Underpasses","Community Reports","My Contributions","What-if Simulator"]
    for n in names:
        p.goto(APP+"/explore"); p.wait_for_timeout(500)
        l=p.locator("aside a, nav a").filter(has_text=re.compile("^\\s*"+re.escape(n)+"\\s*$")).first
        if not l.count(): print("MISSING nav",n); continue
        p.goto(APP+"/explore"); p.wait_for_timeout(700)
        l.click(); p.wait_for_timeout(800); print("nav",n,"->",p.url.replace(APP,""))
    p.goto(APP+"/explore"); p.wait_for_timeout(1000)
    # keyboard focus visible
    p.keyboard.press("Tab"); p.keyboard.press("Tab"); p.wait_for_timeout(200)
    print("focused:",p.evaluate("(()=>{const e=document.activeElement;const s=getComputedStyle(e);return [e.tagName,(e.innerText||e.getAttribute('aria-label')||'').slice(0,25),s.outlineStyle,s.outlineWidth,s.boxShadow.slice(0,50)]})()"))
    p.screenshot(path=SS+"v3_12_focus.png")
    # mobile
    c=b.new_context(viewport={"width":390,"height":844},is_mobile=True,has_touch=True); p=c.new_page(); p.add_init_script("sessionStorage.setItem('rainroute.introSeen','1')")
    p.goto(APP+"/explore"); p.wait_for_timeout(2000)
    bar=[a.inner_text().strip() for a in p.locator("nav a, nav button").all() if a.is_visible()]; print("mobile bar:",bar)
    p.get_by_role("button",name=re.compile("More")).click(); p.wait_for_timeout(800); p.screenshot(path=SS+"v3_13_more_sheet.png")
    print("more sheet:",[a.inner_text().strip() for a in p.locator("[role=dialog] a, [role=dialog] button").all()] if dlg(p) else p.locator("body").inner_text()[-300:])
