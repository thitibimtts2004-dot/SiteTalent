"""Run only against the isolated, credential-free OPS synthetic test server.
Requires Python requests, openpyxl, Playwright and a headless Chromium executable.
No source personal data. All accounts, workers and transfers below are fictional.
"""
from hashlib import sha256
from io import BytesIO
import os
import re
import sys
from urllib.parse import parse_qs, urlsplit
from pathlib import Path

import requests
from openpyxl import load_workbook
from playwright.sync_api import sync_playwright, expect

BASE = f"http://127.0.0.1:{int(os.environ.get('SITETALENT_TEST_PORT','4184'))}"
ADMIN = "qa-root@example.invalid"
PASSWORD = "QaOnly-Locally-2026!"
CODE = "W-001"

def need(check, context):
    if not check:
        raise AssertionError(context)

def session():
    s=requests.Session()
    s.trust_env=False
    return s

def path_at(r):
    return urlsplit(r.headers.get("Location","")).path

def identity(s, key, form, path=None, ok=True):
    r=s.post(BASE+"/api/identity/"+key,data=form,headers={"Origin":BASE},allow_redirects=False,timeout=12)
    if path:
        q=parse_qs(urlsplit(r.headers.get("Location","")).query)
        need(r.status_code==303 and path_at(r)==path and (("error" in q)==(not ok)),(key,r.status_code,path_at(r),q))
    return r

def login(s,email,pw=PASSWORD,good=True):
    return identity(s,"login",dict(email=email,password=pw),"/operations" if good else "/login",good)

def post(s,key,body,expected=200):
    r=s.post(BASE+"/api/workforce/"+key,json=body,headers={"Origin":BASE},timeout=12)
    need(r.status_code==expected,(key,r.status_code,r.text[:450]))
    return r.json()

def get(s,key,params=None,expected=200):
    r=s.get(BASE+"/api/workforce/"+key,params=params,timeout=12)
    need(r.status_code==expected,(key,r.status_code,r.text[:450]))
    return r.json()

def workers(s, project="site-a", kind="COMPANY", archive=False):
    return get(s,"roster",{"projectId":project,"kind":kind,**({"archive":"yes"} if archive else {})})

def add(s, code, project="site-a", kind="COMPANY", required=True, expected=201):
    data=dict(projectId=project,kind=kind,code=code,name="ทดสอบ "+code,position="ช่างประจำโครงการ")
    if kind=="CONTRACTOR" and required:data["contractor"]="ผู้รับเหมาจำลอง"
    return post(s,"worker-create",data,expected)

def workbook(s, kind, rows):
    r=s.get(BASE+"/api/workforce/template",params={"kind":kind},timeout=12)
    need(r.status_code==200 and "attachment" in r.headers["Content-Disposition"],r.text[:200])
    wb=load_workbook(BytesIO(r.content)); ws=wb["รายชื่อบริษัท" if kind=="COMPANY" else "รายชื่อผู้รับเหมา"]
    for i,row in enumerate(rows,2):
        for j,value in enumerate(row,1):ws.cell(i,j,value)
    buf=BytesIO(); wb.save(buf);return buf.getvalue()

def import_sheet(s, action, content, selected=None, expected=200, full=True, fingerprint=None, project="site-a"):
    params=[("projectId",project),("kind","COMPANY")]
    if full:params.append(("fullRoster","yes"))
    if fingerprint:params.append(("fingerprint",fingerprint))
    if selected:
        params += [("archiveIds",i) for i in selected]
        params.append(("archiveReason","ยืนยันรายชื่อไม่ได้ทำงานแล้วในชุดทดสอบ"))
    r=s.post(BASE+"/api/workforce/import-"+action,data=params,files={"file":("synthetic.xlsx",content,"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
       headers={"Origin":BASE},timeout=15)
    need(r.status_code==expected,(action,r.status_code,r.text[:500]))
    return r.json()

def provision(s,p,email):
    u=session()
    identity(u,"register",dict(email=email,displayName="บัญชีทดสอบ "+p,projectId=p,password=PASSWORD,confirmPassword=PASSWORD),"/login")
    login(u,email,good=False)
    need(u.get(BASE+"/api/workforce/roster",params={"projectId":p,"kind":"COMPANY"}).status_code==401,"pending access")
    identity(s,"user-save",dict(userId=sha256(email.encode()).hexdigest(),status="ACTIVE",projectIds=p),"/accounts")
    login(u,email)
    return u

def audit(s,w,action):
    return [e for e in get(s,"history",dict(kind=w["kind"],workerId=w["id"])) if e["action"]==action]

def http():
    anon=session()
    for route in ["/","/operations","/accounts"]:
        r=anon.get(BASE+route,allow_redirects=False,timeout=12)
        need(r.status_code in (303,307) and path_at(r)=="/login",(route,r.status_code,r.text[:100]))
    get(anon,"roster",{"projectId":"site-a","kind":"COMPANY"},401)
    for retired in ("/sites","/workers","/trends","/criticality"):
        r=anon.get(BASE+retired,allow_redirects=False,timeout=12)
        need(r.status_code==307 and path_at(r)=="/",retired)
    root=session()
    r=login(root,ADMIN)
    need("httponly" in r.headers.get("set-cookie","").lower() and "samesite=lax" in r.headers.get("set-cookie","").lower(),"session cookie flags")
    for p,n,alias in [("site-a","โครงการทดสอบ A","ไซต์ทดสอบ A"),("site-b","โครงการทดสอบ B","ไซต์ทดสอบ B"),("site-c","โครงการทดสอบ C","")]:
        identity(root,"project-save",dict(id=p,name=n,active="yes",legacySiteName=alias),"/accounts")
    identity(root,"project-save",dict(id="bad",name="ซ้ำ",active="yes",legacySiteName="ไซต์ทดสอบ A"),"/accounts",False)
    a=provision(root,"site-a","qa-a@example.invalid")
    b=provision(root,"site-b","qa-b@example.invalid")
    c=provision(root,"site-c","qa-c@example.invalid")
    need(identity(a,"project-save",dict(id="bad",name="forbidden",active="yes")).status_code==403,"site cannot admin projects")
    deny=a.post(BASE+"/api/workforce/worker-create",json={},headers={"Origin":BASE.replace("127.0.0.1","localhost")},timeout=12)
    need(deny.status_code==403,"cross origin")
    html=a.get(BASE+"/?site=ไซต์ทดสอบ B",timeout=12).text
    need("QA-001" in html and "QA-002" in html and "QA-003" not in html,"legacy server scope incl. forged filter")
    html_c=c.get(BASE+"/",timeout=12).text
    need("QA-001" not in html_c and "ยังไม่ได้เชื่อมโครงการ" in html_c,"unmapped legacy fail closed")
    print("PASS A01–A03: pending/approval, anonymous and cross-site denial, role and mapped dashboard",flush=True)

    w=add(a,CODE)
    post(a,"worker-create",{"projectId":"site-b","kind":"COMPANY","code":"NO","name":"test","position":"test"},403)
    get(a,"roster",{"projectId":"site-b","kind":"COMPANY"},403)
    get(a,"history",{"kind":"COMPANY","workerId":"not-here"},404)
    add(a,CODE,kind="CONTRACTOR",required=False,expected=400)
    add(a,CODE,kind="CONTRACTOR")
    need(len(workers(a))==1 and len(workers(a,kind="CONTRACTOR"))==1,"category isolation")
    w=post(a,"worker-edit",dict(kind="COMPANY",workerId=w["id"],name="ทดสอบแก้ไข",position="ช่าง",expectedRevision=w["revision"]))
    need(w["name"]=="ทดสอบแก้ไข" and w["projectId"]=="site-a" and w["code"]==CODE,"stable identity")
    other=add(a,"MISS-1"); kept=add(a,"MISS-2")
    print("PASS W01: separate categories, required fields, stable scoped edit",flush=True)

    bad=workbook(a,"COMPANY",[(CODE,"ทดสอบ","ช่าง"),(CODE,"ซ้ำ","ช่าง")])
    import_sheet(a,"preview",bad,expected=422)
    need(len(workers(a))==3,"invalid workbook no writes")
    book=workbook(a,"COMPANY",[(CODE,"อย่าเขียนทับ","ช่าง"),("0007","เพิ่มจาก Excel","ช่าง")])
    p=import_sheet(a,"preview",book)
    need({x["id"] for x in p["missing"]}=={other["id"],kept["id"]} and p["additions"][0]["code"]=="0007","preview matches exact roster")
    need(len(workers(a))==3,"preview no writes")
    import_sheet(a,"apply",book,selected=[w["id"]],fingerprint=p["fingerprint"],expected=400)
    result=import_sheet(a,"apply",book,selected=[other["id"]],fingerprint=p["fingerprint"])
    need(result=={"added":1,"unchanged":1,"archived":1},result)
    current={x["code"]:x for x in workers(a,archive=True)}
    need(current[CODE]["name"]=="ทดสอบแก้ไข" and current["MISS-1"]["status"]=="ARCHIVED" and current["MISS-2"]["status"]=="ACTIVE","archive only confirmed")
    need(len(audit(a,other,"ARCHIVE"))==1,"archive audit")
    import_sheet(a,"apply",book,selected=[other["id"]],fingerprint=p["fingerprint"],expected=409)
    lp=post(a,"legacy-preview",dict(projectId="site-a",part=1))
    need(lp["canApply"] and {x["code"] for x in lp["additions"]}=={"QA-001","QA-002"},"legacy scoped preview")
    post(a,"legacy-apply",dict(projectId="site-a",part=1,fingerprint=lp["fingerprint"],sourceVersion=lp["sourceVersion"]))
    legacy=[x for x in workers(a,kind="CONTRACTOR") if x["code"]=="QA-001"][0]
    need(legacy["skills"]["s01"]==2 and legacy["skills"]["s02"]==1 and legacy["skills"]["s03"] is None and legacy["skills"]["s04"]==0,"legacy skills preserved")
    print("PASS W02–W03: invalid/stale block, preview-only, leading zeros, only selected archives, legacy seed skills",flush=True)

    w=post(a,"assessment",dict(kind="COMPANY",workerId=w["id"],skills={"s01":0,"s02":2},note="ประเมินรอบแรก",expectedRevision=w["revision"]))
    need(w["skills"]["s01"]==0 and w["skills"]["s03"] is None,"unassessed distinct from 0")
    w=post(a,"assessment",dict(kind="COMPANY",workerId=w["id"],skills={"s01":1},expectedRevision=w["revision"]))
    need(w["skills"]["s01"]==1 and w["skills"]["s02"]==2 and len(audit(a,w,"ASSESS"))==2,"history and partial assessment")
    print("PASS S01: current scores, unassessed vs zero, two audit versions",flush=True)

    order=post(a,"transfer-create",dict(kind="COMPANY",workerId=w["id"],destinationProjectId="site-b",reason="งานใหม่",expectedRevision=w["revision"]),201)
    need(order["status"]=="PENDING_RECEIPT" and any(x["id"]==w["id"] for x in workers(a)) and not workers(b,"site-b"),"no early move")
    need(len(get(b,"transfers",{"projectId":"site-b"}))==1 and not get(c,"transfers",{"projectId":"site-c"}),"destination job visibility")
    post(a,"transfer-decide",dict(transferId=order["id"],decision="ACCEPT"),403)
    post(c,"transfer-decide",dict(transferId=order["id"],decision="ACCEPT"),404)
    post(b,"transfer-decide",dict(transferId=order["id"],decision="ACCEPT"))
    post(b,"transfer-decide",dict(transferId=order["id"],decision="ACCEPT"),409)
    need(not any(x["id"]==w["id"] for x in workers(a)) and [x["id"] for x in workers(b,"site-b")]==[w["id"]],"one destination row")
    w2=add(a,"REJECT-1")
    o2=post(a,"transfer-create",dict(kind="COMPANY",workerId=w2["id"],destinationProjectId="site-b",reason="ทดสอบไม่รับ"),201)
    post(b,"transfer-decide",dict(transferId=o2["id"],decision="REJECT",reason="ปลายทางไม่รับ"))
    need(any(x["id"]==w2["id"] and not x["pendingTransferId"] for x in workers(a)),"reject keeps source")
    print("PASS T01–T02: pending source preserved, destination only, unrelated site denied, atomic accept and reject",flush=True)

    token=c.cookies.get("sitetalent_session")
    identity(c,"password",dict(oldPassword=PASSWORD,newPassword=PASSWORD+"New",confirmPassword=PASSWORD+"New"),"/login")
    replay=session();replay.cookies.set("sitetalent_session",token)
    get(replay,"roster",dict(projectId="site-c",kind="COMPANY"),401)
    login(c,"qa-c@example.invalid",good=False);login(c,"qa-c@example.invalid",PASSWORD+"New")
    identity(root,"user-save",dict(userId=sha256(b"qa-c@example.invalid").hexdigest(),status="DISABLED",projectIds=[]),"/accounts")
    get(c,"roster",dict(projectId="site-c",kind="COMPANY"),401)
    print("PASS A02: password change revokes previous session, disabling account revokes active session",flush=True)
    return a,b

def browser(a,b):
    video_dir = os.environ.get("SITETALENT_QA_VIDEO_DIR")
    def hold(page, milliseconds=1200):
        if video_dir:
            page.wait_for_timeout(milliseconds)
    def context(br):
        recording = {"record_video_dir":video_dir, "record_video_size":{"width":390,"height":844}} if video_dir else {}
        cx=br.new_context(viewport={"width":390,"height":844},is_mobile=True,has_touch=True,accept_downloads=True,**recording)
        cx.route("**/*",lambda r:r.continue_() if r.request.url.startswith(BASE+"/") else r.abort())
        return cx
    def ui_login(p,email):
        p.goto(BASE+"/login",wait_until="domcontentloaded")
        hold(p)
        p.get_by_label("อีเมล",exact=True).fill(email)
        p.get_by_label("รหัสผ่าน",exact=True).fill(PASSWORD)
        p.get_by_role("button",name="เข้าสู่ระบบ",exact=True).tap()
        expect(p.get_by_role("heading",name="จัดการแรงงานรายโครงการ")).to_be_visible()
    def import_panel(page):
        return page.get_by_role("dialog",name=re.compile("นำเข้ารายชื่อจาก Excel|ตรวจข้อมูลเดิมของผู้รับเหมา"))
    def verify_template(page,panel,kind):
        link=panel.get_by_role("link",name="ดาวน์โหลดเทมเพลต Excel",exact=True)
        expect(link).to_be_visible()
        expect(link).to_have_attribute("href","/api/workforce/template?kind="+kind)
        expect(page.get_by_role("link",name="ดาวน์โหลดเทมเพลต Excel",exact=True)).to_have_count(1)
        with page.expect_download() as obtained:
            link.click()
        book=load_workbook(BytesIO(obtained.value.path().read_bytes()),read_only=True)
        need(("รายชื่อบริษัท" if kind=="COMPANY" else "รายชื่อผู้รับเหมา") in book.sheetnames,book.sheetnames)
        book.close()
    def pick_workbook(page,panel,data,filename="synthetic.xlsx",keyboard=False,replacement=False):
        chooser=panel.get_by_role("button",name="เปลี่ยนไฟล์" if replacement else "เลือกไฟล์ Excel",exact=True)
        expect(chooser).to_be_visible()
        with page.expect_file_chooser() as picked:
            if keyboard:
                chooser.focus()
                chooser.press("Enter")
            else:
                chooser.tap()
        picked.value.set_files({"name":filename,"mimeType":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","buffer":data})
        expect(panel.get_by_role("status")).to_contain_text(filename)
        expect(panel.get_by_role("button",name="เปลี่ยนไฟล์",exact=True)).to_be_visible()
    evidence=Path("ops-evidence");evidence.mkdir(exist_ok=True)
    with sync_playwright() as p:
        br=p.chromium.launch(executable_path=os.environ["CHROME_EXEC"],headless=True,args=["--no-sandbox","--disable-dev-shm-usage"])
        ca=context(br);pa=ca.new_page(); errors=[]
        pa.on("pageerror",lambda err: errors.append(str(err)))
        ui_login(pa,"qa-a@example.invalid")
        hold(pa)
        tabs=pa.get_by_role("tablist",name="ประเภททะเบียนแรงงาน")
        company=tabs.get_by_role("tab",name="แรงงานบริษัท",exact=True)
        contractor=tabs.get_by_role("tab",name="แรงงานผู้รับเหมา",exact=True)
        expect(tabs.get_by_role("tab")).to_have_count(2)
        expect(company).to_have_attribute("aria-selected","true")
        expect(pa.get_by_role("tabpanel",name="แรงงานบริษัท")).to_be_visible()
        # A touch user can choose either category; the contractor-only form stays scoped.
        contractor.tap()
        expect(contractor).to_have_attribute("aria-selected","true")
        expect(pa.get_by_role("tabpanel",name="แรงงานผู้รับเหมา")).to_be_visible()
        pa.get_by_text("เพิ่มรายชื่อ",exact=True).tap()
        expect(pa.get_by_role("button",name="ตรวจรายชื่อและทักษะจากระบบเดิม")).to_be_visible()
        expect(pa.locator("article").filter(has_text="QA-001")).to_be_visible()
        pa.screenshot(path=evidence/"R2-mobile-contractor.png")
        pa.get_by_role("button",name="ตรวจรายชื่อและทักษะจากระบบเดิม").tap()
        legacy_panel=import_panel(pa)
        expect(legacy_panel.get_by_role("link",name="ดาวน์โหลดเทมเพลต Excel",exact=True)).to_have_count(0)
        expect(legacy_panel.get_by_role("button",name="เลือกไฟล์ Excel",exact=True)).to_have_count(0)
        legacy_panel.get_by_role("button",name="ปิด",exact=True).tap()
        pa.get_by_text("เพิ่มรายชื่อ",exact=True).tap()
        pa.get_by_role("button",name="นำเข้าจาก Excel",exact=True).tap()
        contractor_panel=import_panel(pa)
        verify_template(pa,contractor_panel,"CONTRACTOR")
        ct_upload=workbook(a,"CONTRACTOR",[("R3-CT-XLSX","ชื่อผู้รับเหมาจำลอง","ช่าง","ทีมทดสอบ")])
        pick_workbook(pa,contractor_panel,ct_upload,filename="contractor-synthetic.xlsx")
        contractor_panel.get_by_role("button",name="ตรวจตัวอย่าง").tap()
        expect(contractor_panel.get_by_text("เพิ่ม 1 · คงเดิม 0 · ไม่พบในไฟล์ 0")).to_be_visible()
        expect(contractor_panel.get_by_text(re.compile("R3-CT-XLSX"))).to_be_visible()
        contractor_panel.get_by_role("button",name="ปิด",exact=True).tap()
        hold(pa)
        pa.get_by_text("เพิ่มรายชื่อ",exact=True).tap()
        pa.get_by_role("button",name="เพิ่มทีละรายชื่อ",exact=True).tap()
        expect(pa.get_by_role("dialog").get_by_label("ผู้รับเหมา")).to_be_visible()
        pa.get_by_role("dialog").get_by_role("button",name="ปิด",exact=True).tap()
        company.tap()
        expect(pa.get_by_role("tabpanel",name="แรงงานบริษัท")).to_be_visible()
        expect(pa.get_by_role("button",name="ตรวจรายชื่อและทักษะจากระบบเดิม")).to_have_count(0)
        expect(pa.locator("article").filter(has_text="QA-001")).to_have_count(0)
        pa.get_by_text("เพิ่มรายชื่อ",exact=True).tap()
        pa.get_by_role("button",name="เพิ่มทีละรายชื่อ",exact=True).tap()
        d=pa.get_by_role("dialog")
        expect(d.get_by_label("บริษัทผู้รับเหมา",exact=True)).to_have_count(0)
        d.get_by_label("รหัสแรงงาน").fill("MOBILE-01")
        d.get_by_label("ชื่อ–นามสกุล").fill("แรงงานสมมติ มือถือ")
        d.get_by_label("ตำแหน่ง").fill("ช่างทดสอบ")
        d.get_by_role("button",name="บันทึก",exact=True).tap()
        card=pa.locator("article").filter(has_text="MOBILE-01")
        expect(card).to_be_visible(timeout=12000)
        hold(pa)
        card.get_by_role("button",name="จัดการแรงงาน MOBILE-01").tap()
        pa.get_by_role("menuitem",name="ดูและประเมินทักษะ",exact=True).tap()
        expect(d.get_by_text("ปัจจุบัน: รอประเมิน").first).to_be_visible()
        d.locator("select").nth(0).select_option("0")
        d.locator("select").nth(1).select_option("2")
        d.get_by_role("button",name="บันทึกผลประเมิน").tap()
        expect(card.get_by_text("ทักษะ 1/17")).to_be_visible()
        hold(pa)
        card.get_by_role("button",name="จัดการแรงงาน MOBILE-01").tap()
        pa.get_by_role("menuitem",name="ประวัติ",exact=True).tap()
        expect(d.get_by_text("ประเมินทักษะ",exact=True)).to_be_visible()
        d.get_by_text("ดูระดับในรอบนี้",exact=True).tap()
        expect(d.get_by_text(re.compile("ผ่านมาตรฐาน")).first).to_be_visible()
        expect(d.get_by_text("งานปูน: 0 · ทำไม่ได้",exact=True)).to_be_visible()
        expect(d.get_by_text("งานกระเบื้อง/ผนัง: รอประเมิน",exact=True)).to_be_visible()
        d.get_by_role("button",name="ปิด",exact=True).tap()
        expect(d).to_have_count(0)
        pa.get_by_text("เพิ่มรายชื่อ",exact=True).tap()
        pa.get_by_role("button",name="นำเข้าจาก Excel",exact=True).tap()
        upload=workbook(a,"COMPANY",[("MOBILE-XLSX","ชื่อทดสอบนำเข้า","ช่าง")])
        company_panel=import_panel(pa)
        verify_template(pa,company_panel,"COMPANY")
        expect(company_panel.get_by_text("ไฟล์ .xlsx ไม่เกิน 1 MiB",exact=False)).to_be_visible()
        expect(company_panel.get_by_role("button",name="ตรวจตัวอย่าง",exact=True)).to_be_disabled()
        pick_workbook(pa,company_panel,upload,filename="company-synthetic.xlsx")
        company_panel.get_by_role("button",name="ตรวจตัวอย่าง").tap()
        expect(company_panel.get_by_text("เพิ่ม 1 · คงเดิม 0 · ไม่พบในไฟล์ 0")).to_be_visible()
        pick_workbook(pa,company_panel,upload,filename="company-final.xlsx",replacement=True)
        expect(company_panel.get_by_text("เพิ่ม 1 · คงเดิม 0 · ไม่พบในไฟล์ 0")).to_have_count(0)
        company_panel.get_by_role("button",name="ตรวจตัวอย่าง").tap()
        expect(pa.get_by_text("เพิ่ม 1 · คงเดิม 0 · ไม่พบในไฟล์ 0")).to_be_visible()
        company_panel.screenshot(path=evidence/"R3-mobile-template-upload.png")
        hold(pa,1800)
        pa.get_by_role("button",name="ยืนยันบันทึกเฉพาะรายการใหม่").tap()
        expect(pa.locator("article").filter(has_text="MOBILE-XLSX")).to_be_visible()
        card.get_by_role("button",name="จัดการแรงงาน MOBILE-01").tap()
        pa.get_by_role("menuitem",name="โอนย้าย",exact=True).tap()
        d.get_by_label("โครงการปลายทาง").select_option("site-b")
        d.get_by_label("เหตุผล").fill("ทดสอบใบงานบนมือถือ")
        d.get_by_role("button",name="ยืนยันสร้างใบงาน").tap()
        expect(card.get_by_text("ระหว่างเคลื่อนย้าย",exact=True)).to_be_visible()
        pa.get_by_role("button",name="ใบงานรับโอน").tap()
        expect(tabs).to_have_count(0)
        expect(pa.get_by_role("button",name="ใบงานรับโอน")).to_have_attribute("aria-pressed","true")
        expect(pa.locator("article").filter(has_text="MOBILE-01").get_by_text("รอปลายทางรับ")).to_be_visible()
        pa.screenshot(path=evidence/"A-transfer-pending.png",full_page=True)
        hold(pa,1800)
        cb=context(br);pb=cb.new_page();pb.on("pageerror",lambda err:errors.append(str(err)))
        ui_login(pb,"qa-b@example.invalid")
        pb.get_by_role("button",name="ใบงานรับโอน").tap()
        job=pb.locator("article").filter(has_text="MOBILE-01")
        expect(job.get_by_role("button",name="รับเข้าโครงการ")).to_be_visible()
        pb.screenshot(path=evidence/"B-receipt.png",full_page=True)
        hold(pb,1500)
        job.get_by_role("button",name="รับเข้าโครงการ").tap()
        pb.get_by_role("dialog").get_by_role("button",name="ยืนยัน",exact=True).tap()
        expect(job.get_by_text("รับเข้าแล้ว",exact=True)).to_be_visible()
        hold(pb,1800)
        pb.get_by_role("button",name="ทะเบียนแรงงาน",exact=True).tap()
        expect(pb.get_by_role("tab",name="แรงงานบริษัท",exact=True)).to_have_attribute("aria-selected","true")
        moved=pb.locator("article").filter(has_text="MOBILE-01")
        expect(moved).to_have_count(1)
        expect(moved.get_by_text("ทักษะ 1/17")).to_be_visible()
        pb.screenshot(path=evidence/"B-roster-after.png",full_page=True)
        hold(pb,1600)
        pa.get_by_role("button",name="ทะเบียนแรงงาน",exact=True).tap()
        expect(pa.get_by_role("tab",name="แรงงานบริษัท",exact=True)).to_have_attribute("aria-selected","true")
        expect(pa.locator("article").filter(has_text="MOBILE-XLSX")).to_be_visible()
        pa.get_by_role("button",name="รีเฟรชข้อมูล",exact=True).tap()
        expect(pa.locator("article").filter(has_text="MOBILE-XLSX")).to_be_visible()
        expect(pa.locator("article").filter(has_text="MOBILE-01")).to_have_count(0)
        for pg in (pa,pb):
            for width in (320,390):
                pg.set_viewport_size({"width":width,"height":844})
                need(pg.evaluate("document.documentElement.scrollWidth <= innerWidth+1"),f"mobile overflow at {width}")
        cd=br.new_context(viewport={"width":1440,"height":900})
        cd.route("**/*",lambda r:r.continue_() if r.request.url.startswith(BASE+"/") else r.abort())
        desktop=cd.new_page(); desktop.on("pageerror",lambda err:errors.append(str(err)))
        desktop.goto(BASE+"/login",wait_until="domcontentloaded")
        desktop.get_by_label("อีเมล",exact=True).fill("qa-a@example.invalid")
        desktop.get_by_label("รหัสผ่าน",exact=True).fill(PASSWORD)
        desktop.get_by_role("button",name="เข้าสู่ระบบ",exact=True).click()
        native_tabs=desktop.get_by_role("tablist",name="ประเภททะเบียนแรงงาน")
        first=native_tabs.get_by_role("tab",name="แรงงานบริษัท",exact=True)
        second=native_tabs.get_by_role("tab",name="แรงงานผู้รับเหมา",exact=True)
        first.focus()
        first.press("ArrowRight")
        expect(second).to_be_focused()
        expect(first).to_have_attribute("aria-selected","true")
        second.press("Enter")
        expect(second).to_have_attribute("aria-selected","true")
        expect(desktop.get_by_role("tabpanel",name="แรงงานผู้รับเหมา")).to_be_visible()
        desktop.screenshot(path=evidence/"R2-desktop-contractor.png")
        desktop.get_by_role("button",name="ใบงานรับโอน",exact=True).click()
        expect(native_tabs).to_have_count(0)
        desktop.get_by_role("button",name="ทะเบียนแรงงาน",exact=True).click()
        expect(second).to_have_attribute("aria-selected","true")
        second.focus()
        second.press("Home")
        expect(first).to_be_focused()
        first.press("Space")
        expect(first).to_have_attribute("aria-selected","true")
        expect(desktop.get_by_role("tabpanel",name="แรงงานบริษัท")).to_be_visible()
        desktop.get_by_text("เพิ่มรายชื่อ",exact=True).click()
        desktop.get_by_role("button",name="นำเข้าจาก Excel",exact=True).click()
        desktop_panel=import_panel(desktop)
        pick_workbook(desktop,desktop_panel,upload,keyboard=True)
        desktop_panel.get_by_role("button",name="ตรวจตัวอย่าง").click()
        expect(desktop_panel.get_by_text("เพิ่ม 0 · คงเดิม 1 · ไม่พบในไฟล์ 0")).to_be_visible()
        desktop_panel.screenshot(path=evidence/"R3-desktop-template-upload.png")
        print("PASS R3 workbook UX: matching downloads on both tabs, legacy has neither controls, mobile tap + change and desktop keyboard select lead to valid preview",flush=True)
        desktop.goto(BASE+"/?skill=s03&level=P",wait_until="domcontentloaded")
        lookup=desktop.locator("#worker-lookup")
        rows=lookup.locator("tbody tr[title]")
        expect(rows).to_have_count(1)
        expect(rows.first).to_contain_text("QA-001")
        desktop.goto(BASE+"/?skill=s03&level=0",wait_until="domcontentloaded")
        expect(rows).to_have_count(1)
        expect(rows.first).to_contain_text("QA-002")
        desktop.goto(BASE+"/",wait_until="domcontentloaded")
        expect(rows).to_have_count(2)
        with desktop.expect_download(timeout=20000) as exported:
            lookup.get_by_role("button",name=re.compile("Export Excel")).click()
        book=load_workbook(BytesIO(exported.value.path().read_bytes()), read_only=True)
        sheet=book["รายบุคคล"]
        headers=next(sheet.iter_rows(min_row=4,max_row=4,values_only=True))
        ix=headers.index("งานกระเบื้อง/ผนัง")
        values={row[1]:row[ix] for row in sheet.iter_rows(min_row=5,values_only=True)}
        need(values=={"QA-001":None,"QA-002":0}, f"Excel must preserve blank distinctly from numeric zero: {values}")
        book.close()
        print("PASS R3 skill states: explicit zero and pending differ in operations form, history, legacy migration, dashboard filters and exported Excel",flush=True)
        need(not errors,errors)
        if video_dir:
            va, vb = pa.video, pb.video
            ca.close()
            cb.close()
            va.save_as(str(Path(video_dir)/"01-source.webm"))
            vb.save_as(str(Path(video_dir)/"02-destination.webm"))
        cd.close()
        print("PASS R2 tabs: mobile touch/category isolation at 320/390 px; desktop arrow/Home + Enter/Space, separate transfer area, last roster restored",flush=True)
        br.close()
    print("PASS Q01: real Chromium 390 px form clicks; login, add, assess/history, Excel preview/apply, A issue → B receive, verified both rosters",flush=True)

if __name__=="__main__":
    need(os.environ.get("SITETALENT_OPS_TEST_MODE")=="memory","run with explicit synthetic test mode")
    need(not os.environ.get("FIREBASE_SERVICE_ACCOUNT_PATH") and not os.environ.get("GOOGLE_APPLICATION_CREDENTIALS"),"never run with credentials")
    browser(*http())
