"""Item 9: mobile 390x844."""
import re, httpx
from playwright.sync_api import sync_playwright
APP="http://localhost:5173"; SS="screenshots/"
httpx.post("http://localhost:8010/api/v1/demo/reset",timeout=60)
OVER="""()=>{const d=document.documentElement;const bad=[];document.querySelectorAll('body *').forEach(e=>{const r=e.getBoundingClientRect();if(r.width>0&&(r.right>innerWidth+1)&&getComputedStyle(e).position!=='fixed'){let a=e,clip=false;while(a=a.parentElement){const o=getComputedStyle(a);if(/(auto|scroll|hidden)/.test(o.overflowX)){clip=true;break}}if(!clip)bad.push(e.tagName+'.'+String(e.className).slice(0,50)+' r='+Math.round(r.right))}});return {sw:d.scrollWidth,iw:innerWidth,bodysw:document.body.scrollWidth,bad:bad.slice(0,5)}}"""
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path="/usr/bin/google-chrome",args=["--use-fake-ui-for-media-stream","--use-fake-device-for-media-stream"])
    c=b.new_context(viewport={"width":390,"height":844},device_scale_factor=2,is_mobile=True,has_touch=True,permissions=["geolocation","camera"],geolocation={"latitude":13.12273,"longitude":77.56408})
    p=c.new_page(); errs=[]
    p.on("console",lambda m: errs.append(m.text[:120]) if m.type=="error" else None); p.on("pageerror",lambda e: errs.append(str(e)))
    p.goto(APP); p.wait_for_timeout(2500)
    print("nav links:",[a.inner_text() for a in p.locator("nav a").all()], "visible:",[a.is_visible() for a in p.locator("nav a").all()])
    p.screenshot(path=SS+"v2_90_m_explore0.png")
    # bottom nav works
    for name,url in [("Weather","/weather"),("Flood","/flood"),("Reports","/reports"),("Explore","/")]:
        l=[a for a in p.locator("nav a").all() if a.is_visible() and a.inner_text().strip()==name][0]; l.click(); p.wait_for_timeout(2500)
        pos=l.bounding_box(); print("nav->",name,"url",p.url.replace(APP,""),"navY",round(pos["y"]),"overflow",p.evaluate(OVER))
        p.screenshot(path=f"{SS}v2_91_m_{name.lower()}.png")
    # explore journey on mobile
    p.get_by_role("button",name="Yeshwanthpur").click(); p.wait_for_timeout(8000); p.screenshot(path=SS+"v2_92_m_explore_routes.png")
    print("explore routes overflow",p.evaluate(OVER)); print(p.locator("body").inner_text()[:500].replace("\n"," | "))
    # segment tap
    try:
        p.get_by_label(re.compile("^Segment 2,")).first.click(); p.wait_for_timeout(800); p.screenshot(path=SS+"v2_93_m_drawer.png"); print("drawer visible:",p.locator("[role=dialog]").count(), p.evaluate(OVER))
    except Exception as e: print("segment tap failed",str(e)[:150])
    # weather/flood scrolled pages
    for path in ["/weather","/flood","/reports"]:
        p.goto(APP+path); p.wait_for_timeout(3000); print(path,"overflow",p.evaluate(OVER))
    # report flow on mobile
    p.goto(APP+"/reports"); p.wait_for_timeout(2000)
    p.get_by_role("button",name="Use my GPS").click(); p.wait_for_timeout(1000); p.screenshot(path=SS+"v2_94_m_rep1.png"); p.get_by_role("button",name="Next").click()
    p.locator("label").filter(has_text="Waterlogging").click(); p.locator("label").filter(has_text=re.compile("^medium$",re.I)).click(); p.screenshot(path=SS+"v2_95_m_rep2.png")
    p.get_by_role("button",name="Next").click(); p.wait_for_timeout(300); p.get_by_role("button",name="Open camera").click(); p.wait_for_timeout(2000); p.screenshot(path=SS+"v2_96_m_rep3.png")
    p.get_by_role("button",name="Capture photo").click(); p.wait_for_timeout(600); print("flow overflow",p.evaluate(OVER))
    # is Next reachable (above bottom nav)?
    nx=p.get_by_role("button",name="Next"); nx.scroll_into_view_if_needed(); bb=nx.bounding_box(); print("Next bbox",bb)
    nx.click(); p.wait_for_timeout(500); p.screenshot(path=SS+"v2_97_m_rep4.png")
    sub=p.get_by_role("button",name="Submit report"); sub.scroll_into_view_if_needed(); print("Submit bbox",sub.bounding_box(), "topmost element at its centre:",p.evaluate("([x,y])=>document.elementFromPoint(x,y).outerHTML.slice(0,80)",[sub.bounding_box()["x"]+20,sub.bounding_box()["y"]+10]))
    sub.click(); p.wait_for_selector("text=Report submitted",timeout=10000); p.wait_for_timeout(500); p.screenshot(path=SS+"v2_98_m_success.png",full_page=False)
    print("success overflow",p.evaluate(OVER), "demo label:", "Demo fallback analysis — not real AI" in p.locator("body").inner_text())
    p.get_by_role("button",name=re.compile("See it on the dashboard")).click(); p.wait_for_timeout(2500); p.screenshot(path=SS+"v2_99_m_dash.png"); print("dash overflow",p.evaluate(OVER))
    print("errors",errs)
httpx.post("http://localhost:8010/api/v1/demo/reset",timeout=60)
