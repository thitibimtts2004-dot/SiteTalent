"""Loopback browser test: real SiteTalent auth/routes/UI, synthetic LMS only."""
from contextlib import ExitStack
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from hashlib import sha256
from urllib.parse import parse_qs, urlencode, urlsplit
import json
import os
import socket
import subprocess
import threading
import time

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
uid="synthetic-am"
token="synthetic_integration_token_not_a_credential"
fm_token="synthetic_fm_scope_token_not_a_credential"
auth_project="labor-management-system-33b06"
site,other="site-a","site-denied"
catalog_variant=os.getenv("QA_SITE_CATALOG","six")
assert catalog_variant in ("six","reduced")
sites=("P003","P018","P019","P020","P021","P022") if catalog_variant=="six" else ("P003","P018")
active_sites=set(sites)
names={site_id:"Synthetic crew "+site_id for site_id in sites}
aliases={"P003":site,"P018":"legacy-site-b","P099":other}
def site_id(native):
    return aliases.get(native,"lms-project-"+sha256(native.encode()).hexdigest())
now="2026-12-21T11:11:11Z"
records={native:{"skills":{},"revision":0,"workerVersion":"synthetic-version-"+native,"pending":None,
                 "history":[],"canPropose":True,"canDecide":True} for native in sites}
record=records["P003"]
bridge_calls=[]
inbox_calls=[]
claims={native:[] for native in sites}
inbox_test=os.getenv("QA_COMPANY_INBOX_TEST")=="1"
next_mode=os.environ.get("QA_SITE_NEXT_MODE","dev")
assert next_mode in ("dev","start")
scope=os.getenv("QA_COMPANY_SKILL_SCOPE","ALL_ACTIVE")
assert scope in ("ALL_ACTIVE","PILOT")

def reply(req, payload, status=200):
    raw = json.dumps(payload).encode()
    req.send_response(status)
    req.send_header("Content-Type", "application/json")
    req.send_header("Content-Length", str(len(raw)))
    req.end_headers()
    req.wfile.write(raw)

class SyntheticLms(BaseHTTPRequestHandler):
    def do_GET(self):
        role=self.headers.get("Authorization")
        if self.path=="/api/auth/sitetalent/scope" and role in (f"Bearer {token}",f"Bearer {fm_token}"):
            fm=role==f"Bearer {fm_token}"
            return reply(self,{"data":{"uid":"synthetic-fm" if fm else uid,"roleId":"FM" if fm else "AM",
                "name":"Synthetic assessor" if fm else "Synthetic admin","username":"synthetic-fm" if fm else "synthetic",
                "aud":auth_project,"iss":"https://securetoken.google.com/"+auth_project,"exp":int(time.time())+3600,
                "projectLocationIds":["P018"] if fm else [*sites,"P023"]}})
        return reply(self,{},404)
    def do_POST(self):
        body=json.loads(self.rfile.read(int(self.headers.get("Content-Length","0"))))
        path=urlsplit(self.path).path
        if path=="/api/auth/login":
            assert body["password"]=="local-fixture"
            assert body["username"] in ("synthetic","synthetic-fm")
            fm=body["username"]=="synthetic-fm"
            return reply(self,{"data":{"token":fm_token if fm else token,"user":{"id":"synthetic-fm" if fm else uid}}})
        if path.endswith(":signInWithCustomToken"):
            assert body.get("token") in (token,fm_token)
            return reply(self,{"idToken":body["token"]})
        role=self.headers.get("Authorization")
        if path=="/api/auth/sitetalent/company-assessment-inbox":
            proof=self.headers.get("x-sitetalent-workload-identity") or ""
            assert proof.startswith("fixture.") and proof.endswith(".fixture")
            native=body["projectId"]
            action=body["action"]
            inbox_calls.append(body)
            if action=="submit":
                assert not role, "public inbox must not forward browser/LMS bearer credentials"
                if native in claims:
                    claims[native].append({"claimId":"claim-"+str(len(inbox_calls)),"workerCode":body["workerCode"],
                      "proposerEmployeeCode":body["proposerEmployeeCode"],"skills":body["skills"],"note":body["note"],"submittedAt":now})
                return reply(self,{"data":{"received":True}})
            if role!=f"Bearer {token}" or native not in claims:
                return reply(self,{"error":"Synthetic inbox scope denied"},403)
            if action=="queue":
                return reply(self,{"data":{"claims":claims[native],"truncated":False}})
            claim=next((item for item in claims[native] if item["claimId"]==body["claimId"]),None)
            if not claim:return reply(self,{"error":"Synthetic claim missing"},404)
            current=records[native]
            match=claim["workerCode"]=="SYN-"+native
            if action=="candidate":
                worker={"workerId":"qa-"+native,"projectId":native,"code":"SYN-"+native,"name":names[native],
                    "position":"Synthetic","workerVersion":current["workerVersion"],"revision":current["revision"],"skills":current["skills"]}
                return reply(self,{"data":{"worker":worker if match else None}})
            assert action=="decide",body
            decision=body["decision"]
            if decision=="APPROVE":
                assert match and body["confirmIdentity"] is True and body["workerId"]=="qa-"+native
                assert body["workerVersion"]==current["workerVersion"] and body["revision"]==current["revision"]
                current["skills"].update(body.get("skills",claim["skills"]))
                current["revision"]+=1
            elif decision!="REJECT":
                raise AssertionError(body)
            claims[native].remove(claim)
            return reply(self,{"data":{"decision":decision}})
        if role not in (f"Bearer {token}",f"Bearer {fm_token}"):return reply(self,{},403)
        fm=role==f"Bearer {fm_token}"
        allowed=("P018",) if fm else sites
        if path=="/api/auth/sitetalent/projects/query":
            projects=[{"id":id,"projectCode":id,"referenceCode":"","projectName":"Site "+id,"department":"QA",
                "status":"ปิดโครงการ" if id=="P023" else "กำลังดำเนินการอยู่","revision":"1:1"} for id in
                (allowed if fm else (*allowed,"P023"))]
            return reply(self,{"data":{"projects":projects}})
        if path=="/api/auth/sitetalent/company-roster/query":
            native=body.get("projectId")
            if fm or native not in allowed:return reply(self,{},403)
            return reply(self,{"data":{"workers":[{"id":"qa-"+native,"projectId":native,"code":"SYN-"+native,
                "name":names[native],"position":"Synthetic","active":True}]}})
        if path=="/api/auth/sitetalent/company-assessments":
            proof=self.headers.get("x-sitetalent-workload-identity") or ""
            assert proof.startswith("fixture.") and proof.endswith(".fixture")
            native=body["projectId"]
            action=body["action"]
            if native not in allowed or native not in active_sites or (fm and action in ("queue","decide")):
                return reply(self,{"error":"Synthetic project denied"},403)
            if scope=="PILOT" and action in ("search","propose") and native!="P003":
                return reply(self,{"error":"Synthetic pilot scope denied"},403)
            bridge_calls.append(body)
            worker_id="qa-"+native
            current=records[native]
            choice={"workerId":worker_id,"projectId":native,"code":"SYN-"+native,"name":names[native],"position":"Synthetic"}
            if action in ("search","queue"):
                matched=bool(current["pending"]) if action=="queue" else (
                    body["query"].casefold() in (choice["name"]+" "+choice["code"]).casefold())
                return reply(self,{"data":{"workers":[choice] if matched else [],"truncated":False}})
            if body["workerId"]!=worker_id:return reply(self,{"error":"Synthetic employee denied"},403)
            if action=="propose":
                assert body["workerVersion"]==current["workerVersion"] and body["revision"]==current["revision"],body
                if current["pending"]:return reply(self,{"error":"Synthetic pending"},409)
                current["pending"]={"proposalId":"synthetic-proposal-"+native+"-"+str(len(current["history"])),
                                    "skills":body["skills"],"note":body["note"],"proposedAt":now}
            if action=="decide":
                pending=current["pending"]
                assert pending and body["proposalId"]==pending["proposalId"],body
                if body["decision"]=="APPROVE":
                    current["skills"].update(body.get("skills",pending["skills"]))
                    current["revision"]+=1
                current["history"].insert(0,{**pending,"decidedAt":now,"decision":body["decision"]})
                current["pending"]=None
            if fm:
                return reply(self,{"data":{**current,"skills":{},"pending":None,"history":[],"canDecide":False}})
            return reply(self,{"data":current})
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
        SITETALENT_LMS_EXACT_COMPANY_ROSTER_ENABLED="true",SITETALENT_ASSESSMENT_CODE_ONLY="true",SITETALENT_COMPANY_ASSESSMENT_ENABLED=os.getenv("QA_COMPANY_SKILL_ENABLED","true"),SITETALENT_COMPANY_ASSESSMENT_PROJECTS="P003",SITETALENT_COMPANY_ASSESSMENT_SCOPE=scope,
        SITETALENT_LMS_ORIGIN=lms_base,SITETALENT_LMS_AUTH_EMULATOR_ORIGIN=lms_base,SITETALENT_LMS_FIREBASE_WEB_KEY="synthetic_key",
        SITETALENT_LMS_PROJECT_MAP=json.dumps([{"lmsId":native,"siteTalentId":mapped} for native,mapped in aliases.items()]),
        SITETALENT_AUTH_ORIGIN=base,NEXT_TELEMETRY_DISABLED="1")
    if inbox_test: env["SITETALENT_COMPANY_ASSESSMENT_INBOX_ENABLED"]=os.getenv("QA_COMPANY_INBOX_ENABLED","true")
    env["NODE_OPTIONS"]="--require="+str(ROOT/"tests/company-assessment-workload-fixture.cjs")
    log=cleanup.enter_context(open(Path(os.getenv("QA_SITE_LOG","/tmp/company-assessment-browser.log")),"w"))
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
        headers={"Origin":base}
        path=base+"/api/assessment/company-skill"
        reference={"workerId":"qa-P003","projectId":site}
        if inbox_test:
            guest=context.new_page()
            guest.set_default_timeout(15000)
            guest.set_viewport_size({"width":390,"height":820})
            guest.goto(base+"/assess",timeout=120000)
            category=guest.get_by_role("combobox").filter(has=guest.locator("option[value=COMPANY]"))
            category.select_option("COMPANY")
            submit_url=base+"/api/assessment/company-inbox-submit"
            review_url=base+"/api/assessment/company-inbox-review"
            valid={"projectId":"P003","workerCode":"SYN-P003","proposerEmployeeCode":"SYN-OP","skills":{"s01":0},"note":""}
            if env["SITETALENT_COMPANY_ASSESSMENT_INBOX_ENABLED"]!="true":
                expect(guest.get_by_label("รหัสโครงการ",exact=True)).to_have_count(0)
                denied=context.request.post(submit_url,data=valid,headers=headers)
                assert denied.status==404 and not inbox_calls
                print("PASS: inbox OFF independently, no guest project field or workload call")
                browser.close()
                raise SystemExit(0)
            expect(guest.get_by_role("combobox").filter(has=guest.locator("option[value=LEGACY]"))).to_have_value("LMS")
            if os.getenv("QA_SKIP_LATEST_AUTOCORRECT_ASSERT")!="1":
                for label in ("รหัสโครงการ","รหัสแรงงานที่ถูกประเมิน","รหัสพนักงานผู้เสนอ"):
                    expect(guest.get_by_label(label,exact=True)).to_have_attribute("autocapitalize","none")
                    expect(guest.get_by_label(label,exact=True)).to_have_attribute("autocorrect","off")
            guest.get_by_label("รหัสโครงการ",exact=True).fill("P003")
            guest.get_by_label("รหัสแรงงานที่ถูกประเมิน",exact=True).fill("SYN-P003")
            guest.get_by_label("รหัสพนักงานผู้เสนอ",exact=True).fill("SYN-OP")
            guest.get_by_role("button",name="ไปที่แบบเสนอ").click()
            expect(guest.get_by_text("รหัสโครงการที่ระบุ: P003",exact=False)).to_be_visible()
            assert not inbox_calls and not bridge_calls
            expect(guest.get_by_text("เสนอรูปแรงงาน (ไม่บังคับ)",exact=True)).to_have_count(0)
            guest.get_by_label("งานปูน",exact=True).select_option("0")
            with guest.expect_response(submit_url) as sent:
                guest.get_by_role("button",name="ส่งให้ผู้ดูแลตรวจ").click()
            good=sent.value
            expect(guest.get_by_text("รับคำขอส่งข้อเสนอแล้ว",exact=False)).to_be_visible()
            assert good.status==202 and good.json()=={"received":True}
            assert claims["P003"][0]["skills"]=={"s01":0}
            assert not record["skills"] and not record["pending"],"No guest score or transfer hold"
            unknown=context.request.post(submit_url,data={**valid,"workerCode":"UNMATCHED"},headers=headers)
            wrong_project=context.request.post(submit_url,data={**valid,"projectId":"P099"},headers=headers)
            differently_originated=context.request.post(submit_url,data=valid,headers={"Origin":"https://invalid.example"})
            assert unknown.status==wrong_project.status==202 and unknown.json()==wrong_project.json()==good.json()
            assert differently_originated.status==403
            assert context.request.post(review_url,data={"action":"queue","projectId":site},headers=headers).status==401
            assert context.request.post(path,data={"action":"details",**reference},headers=headers).status==401
            assert len(claims["P003"])==2 and not bridge_calls
            contractor=context.request.post(base+"/api/assessment/submit-by-code",multipart={"code":"SYN-P003","proposerEmployeeCode":"SYN-OP","skills":'{"s01":0}',"subjectKind":"CONTRACTOR"},headers=headers)
            assert contractor.status==202 and contractor.json()=={"received":True}
            auth=context.request.post(base+"/api/identity/login",data=urlencode({"username":"synthetic","password":"local-fixture"}),
                headers={**headers,"Content-Type":"application/x-www-form-urlencoded"},max_redirects=0,timeout=120000)
            assert auth.status==303
            admin=context.new_page()
            admin.set_default_timeout(15000)
            admin.goto(base+"/operations",timeout=120000)
            admin.get_by_role("button",name="ข้อเสนอจากผู้ไม่เข้าสู่ระบบ").click()
            drawer=admin.get_by_role("dialog",name="ข้อเสนอแรงงานบริษัทจากผู้ไม่เข้าสู่ระบบ")
            drawer.get_by_role("button",name="เปิดข้อเสนอรหัส UNMATCHED").click()
            drawer.get_by_role("button",name="ตรวจรหัสในทะเบียน LMS").click()
            expect(drawer.get_by_text("ระบุแรงงานรายเดียว",exact=False)).to_be_visible()
            expect(drawer.get_by_role("button",name="อนุมัติและบันทึกคะแนน")).to_have_count(0)
            drawer.get_by_role("button",name="ปิดข้อเสนอโดยไม่บันทึกคะแนน").click()
            drawer.get_by_role("button",name="ยืนยันปิดข้อเสนอ").click()
            expect(drawer.get_by_text("ปิดข้อเสนอโดยไม่บันทึกคะแนนแล้ว")).to_be_visible()
            drawer.get_by_role("button",name="เปิดข้อเสนอรหัส SYN-P003").click()
            drawer.get_by_role("button",name="ตรวจรหัสในทะเบียน LMS").click()
            expect(drawer.get_by_text("พบในทะเบียน: "+names["P003"],exact=True)).to_be_visible()
            expect(drawer.get_by_role("button",name="อนุมัติและบันทึกคะแนน")).to_be_disabled()
            drawer.get_by_role("checkbox",name="ยืนยันว่าชื่อและรหัสนี้ตรงกับแรงงานที่ถูกประเมิน และคะแนนถูกต้อง").check()
            drawer.get_by_role("button",name="อนุมัติและบันทึกคะแนน").click()
            expect(drawer.get_by_text("อนุมัติและบันทึกคะแนนในทะเบียน LMS แล้ว")).to_be_visible()
            assert record["skills"]=={"s01":0} and not claims["P003"]
            assert context.request.post(review_url,data={"action":"queue","projectId":other},headers=headers).status==403
            fm=browser.new_context()
            fm_login=fm.request.post(base+"/api/identity/login",data=urlencode({"username":"synthetic-fm","password":"local-fixture"}),
                headers={**headers,"Content-Type":"application/x-www-form-urlencoded"},max_redirects=0,timeout=120000)
            assert fm_login.status==303
            assert fm.request.post(review_url,data={"action":"queue","projectId":site_id("P018")},headers=headers).status==403
            fm.close()
            print("PASS: blind public company receipt for known/unknown/out-of-project; no roster/hold; private staff candidate, reject and confirmed apply zero; contractor and wrong-scope checks")
            browser.close()
            raise SystemExit(0)
        signed_out=context.request.post(path,data={"action":"details",**reference},headers=headers,timeout=120000)
        if env["SITETALENT_COMPANY_ASSESSMENT_ENABLED"]=="true":
            assert signed_out.status==401
        else:
            assert signed_out.status==404
        assert not bridge_calls
        auth=context.request.post(base+"/api/identity/login",data=urlencode({"username":"synthetic","password":"local-fixture"}),
            headers={**headers,"Content-Type":"application/x-www-form-urlencoded"},max_redirects=0,timeout=120000)
        assert auth.status==303
        page=context.new_page()
        page.set_default_timeout(15000)
        page.set_viewport_size({"width":390,"height":820})
        page.goto(base+"/operations",timeout=120000)
        expect(page.get_by_text(names["P003"],exact=True)).to_be_visible(timeout=120000)
        trigger=page.get_by_role("button",name="จัดการแรงงาน SYN-P003 · "+names["P003"])
        trigger.click()
        menu=page.get_by_role("menu")
        if env["SITETALENT_COMPANY_ASSESSMENT_ENABLED"]!="true":
            expect(menu.get_by_role("menuitem",name="ดูและประเมินทักษะ")).to_have_count(0)
            expect(menu.get_by_role("menuitem",name="จัดการรูปแรงงาน")).to_be_visible()
            assert not bridge_calls
            print("PASS: canonical assessment flag OFF; no company actions or LMS assessment calls")
            browser.close()
            raise SystemExit(0)
        assert not bridge_calls, "Opening roster and worker menu must not query scores per card"
        assert context.request.post(path,data={"action":"details",**reference,"projectId":other},headers=headers).status==403
        assert context.request.post(path,data={"action":"details",**reference},headers={"Origin":"https://invalid.example"}).status==403
        assert not bridge_calls
        expect(menu.get_by_role("menuitem",name="จัดการรูปแรงงาน")).to_be_visible()
        menu.get_by_role("menuitem",name="ดูและประเมินทักษะ").click()
        dialog=page.get_by_role("dialog",name="ดูและประเมินทักษะ")
        expect(dialog.get_by_text("รอประเมิน",exact=True)).to_have_count(17)
        expect(dialog.get_by_role("combobox")).to_have_count(17)
        dialog.get_by_label("เสนอคะแนน งานปูน",exact=True).select_option("0")
        dialog.get_by_role("button",name="ส่งให้ผู้ดูแลตรวจ").click()
        expect(dialog.get_by_text("ส่งข้อเสนอแล้ว รอผู้ดูแลตรวจ")).to_be_visible()
        assert record["skills"]=={} and record["pending"]["skills"]=={"s01":0}
        dialog.get_by_role("button",name="ปิด",exact=True).click()
        expect(trigger).to_be_focused()
        page.get_by_role("button",name="ตรวจผลประเมินรออนุมัติ").click()
        queue_dialog=page.get_by_role("dialog",name="ข้อเสนอประเมินแรงงานบริษัท")
        queue_dialog.get_by_role("button",name="ตรวจข้อเสนอ "+names["P003"]+" รหัส SYN-P003").click()
        dialog.get_by_role("button",name="อนุมัติ",exact=True).click()
        dialog.get_by_role("button",name="ยืนยันอนุมัติ",exact=True).click()
        expect(dialog.get_by_text("อนุมัติและบันทึกผลประเมินแล้ว")).to_be_visible()
        expect(dialog.get_by_role("group",name="ผลประเมินที่อนุมัติแล้ว").get_by_text("0 · ทำไม่ได้",exact=True)).to_be_visible()
        expect(dialog.get_by_text("รอประเมิน",exact=True)).to_have_count(16)
        dialog.get_by_role("button",name="ปิด",exact=True).click()
        expect(queue_dialog.get_by_text("ไม่มีข้อเสนอรอตรวจ")).to_be_visible()
        queue_dialog.get_by_role("button",name="ปิด",exact=True).click()
        trigger.click()
        menu.get_by_role("menuitem",name="ประวัติ",exact=True).click()
        history=page.get_by_role("dialog",name="ประวัติการประเมินทักษะ")
        expect(history.get_by_text("งานปูน: 0 · ทำไม่ได้",exact=True)).to_be_visible()
        history.get_by_role("button",name="ปิด",exact=True).click()
        page.set_viewport_size({"width":1280,"height":820})
        project_picker=page.get_by_role("region",name="ขอบเขตงาน").get_by_role("combobox")
        assert project_picker.locator('option[value="'+site_id("P023")+'"]').count()==0
        assert project_picker.locator('option[value="'+other+'"]').count()==0
        assert context.request.post(path,data={"action":"details",**reference,"projectId":site_id("P023")},headers=headers).status==403
        if scope=="ALL_ACTIVE":
            for native in sites[1:]:
                project_picker.select_option(site_id(native))
                employee=page.get_by_role("button",name="จัดการแรงงาน SYN-"+native+" · "+names[native])
                employee.click()
                menu.get_by_role("menuitem",name="ดูและประเมินทักษะ").click()
                expect(dialog.get_by_role("heading",name=names[native])).to_be_visible()
                dialog.get_by_label("เสนอคะแนน งานสี",exact=True).select_option("1")
                dialog.get_by_role("button",name="ส่งให้ผู้ดูแลตรวจ").click()
                expect(dialog.get_by_text("ส่งข้อเสนอแล้ว รอผู้ดูแลตรวจ")).to_be_visible()
                assert bridge_calls[-1]["projectId"]==native
                assert bridge_calls[-1]["workerId"]=="qa-"+native
                assert records[native]["pending"]["skills"]=={"s02":1}
                dialog.get_by_role("button",name="ปิด",exact=True).click()
            assert record["pending"] is None and record["skills"]=={"s01":0}
            # A permitted second project cannot fetch a worker assigned to the first.
            assert context.request.post(path,data={"action":"details",**reference,"projectId":site_id("P018")},headers=headers).status==403
        else:
            project_picker.select_option(site_id("P018"))
            page.get_by_role("button",name="จัดการแรงงาน SYN-P018 · "+names["P018"]).click()
            expect(menu.get_by_role("menuitem",name="ดูผลประเมินทักษะ")).to_be_visible()
            assert context.request.post(path,data={"action":"propose","projectId":site_id("P018"),"workerId":"qa-P018",
                "workerVersion":records["P018"]["workerVersion"],"revision":0,"skills":{"s01":2}},headers=headers).status==403
        page.goto(base+"/assess")
        page.get_by_role("button",name="ค้นหาแรงงาน",exact=True).click()
        picker=page.get_by_role("dialog",name="ค้นหาแรงงานที่ถูกประเมิน")
        picker.get_by_label("โครงการก่อสร้าง").select_option(site)
        picker.get_by_label("ประเภทแรงงาน").select_option("COMPANY")
        picker.get_by_role("button",name="เลือก "+names["P003"]+" รหัส SYN-P003").click()
        page.get_by_label("รหัสพนักงานผู้เสนอ").fill("GEN-01")
        page.get_by_role("button",name="ไปที่แบบเสนอ").click()
        expect(page.get_by_role("heading",name=names["P003"])).to_be_visible()
        expect(page.get_by_text("เสนอรูปแรงงาน (ไม่บังคับ)")).to_have_count(0)
        page.get_by_label("งานสี",exact=True).select_option("2")
        page.get_by_role("button",name="ส่งให้ผู้ดูแลตรวจ").click()
        expect(page.get_by_text("คะแนนทักษะ: รอผู้ดูแลอนุมัติ")).to_be_visible()
        assert bridge_calls[-1]["proposerEmployeeCode"]=="GEN-01"
        assert record["skills"]=={"s01":0} and record["pending"]["skills"]=={"s02":2}
        if scope=="ALL_ACTIVE":
            assessor=browser.new_context()
            signed=assessor.request.post(base+"/api/identity/login",data=urlencode({"username":"synthetic-fm","password":"local-fixture"}),
                headers={**headers,"Content-Type":"application/x-www-form-urlencoded"},max_redirects=0,timeout=120000)
            assert signed.status==303
            denied=assessor.request.post(path,data={"action":"details",**reference},headers=headers)
            assert denied.status==403
            fm_detail=assessor.request.post(path,data={"action":"details","workerId":"qa-P018","projectId":site_id("P018")},headers=headers)
            assert fm_detail.status==200 and fm_detail.json()["skills"]=={} and fm_detail.json()["pending"] is None
            fm_decide=assessor.request.post(path,data={"action":"decide","workerId":"qa-P018","projectId":site_id("P018"),
                "proposalId":records["P018"]["pending"]["proposalId"],"decision":"APPROVE"},headers=headers)
            assert fm_decide.status==403
            assessor.close()
        prior=len(bridge_calls)
        guest=browser.new_context()
        legacy_submit=base+"/api/assessment/submit-by-code"
        def guest_proposal(subject):
            return guest.request.post(legacy_submit,multipart={"code":"SYN-P003","proposerEmployeeCode":"GEN-01","skills":'{"s01":0}',"subjectKind":subject},headers=headers)
        hidden=guest_proposal("COMPANY")
        assert hidden.status==202 and hidden.json()=={"received":True}
        # Existing contractor blind request keeps its non-revealing receipt.
        accepted=guest_proposal("CONTRACTOR")
        assert accepted.status==202 and accepted.json()=={"received":True}
        assert len(bridge_calls)==prior
        assert {b["projectId"] for b in bridge_calls if b["action"]=="propose"}==(active_sites if scope=="ALL_ACTIVE" else {"P003"})
        print("PASS:",scope,catalog_variant,sorted(active_sites),"scope, canonical card and picker, zero, review, history, guest and contractor isolation")
        browser.close()
