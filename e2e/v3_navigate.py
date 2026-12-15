"""v3 item 4: /navigate"""
import re, json, httpx, time
from playwright.sync_api import sync_playwright
import os; APP=os.environ.get("APP","http://localhost:5173"); API=os.environ.get("API","http://localhost:8010"); SS="screenshots/"
SPEECH="""window.__say=[];const _o=window.speechSynthesis;
try{Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{speak:(u)=>{window.__say.push(u.text)},cancel:()=>{},getVoices:()=>[],speaking:false,pending:false,paused:false,onvoiceschanged:null,addEventListener(){},removeEventListener(){}}})}catch(e){}
sessionStorage.setItem('rainroute.introSeen','1');"""
def note(*a): print(*a,flush=True)
httpx.post(API+"/api/v1/demo/reset",timeout=60)
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path="/usr/bin/google-chrome")
    c=b.new_context(viewport={"width":1280,"height":900},permissions=["geolocation"],geolocation={"latitude":13.1337,"longitude":77.5683,"accuracy":10}); p=c.new_page(); errs=[]
    p.add_init_script(SPEECH)
    p.on("console",lambda m: errs.append(m.text[:120]) if m.type=="error" else None); p.on("pageerror",lambda e: errs.append("PE "+str(e)[:150]))
    p.goto(APP+"/explore"); p.wait_for_timeout(1500); p.get_by_role("button",name="Yeshwanthpur").click(); p.wait_for_timeout(9000)
    p.get_by_role("button",name="Start navigation").click(); p.wait_for_timeout(2500)
    note("URL:",p.url.replace(APP,"")); p.screenshot(path=SS+"v3_30_nav_start.png")
    note("START PAGE:",p.locator("body").inner_text()[:900].replace("\n"," | "))
    st=p.get_by_role("button",name=re.compile("Demo walk")); 
    st.click(); p.wait_for_timeout(2500); p.screenshot(path=SS+"v3_31_nav_walk.png")
    t=p.locator("body").inner_text(); note("WALK:",t[:1500].replace("\n"," | "))
    note("simulated label:", "SIMULATED GPS" in t)
    note("voice toggle:",[x.get_attribute("aria-label") for x in p.locator("button[aria-pressed]").all()])
    p.wait_for_timeout(6000); t2=p.locator("body").inner_text(); note("after 6s progress changed:", t!=t2)
    note("speech (voice default off):",p.evaluate("window.__say"))
    ls=json.loads(p.evaluate("localStorage.getItem('rainroute.lastJourney')")); act=json.loads(p.evaluate("localStorage.getItem('rainroute.activeRoute')") or "{}"); note("activeRoute",act)
    rt=[r for r in ls["routes"] if r["id"]==act.get("route_id")][0] if act else ls["routes"][0]
    # A) voice on
    p.get_by_role("button",name="Voice guidance off. Turn on").click(); p.wait_for_timeout(500); note("after toggle on:",p.evaluate("window.__say"))
    p.get_by_role("button",name="100×").click(); p.wait_for_timeout(9000)
    say=p.evaluate("window.__say"); note("utterances w/ voice on:",say[:8]); note("has 'turn' utterance:",any(re.search("turn|left|right|continue",x,re.I) for x in say))
    p.screenshot(path=SS+"v3_32_nav_voice.png")
    # B) hazard mid-walk: slow down, report on the route 1.5 km ahead of current progress
    p.get_by_role("button",name="1×").click(); n0=len(p.evaluate("window.__say"))
    prog=p.locator("[role=progressbar]").get_attribute("aria-valuenow"); note("progress %:",prog)
    coords=rt["coordinates"]; idx=min(len(coords)-1,int(len(coords)*(float(prog or 0)/100+0.15))); la,ln=coords[idx]
    before=p.locator("body").inner_text()
    r=httpx.post(API+"/api/v1/reports",json={"category":"flooding","severity":"high","latitude":la,"longitude":ln,"description":"QA mid-walk hazard","location_source":"map"},timeout=60); note("POST report",r.status_code,r.json().get("id"))
    p.wait_for_timeout(5000); p.screenshot(path=SS+"v3_33_nav_hazard.png")
    t=p.locator("body").inner_text(); k=t.upper().find("HAZARD UPDATE"); note("HAZARD CARD:",t[max(0,k-50):k+700].replace("\n"," | ") if k>=0 else "NOT FOUND")
    say2=p.evaluate("window.__say"); note("hazard speech (voice on):",say2[n0:])
    # C) voice off then second hazard
    p.get_by_role("button",name=re.compile("Voice guidance on")).click(); p.wait_for_timeout(300); n1=len(p.evaluate("window.__say"))
    r=httpx.post(API+"/api/v1/reports",json={"category":"flooding","severity":"high","latitude":la,"longitude":ln,"description":"QA mid-walk hazard 2","location_source":"map"},timeout=60)
    p.wait_for_timeout(5000); say3=p.evaluate("window.__say"); note("speech after voice off (new utterances):",say3[n1:]); p.screenshot(path=SS+"v3_34_nav_hazard2.png"); t=p.locator("body").inner_text(); k=t.upper().find("HAZARD UPDATE"); note("HAZARD CARD 2 (voice off):",t[max(0,k-50):k+500].replace("\n"," | ") if k>=0 else "NOT FOUND")
    # steps list
    p.get_by_text(re.compile("Show all \\d+ steps")).click(); p.wait_for_timeout(700); p.screenshot(path=SS+"v3_35_steps.png"); t=p.locator("body").inner_text(); k=t.find("Hide"); note("STEPS:",t[k-50:k+500].replace("\n"," | "))
    note("errors",errs)
