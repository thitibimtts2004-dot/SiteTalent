"""Run the actual SiteTalent operations page against loopback-only synthetic LMS.

The SiteTalent endpoint is exercised as shipped (live fallback + denial).
The future generation/delta envelope is simulated in Chromium only after
the real local SiteTalent endpoint has independently authorized each read.
"""
from contextlib import ExitStack
from hashlib import sha256
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlsplit
import json
import os
import re
import socket
import subprocess
import threading
import time

from playwright.sync_api import Error as BrowserError, expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
uid = "synthetic-am"
token = "synthetic_integration_token_not_a_credential"
account = "lms_" + uid
auth_project = "labor-management-system-33b06"
site, other = "site-a", "site-b"
names = {"P001": "Synthetic crew A", "P002": "Synthetic crew B"}
state = {"deny": False}
cache_key = "sitetalent:roster-device:v1:snapshot:" + account + ":" + site
scope = {"account": account, "projectId": site}
cursor = {"generation": "g1", "revision": 1}
worker = {"id": "qa-P001", "projectId": site, "code": "SYN-P001", "name": names["P001"], "position": "Synthetic", "active": True}
test_photo = "never-store-this-photo-state"
photo_only = os.environ.get("QA_COMPANY_PHOTO_ONLY")
assert photo_only in (None, "off", "on")
card_menu = os.environ.get("QA_COMPANY_CARD_MENU") == "1"
next_mode = os.environ.get("QA_SITE_NEXT_MODE", "dev")
assert next_mode in ("dev", "start")

def digest(rows):
    canonical = [[w["id"],w["code"],w["name"],w["position"],w["active"]] for w in sorted(rows,key=lambda w:w["id"])]
    return sha256(json.dumps(canonical,ensure_ascii=False,separators=(",",":")).encode()).hexdigest()

def reply(req, payload, status=200):
    raw = json.dumps(payload).encode()
    req.send_response(status)
    req.send_header("Content-Type", "application/json")
    req.send_header("Content-Length", str(len(raw)))
    req.end_headers()
    req.wfile.write(raw)

class SyntheticLms(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/api/auth/sitetalent/scope" and self.headers.get("Authorization")==f"Bearer {token}":
            reply(self,{"data":{"uid":uid,"roleId":"AM","name":"Synthetic admin","username":"synthetic","aud":auth_project,
                "iss":"https://securetoken.google.com/"+auth_project,"exp":int(time.time())+3600,"projectLocationIds":["P001","P002"]}})
        else:
            reply(self,{},404)
    def do_POST(self):
        body=json.loads(self.rfile.read(int(self.headers.get("Content-Length","0"))))
        path=urlsplit(self.path).path
        if path=="/api/auth/login":
            assert body=={"username":"synthetic","password":"local-fixture"}
            return reply(self,{"data":{"token":token,"user":{"id":uid}}})
        if path.endswith(":signInWithCustomToken"):
            assert body.get("token")==token
            return reply(self,{"idToken":token})
        if self.headers.get("Authorization")!=f"Bearer {token}":
            return reply(self,{},403)
        if path=="/api/auth/sitetalent/projects/query":
            projects=[{"id":id,"projectCode":id,"referenceCode":"","projectName":"Site "+id,"department":"QA",
                "status":"กำลังดำเนินการอยู่","revision":"1:1"} for id in names]
            return reply(self,{"data":{"projects":projects}})
        if path=="/api/auth/sitetalent/company-roster/query":
            id=body.get("projectId")
            if id not in names or (id=="P001" and state["deny"]):
                return reply(self,{},403)
            workers=[{"id":"qa-"+id,"projectId":id,"code":"SYN-"+id,
                "name":names[id],"position":"Synthetic","active":True}]
            if card_menu and id=="P001":
                workers.append({"id":"qa-P001-neighbor","projectId":id,"code":"SYN-P001-NEXT",
                    "name":"Synthetic second employee","position":"Synthetic","active":True})
            return reply(self,{"data":{"workers":workers}})
        return reply(self,{},404)
    def log_message(self,*args):
        pass

with ExitStack() as cleanup:
    lms=ThreadingHTTPServer(("127.0.0.1",0),SyntheticLms)
    threading.Thread(target=lms.serve_forever,daemon=True).start()
    cleanup.callback(lms.server_close)
    cleanup.callback(lms.shutdown)
    with socket.socket() as s:
        s.bind(("127.0.0.1",0))
        port=s.getsockname()[1]
    base=f"http://127.0.0.1:{port}"
    lms_base=f"http://127.0.0.1:{lms.server_port}"
    env={k:v for k,v in os.environ.items() if not (k.startswith(("SITETALENT_","NEXT_PUBLIC_","FIREBASE","GOOGLE_")) or k=="K_SERVICE")}
    env.update(SITETALENT_OPS_TEST_MODE="memory",SITETALENT_IDENTITY_MODE="lms",SITETALENT_LMS_MASTER_CATALOG_ENABLED="true",
        SITETALENT_LMS_EXACT_COMPANY_ROSTER_ENABLED="true",SITETALENT_DURABLE_COMPANY_ROSTER_PILOT="false" if photo_only=="off" else "true",SITETALENT_DURABLE_COMPANY_ROSTER_PROJECTS=site+","+other,
        SITETALENT_LMS_ORIGIN=lms_base,SITETALENT_LMS_AUTH_EMULATOR_ORIGIN=lms_base,SITETALENT_LMS_FIREBASE_WEB_KEY="synthetic_key",
        SITETALENT_LMS_PROJECT_MAP=json.dumps([{"lmsId":"P001","siteTalentId":site},{"lmsId":"P002","siteTalentId":other}]),
        SITETALENT_AUTH_ORIGIN=base,NEXT_TELEMETRY_DISABLED="1")
    if card_menu: env["SITETALENT_COMPANY_TRANSFERS_ENABLED"]="true"
    log=cleanup.enter_context(open(ROOT/"roster-pilot-browser.log","w"))
    proc=subprocess.Popen(["node","node_modules/next/dist/bin/next",next_mode,"--hostname","127.0.0.1","--port",str(port)],cwd=ROOT,env=env,stdout=log,stderr=subprocess.STDOUT)
    def stop():
        proc.terminate()
        try: proc.wait(10)
        except subprocess.TimeoutExpired:
            proc.kill();proc.wait(2)
    cleanup.callback(stop)
    for _ in range(90):
        try:
            with socket.create_connection(("127.0.0.1",port),timeout=1): break
        except OSError: time.sleep(1)
    else: raise RuntimeError("Local Next server did not appear")
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.environ.get("CHROME_EXEC","/usr/bin/chromium"),headless=True,args=["--no-sandbox"])
        context=browser.new_context()
        url=base+"/api/company-roster/sync"
        assert context.request.post(url,data={"projectId":site,"cursor":None},timeout=120000).status==(404 if photo_only=="off" else 401)
        auth=context.request.post(base+"/api/identity/login",data=urlencode({"username":"synthetic","password":"local-fixture"}),
            headers={"Origin":base,"Content-Type":"application/x-www-form-urlencoded"},max_redirects=0,timeout=120000)
        assert auth.status==303 and auth.headers["location"]==base+"/operations", auth.headers
        page=context.new_page()
        page.set_default_timeout(15000)
        page.goto(base+"/operations",timeout=120000)
        expect(page.get_by_text(names["P001"],exact=True)).to_be_visible(timeout=120000)
        if card_menu:
            menu_trigger=page.get_by_role("button",name="จัดการแรงงาน SYN-P001 · "+names["P001"])
            for width in (390,1280):
                page.set_viewport_size({"width":width,"height":820})
                menu_trigger.press("ArrowDown")
                menu=page.get_by_role("menu")
                expect(menu.get_by_role("menuitem",name="จัดการรูปแรงงาน")).to_be_focused()
                roster=menu.get_by_role("menuitem",name="เปิดทะเบียนแรงงานใน LMS")
                expect(roster).to_have_attribute("target","_blank")
                expect(roster).to_have_attribute("rel","noopener noreferrer")
                assert urlsplit(roster.get_attribute("href")).path.rstrip("/")=="/dc-management"
                transfer=menu.get_by_role("menuitem",name="เปิดหน้าโอนย้ายใน SiteTalent")
                expect(transfer).to_have_attribute("href","/company-transfers?project=P001")
                expect(menu.get_by_role("menuitem",name="เก็บถาวร")).to_have_count(0)
                menu.press("Escape")
                expect(menu_trigger).to_be_focused()
            photo_reads=[]
            def card_details(route):
                photo_reads.append(parse_qs(urlsplit(route.request.url).query).get("workerId"))
                route.fulfill(json={"gallery":{"ids":[],"coverId":"","version":""},"pending":None})
            context.route("**/api/assessment/company-details?*",card_details)
            page.set_viewport_size({"width":390,"height":820})
            neighbor=page.get_by_role("button",name="จัดการแรงงาน SYN-P001-NEXT · Synthetic second employee",exact=True)
            expect(menu_trigger).to_be_visible()
            neighbor.click()
            page.get_by_role("menuitem",name="จัดการรูปแรงงาน").click()
            dialog=page.get_by_role("dialog",name="จัดการรูปแรงงาน")
            expect(dialog).to_be_visible()
            expect(dialog.get_by_text("แนบรูปจากหน้าผู้ดูแล")).to_be_visible()
            assert photo_reads==[["qa-P001-neighbor"]], photo_reads
            dialog.get_by_role("button",name="ปิด",exact=True).click()
            expect(neighbor).to_be_focused()
            requests=[]
            def transfer_fixture(route):
                body=route.request.post_data_json
                requests.append(body)
                result={"managed":[{"id":p,"name":p} for p in names],
                    "destinations":[{"id":p,"name":p} for p in names],
                    "pilotProjects":["P001"]} if body["action"]=="scope" else (
                    {"workers":[]} if body["action"]=="roster" else {"incoming":[],"outgoing":[]})
                route.fulfill(json=result)
            context.route("**/api/company-transfers",transfer_fixture)
            menu_trigger.click()
            page.get_by_role("menuitem",name="เปิดหน้าโอนย้ายใน SiteTalent").click()
            expect(page).to_have_url(base+"/company-transfers?project=P001",timeout=120000)
            page.wait_for_function("Array.from(document.querySelectorAll('select')).some(el=>el.value==='P001')")
            expect(page.get_by_role("region",name="ใบโอนรอดำเนินการ")).to_be_visible()
            assert {"action":"queue","projectId":"P001"} in requests
            assert all(x["action"] in ("scope","roster","queue") for x in requests)
            print("PASS: company card menu on mobile and desktop, keyboard and focus, second card photo dialog and focus return, LMS link, and project-only transfer launcher.")
            browser.close()
            raise SystemExit(0)
        if photo_only:
            asked=[]
            def details(route):
                query=urlsplit(route.request.url).query
                assert "workerId=qa-P001" in query and "projectId=site-a" in query, query
                asked.append(query)
                if len(asked)>12: # Keep a failing regression bounded.
                    route.abort()
                else:
                    route.fulfill(json={"gallery":{"ids":[],"coverId":"","version":"new-photo-version"},"pending":None})
            context.route("**/api/assessment/company-details?*", details)
            context.route("**/api/assessment/company-cover?*", lambda route:route.fulfill(status=404))
            expect(page.get_by_label("เครื่องส่วนตัว",exact=False)).to_have_count(0 if photo_only=="off" else 1)
            opening=page.get_by_role("button",name="เปิดจัดการรูปแรงงาน "+names["P001"])
            for _ in range(2):
                before=len(asked)
                opening.click()
                dialog=page.get_by_role("dialog",name="จัดการรูปแรงงาน")
                expect(dialog.get_by_text("แนบรูปจากหน้าผู้ดูแล")).to_be_visible()
                initial = len(asked) - before
                # Strict Mode may run an extra mount/cleanup in the dev server.
                assert 1 <= initial <= (2 if next_mode=="dev" else 1), (photo_only, next_mode, initial)
                # Once the gallery loaded, a parent re-render must not keep fetching.
                page.wait_for_timeout(900)
                assert len(asked)-before==initial, f"pilot {photo_only}: requests continued after mount ({initial} to {len(asked)-before})"
                dialog.get_by_role("button",name="ปิด",exact=True).click()
                expect(dialog).to_have_count(0)
            print(f"PASS: pilot {photo_only}, company-details requests settled after initial mount, including changed and unchanged photo metadata.")
            browser.close()
            raise SystemExit(0)
        fallback=context.request.post(url,data={"projectId":site,"cursor":cursor})
        assert fallback.status==200 and fallback.json()["kind"]=="live"
        assert fallback.headers["cache-control"]=="private, no-store"
        assert fallback.json()["scope"]==scope
        assert page.evaluate("(key)=>localStorage.getItem(key)",cache_key) is None
        assert context.request.post(url,data={"projectId":"*","cursor":None}).status==400
        mode={"kind":"snapshot","held":None,"last_cursor":None,"hold":False}
        def fixture_route(route):
            body=route.request.post_data_json
            mode["last_cursor"]=body["cursor"]
            if mode["hold"] and body["projectId"]==site:
                mode["held"]=route
                return
            serve(route,body)
        def release():
            for _ in range(150):
                if mode["held"] is not None:break
                page.wait_for_timeout(30)
            held=mode["held"];mode.update(held=None,hold=False)
            assert held is not None, "expected delayed authorization request"
            return held
        def serve(route,body):
            actual=context.request.post(url,data=body)
            if actual.status!=200 or body["projectId"]!=site:
                route.fulfill(response=actual)
                return
            assert actual.json()["scope"]==scope and actual.headers["cache-control"]=="private, no-store"
            extra={"workers":[worker]} if mode["kind"]=="snapshot" else {}
            route.fulfill(status=200,headers={"Cache-Control":"private, no-store"},json={
                "kind":mode["kind"],"scope":scope,"cursor":cursor,"digest":digest([worker]),
                "portraits":[{"id":worker["id"],"portraitVersion":test_photo}],**extra})
        context.route(url,fixture_route)
        page.get_by_label("เครื่องส่วนตัว",exact=False).check()
        page.wait_for_function("(key)=>!!localStorage.getItem(key)",arg=cache_key)
        stored=page.evaluate("(key)=>localStorage.getItem(key)",cache_key)
        assert test_photo not in stored
        mode.update(kind="unchanged",hold=True)
        page.reload(wait_until="domcontentloaded")
        page.get_by_text("กำลังอ่านทะเบียนจาก LMS…",exact=True).wait_for()
        expect(page.get_by_text(names["P001"],exact=True)).to_have_count(0)
        # Allow exactly this held network request to complete after checking
        # that no cached data was rendered while authorization was pending.
        held=release()
        assert mode["last_cursor"]==cursor
        serve(held,held.request.post_data_json)
        expect(page.get_by_text(names["P001"],exact=True)).to_be_visible()
        mode.update(hold=True)
        page.get_by_role("button",name="รีเฟรชข้อมูล",exact=False).click()
        page.get_by_text("กำลังอ่านทะเบียนจาก LMS…",exact=True).wait_for()
        expect(page.get_by_text(names["P001"],exact=True)).to_have_count(0)
        held=release()
        state["deny"]=True
        serve(held,held.request.post_data_json)
        expect(page.get_by_text("ไม่มีสิทธิ์ดูทะเบียนแรงงานบริษัทในโครงการนี้",exact=True)).to_be_visible()
        expect(page.get_by_text(names["P001"],exact=True)).to_have_count(0)
        assert page.evaluate("(key)=>localStorage.getItem(key)",cache_key) is None
        state["deny"]=False
        mode["kind"]="snapshot"
        page.get_by_role("button",name="รีเฟรชข้อมูล",exact=False).click()
        page.wait_for_function("(key)=>!!localStorage.getItem(key)",arg=cache_key)
        # Leaving the scope while a stale authorization request is pending
        # cannot restore its old rows into the next project.
        mode.update(hold=True)
        page.get_by_role("button",name="รีเฟรชข้อมูล",exact=False).click()
        page.get_by_text("กำลังอ่านทะเบียนจาก LMS…",exact=True).wait_for()
        delayed=release()
        page.get_by_label("โครงการก่อสร้าง").select_option(other)
        expect(page.get_by_text(names["P002"],exact=True)).to_be_visible()
        try:
            serve(delayed,delayed.request.post_data_json)
        except BrowserError:
            pass # Fetch was aborted on the project switch.
        expect(page.get_by_text(names["P001"],exact=True)).to_have_count(0)
        # Explicit cold reopen of an authorized-looking page after roster
        # scope was revoked: SSR can still show the picker, never worker data.
        mode.update(hold=True)
        state["deny"]=True
        assert page.evaluate("(key)=>!!localStorage.getItem(key)",cache_key)
        page.reload(wait_until="domcontentloaded")
        page.get_by_text("กำลังอ่านทะเบียนจาก LMS…",exact=True).wait_for()
        expect(page.get_by_text(names["P001"],exact=True)).to_have_count(0)
        held=release()
        assert held.request.post_data_json["projectId"]==site and mode["last_cursor"]==cursor
        serve(held,held.request.post_data_json)
        expect(page.get_by_text("ไม่มีสิทธิ์ดูทะเบียนแรงงานบริษัทในโครงการนี้",exact=True)).to_be_visible()
        assert page.evaluate("(key)=>localStorage.getItem(key)",cache_key) is None
        state["deny"]=False
        page.get_by_role("button",name="รีเฟรชข้อมูล",exact=False).click()
        page.wait_for_function("(key)=>!!localStorage.getItem(key)",arg=cache_key)
        another=context.new_page()
        another.goto(base+"/operations")
        expect(another.get_by_text(names["P001"],exact=True)).to_be_visible()
        page.get_by_role("button",name="ออกจากระบบ",exact=True).click()
        expect(page).to_have_url(re.compile(r"/login(?:\?|$)"))
        expect(another.get_by_text(names["P001"],exact=True)).to_have_count(0)
        assert another.evaluate("(key)=>localStorage.getItem(key)",cache_key) is None
        assert context.request.post(url,data={"projectId":site,"cursor":cursor}).status==401
        browser.close()

print("PASS: real /operations and live-only scoped API, simulated authorized snapshot and unchanged, no stale paint on reopen/in-flight/revocation, cross-tab logout purge.")
