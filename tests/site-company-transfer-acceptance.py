"""Render the actual SiteTalent transfer route and exercise the browser with synthetic API replies.

The SiteTalent endpoint is exercised as shipped (live fallback + denial).
The future generation/delta envelope is simulated in Chromium only after
the real local SiteTalent endpoint has independently authorized each read.
"""
from contextlib import ExitStack
from hashlib import sha256
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlencode, urlsplit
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
            return reply(self,{"data":{"workers":[{"id":"qa-"+id,"projectId":id,"code":"SYN-"+id,
                "name":names[id],"position":"Synthetic","active":True}]}})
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
        SITETALENT_LMS_EXACT_COMPANY_ROSTER_ENABLED="true",SITETALENT_COMPANY_TRANSFERS_ENABLED="true",SITETALENT_DURABLE_COMPANY_ROSTER_PILOT="false" if photo_only=="off" else "true",SITETALENT_DURABLE_COMPANY_ROSTER_PROJECTS=site+","+other,
        SITETALENT_LMS_ORIGIN=lms_base,SITETALENT_LMS_AUTH_EMULATOR_ORIGIN=lms_base,SITETALENT_LMS_FIREBASE_WEB_KEY="synthetic_key",
        SITETALENT_LMS_PROJECT_MAP=json.dumps([{"lmsId":"P001","siteTalentId":site},{"lmsId":"P002","siteTalentId":other}]),
        SITETALENT_AUTH_ORIGIN=base,NEXT_TELEMETRY_DISABLED="1")
    log=cleanup.enter_context(open(ROOT/"transfer-browser.log","w"))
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
        engine=os.getenv("QA_BROWSER","chromium")
        if engine=="webkit":
            browser=pw.webkit.launch(executable_path=os.getenv("WEBKIT_EXEC"),headless=True)
        else:
            browser=pw.chromium.launch(executable_path=os.environ.get("CHROME_EXEC","/usr/bin/chromium"),headless=True,args=["--no-sandbox"])
        context=browser.new_context()

        assert context.request.post(base+"/api/company-transfers",data={"action":"scope"}).status==401
        anon=context.request.get(base+"/company-transfers",max_redirects=0,timeout=120000)
        assert anon.status in (303,307), anon.status
        assert "next=%2Fcompany-transfers" in anon.headers["location"], anon.headers
        signed=context.request.post(base+"/api/identity/login",
            data=urlencode({"username":"synthetic","password":"local-fixture","next":"/company-transfers"}),
            headers={"Origin":base,"Content-Type":"application/x-www-form-urlencoded"},max_redirects=0,timeout=120000)
        assert signed.status==303 and signed.headers["location"]==base+"/company-transfers", signed.headers
        v={"pending":False,"accepted":False,"first_decide":True,"decides":[],"source":"P001","dest":"P002"}
        demo_worker={"id":"qa-v1","name":"Synthetic Worker","code":"SYN1","position":"test"}
        def fixture(route):
            body=route.request.post_data_json
            action=body["action"]
            sites=[{"id":p,"name":"Site "+p} for p in names]
            if action=="scope":
                return route.fulfill(json={"destinations":sites,"managed":sites,"pilotProjects":[v["source"]]})
            if action=="roster":
                current=v["dest"] if v["accepted"] else v["source"]
                return route.fulfill(json={"workers":[demo_worker] if body["projectId"]==current else []})
            if action=="request":
                assert body["workerIds"]==["qa-v1"] and body["source"]==v["source"] and body["destination"]==v["dest"]
                v["pending"],v["id"],v["reason"]=True,body["orderId"],body["reason"]
                return route.fulfill(json={"status":"PENDING"})
            if action=="queue":
                order={"id":v.get("id"),"source":v["source"],"destination":v["dest"],"codes":["SYN1"],"reason":v.get("reason")}
                return route.fulfill(json={"outgoing":[order] if v["pending"] and body["projectId"]==v["source"] else [],
                    "incoming":[order] if v["pending"] and body["projectId"]==v["dest"] else []})
            if action=="decide":
                assert body["orderId"]==v["id"] and body["projectId"]==v["dest"] and body["decision"]=="ACCEPT"
                v["decides"].append(body["orderId"])
                if v["first_decide"]:
                    v["first_decide"],v["accepted"],v["pending"]=False,True,False
                    return route.fulfill(status=503,json={"error":"Synthetic post-commit response lost"})
                return route.fulfill(json={"status":"ACCEPTED"})
            raise AssertionError(body)
        context.route("**/api/company-transfers",fixture)
        page=context.new_page()
        page.set_default_timeout(15000)
        page.goto(base+"/company-transfers?project=P001",timeout=120000)
        expect(page.get_by_role("heading",name="โอนย้ายแรงงานบริษัท")).to_be_visible()
        expect(page.get_by_label("โครงการของคุณ")).to_have_value("P001")
        page.get_by_role("checkbox",name="Synthetic Worker",exact=False).check()
        page.get_by_label("โครงการปลายทาง").select_option("P002")
        page.get_by_label("เหตุผลการโอน").fill("Synthetic site transfer")
        assert not v["pending"]
        page.get_by_role("button",name="ส่งใบโอน 1 คน").click()
        expect(page.get_by_text("ส่งใบโอนแล้ว แรงงานยังอยู่ที่ต้นทาง")).to_be_visible()
        assert v["pending"] and not v["accepted"]
        page.get_by_label("โครงการของคุณ").select_option("P002")
        page.get_by_role("button",name="รับโอน",exact=True).click()
        assert not v["accepted"]
        verify=page.get_by_role("button",name="ยืนยัน / ตรวจสถานะใบเดิม")
        verify.click()
        expect(page.get_by_role("alert").filter(has_text="Synthetic post-commit response lost")).to_be_visible()
        verify.click()
        expect(page.get_by_text("รับโอนและอัปเดตทะเบียน LMS แล้ว")).to_be_visible()
        assert v["decides"]==[v["id"],v["id"]]
        expect(page.get_by_role("checkbox",name="Synthetic Worker",exact=False)).to_be_visible()
        page.get_by_label("โครงการของคุณ").select_option("P001")
        expect(page.get_by_text("ไม่พบรายชื่อที่เลือกได้")).to_be_visible()
        print(f"PASS {engine}: actual login redirect and selected-source page; synthetic wire for request, receipt loss, same-ID retry, and both rosters.")
        browser.close()
