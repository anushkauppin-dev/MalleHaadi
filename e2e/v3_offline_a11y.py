"""v3 items 9+10: API-down on all pages; a11y basics."""
import os, re
from playwright.sync_api import sync_playwright
APP=os.environ["APP"]; API_PORT=os.environ["API"].split(":")[-1]; SS="screenshots/"
INIT="sessionStorage.setItem('rainroute.introSeen','1');"
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path="/usr/bin/google-chrome")
    c=b.new_context(viewport={"width":1280,"height":900},permissions=["geolocation"],geolocation={"latitude":13.1,"longitude":77.57}); c.add_init_script(INIT)
    c.route(re.compile(r".*:%s/api/.*"%API_PORT),lambda r: r.abort("connectionrefused")); c.route_web_socket(re.compile(r".*:%s/ws/.*"%API_PORT),lambda ws: ws.close())
    p=c.new_page(); pe=[]; p.on("pageerror",lambda e: pe.append(str(e)[:150]))
    for path in ["/","/explore","/navigate?journey=jny_x&route=route_x","/weather","/flood","/underpasses","/reports","/contributions","/simulator"]:
        pe.clear(); p.goto(APP+path); p.wait_for_timeout(3500); t=p.locator("body").inner_text()
        err=re.findall(r"(Could not[^\n]*|Cannot reach[^\n]*|unavailable[^\n]*|offline[^\n]*|Try again[^\n]*|not found[^\n]*|No route selected[^\n]*|Reconnecting[^\n]*)",t,re.I)
        n=path.split("?")[0] or "/"; p.screenshot(path=f"{SS}v3_80_offline_{(n.strip('/') or 'landing')}.png")
        print(f"{path:45s} chars={len(t):5d} pageerrors={pe} error-cues={list(dict.fromkeys(err))[:4]}")
    # reports submit offline & simulator run offline
    # ---- a11y
    c2=b.new_context(viewport={"width":1280,"height":900}); c2.add_init_script(INIT); q=c2.new_page()
    for path in ["/explore","/reports","/underpasses","/simulator","/weather","/flood","/contributions"]:
        q.goto(APP+path); q.wait_for_timeout(2500)
        bad=q.evaluate("""()=>[...document.querySelectorAll('button,a,[role=button]')].filter(e=>{const r=e.getBoundingClientRect();if(!r.width||getComputedStyle(e).visibility==='hidden')return false;return !(e.innerText||'').trim()&&!e.getAttribute('aria-label')&&!e.getAttribute('title')&&!e.getAttribute('aria-labelledby')&&!e.querySelector('img[alt]')}).map(e=>e.outerHTML.slice(0,90))""")
        unl=q.evaluate("""()=>[...document.querySelectorAll('input:not([type=hidden]),select,textarea')].filter(e=>{const r=e.getBoundingClientRect();return (r.width||e.className.includes('sr-only'))&&!e.getAttribute('aria-label')&&!e.id?true&&!e.closest('label')&&!e.getAttribute('aria-labelledby')&&!e.getAttribute('placeholder'):false}).map(e=>e.outerHTML.slice(0,80))""")
        print("A11Y",path,"unlabelled buttons:",bad[:4],"unlabelled inputs:",unl[:3])
    # keyboard focus visibility on primary buttons
    q.goto(APP+"/explore"); q.wait_for_timeout(2000)
    seen=[]
    for i in range(14):
        q.keyboard.press("Tab"); r=q.evaluate("""()=>{const e=document.activeElement;const s=getComputedStyle(e);const r=e.getBoundingClientRect();return [e.tagName,(e.innerText||e.getAttribute('aria-label')||'').trim().slice(0,22),s.outlineStyle+' '+s.outlineWidth,s.boxShadow!=='none',Math.round(r.width)>0]}""")
        seen.append(r)
    print("TAB ORDER (tag,label,outline,boxshadow):"); [print("  ",x) for x in seen]
    q.screenshot(path=SS+"v3_90_focus_explore.png")
    q.get_by_role("button",name="Yeshwanthpur").focus(); q.screenshot(path=SS+"v3_91_focus_chip.png",clip={"x":260,"y":170,"width":420,"height":160})
    # focus on primary button: Start navigation
    q.get_by_role("button",name="Yeshwanthpur").click(); q.wait_for_timeout(9000); sn=q.get_by_role("button",name="Start navigation"); sn.focus(); print("Start nav focus style:",q.evaluate("(()=>{const s=getComputedStyle(document.activeElement);return [s.outlineStyle,s.outlineWidth,s.outlineColor,s.boxShadow.slice(0,40)]})()"))
    q.screenshot(path=SS+"v3_92_focus_startnav.png")
