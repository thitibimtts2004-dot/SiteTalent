"""Synthetic browser smoke for R6. Run only against the isolated loopback memory server."""
from hashlib import sha256
import os
from pathlib import Path
from struct import pack
from urllib.parse import urlsplit
from zlib import compress, crc32
from playwright.sync_api import sync_playwright, expect

PORT=int(os.environ.get("SITETALENT_TEST_PORT","4200"))
BASE=f"http://127.0.0.1:{PORT}"
ROOT="qa-root@example.invalid"
PASS=os.environ["SITETALENT_BOOTSTRAP_PASSWORD"]
assert os.environ.get("SITETALENT_OPS_TEST_MODE")=="memory"
EVIDENCE=Path("ops-evidence")
EVIDENCE.mkdir(exist_ok=True)
INTERNAL="บริษัท ที.ที.เอส. เอ็นจิเนียริ่ง (2004) จำกัด"

def png(rgb):
    def chunk(kind,data):
        return pack("!I",len(data))+kind+data+pack("!I",crc32(kind+data)&0xffffffff)
    scan=(b"\0"+bytes(rgb)*100)*120
    return b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",pack("!2I5B",100,120,8,2,0,0,0))+chunk(b"IDAT",compress(scan))+chunk(b"IEND",b"")

def post(ctx,path,status=200,**opts):
    r=ctx.post(path,max_redirects=0,**opts)
    assert r.status==status,(path,r.status,r.text()[:300])
    return r

def form(ctx,key,target,**body):
    r=post(ctx,"/api/identity/"+key,303,form=body)
    assert urlsplit(r.headers["location"]).path==target and "error=" not in r.headers["location"]

def mark(loc):
    loc.evaluate("""e=>{ e.style.outline='3px solid #b91c1c'; e.style.outlineOffset='2px'; e.style.borderRadius='2px'; }""")

with sync_playwright() as pw:
    def api():
        return pw.request.new_context(base_url=BASE,extra_http_headers={"Origin":BASE})
    root=api(); anon=api()
    form(root,"login","/operations",email=ROOT,password=PASS)
    for site in ("site-context-a","site-context-b"):
        form(root,"project-save","/accounts",id=site,name=site,active="yes")
    def admin(site,email):
        c=api()
        form(c,"register","/login",email=email,displayName="ผู้ดูแลสมมติ",projectId=site,password=PASS,confirmPassword=PASS)
        form(root,"user-save","/accounts",userId=sha256(email.encode()).hexdigest(),status="ACTIVE",projectIds=site)
        form(c,"login","/operations",email=email,password=PASS)
        return c
    a=admin("site-context-a","qa-context-a@example.invalid")
    b=admin("site-context-b","qa-context-b@example.invalid")
    fixtures=[
      ("CONTEXT-101","ช่างสมมติ ชื่อคล้าย ก","COMPANY",None,INTERNAL,"site-context-a",a),
      ("CONTEXT-102","ช่างสมมติ ชื่อคล้าย ข","CONTRACTOR","ผู้รับเหมาสมมติ อิฐดี จำกัด","ผู้รับเหมาสมมติ อิฐดี จำกัด","site-context-a",a),
      ("CONTEXT-201","ช่างสมมติต่างไซต์","CONTRACTOR","ผู้รับเหมานอกไซต์จำลอง","ผู้รับเหมานอกไซต์จำลอง","site-context-b",b),
    ]
    for i,(code,name,kind,contractor,company,site,actor) in enumerate(fixtures):
        fields=dict(kind=kind,projectId=site,code=code,name=name,position="ช่างสมมติ")
        if contractor: fields["contractor"]=contractor
        post(actor,"/api/workforce/worker-create",201,data=fields)
        result=post(anon,"/api/assessment/submit-by-code",202,multipart={
          "code":code,"proposerEmployeeCode":"ATTENDANT-TEST","skills":'{"s01":0}',
          "photo":{"name":"synthetic.png","mimeType":"image/png","buffer":png((70+i*20,95,155))}
        }).json()
        assert result=={"received":True}
        assert post(anon,"/api/assessment/pick-by-code",data={"code":code}).json()=={"worker":None}
    assert post(b,"/api/assessment/pick-by-code",data={"code":"CONTEXT-102"}).json()=={"worker":None}
    assert post(anon,"/api/assessment/submit-by-code",202,multipart={"code":"UNKNOWN-TEST","proposerEmployeeCode":"ATTENDANT-TEST","skills":'{"s01":0}'}).json()==result
    post(anon,"/api/assessment/search-workers",401,data={"projectId":"site-context-a","query":"CONTEXT"})
    post(b,"/api/assessment/search-workers",403,data={"projectId":"site-context-a","query":"CONTEXT"})
    assert post(a,"/api/assessment/search-workers",data={"projectId":"site-context-a","query":"CONTEXT","employer":"อิฐดี"}).json()["workers"][0]["workerCode"]=="CONTEXT-102"
    for typ in ("SKILLS","PHOTO"):
        path=f"/api/assessment/queue?projectId=site-context-a&type={typ}"
        assert anon.get(path).status==401 and b.get(path).status==403
        assert {p["workerCode"]:p["companyName"] for p in a.get(path).json()}=={x[0]:x[4] for x in fixtures[:2]}
    browser=pw.chromium.launch(executable_path=os.environ["CHROME_EXEC"],args=["--no-sandbox","--disable-dev-shm-usage"])
    def context(w,h):
        cx=browser.new_context(viewport={"width":w,"height":h},is_mobile=w<500,has_touch=w<500)
        cx.route("**/*",lambda r:r.continue_() if r.request.url.startswith(BASE+"/") else r.abort())
        return cx
    guest=context(390,844).new_page()
    guest.goto(BASE+"/assess")
    expect(guest.get_by_text("ไม่ต้องเข้าสู่ระบบ",exact=True)).to_be_visible()
    expect(guest.get_by_role("link",name="สำหรับผู้ดูแล: เข้าสู่ระบบ")).to_be_visible()
    expect(guest.get_by_role("button",name="ค้นหาแรงงาน",exact=True)).to_have_count(0)
    expect(guest.get_by_label("รหัสจากผู้ดูแลไซต์",exact=True)).to_have_count(0)
    guest.screenshot(path=EVIDENCE/"R9-guest-assessor-form.png",style="nextjs-portal{display:none!important}")
    guest.get_by_label("รหัสแรงงานที่ถูกประเมิน",exact=True).fill("CONTEXT-102")
    guest.get_by_label("รหัสพนักงานผู้เสนอ",exact=True).fill("ATTENDANT-TEST")
    guest.get_by_role("button",name="ไปที่แบบเสนอ").click()
    expect(guest.get_by_text("บริษัทที่สังกัด:",exact=True)).to_have_count(0)
    expect(guest.get_by_text(fixtures[1][4],exact=True)).to_have_count(0)
    guest.screenshot(path=EVIDENCE/"R9-guest-assessor-review.png",style="nextjs-portal{display:none!important}")
    assert not guest.context.cookies()
    page=context(390,844).new_page()
    page.goto(BASE+"/login")
    page.locator('input[name="email"]').fill("qa-context-a@example.invalid")
    page.locator('input[name="password"]').fill(PASS)
    page.get_by_role("button",name="เข้าสู่ระบบ",exact=True).click()
    expect(page.get_by_role("heading",name="จัดการแรงงานรายโครงการ")).to_be_visible()
    page.goto(BASE+"/assess")
    chip=page.get_by_text("เข้าสู่ระบบแล้ว · ผู้ดูแลโครงการ",exact=True)
    expect(chip).to_be_visible()
    expect(page.get_by_text("ไม่ต้องเข้าสู่ระบบ",exact=True)).to_have_count(0)
    expect(page.get_by_role("link",name="กลับไปจัดการแรงงาน")).to_have_attribute("href","/operations")
    page.screenshot(path=EVIDENCE/"R9-assessor-search-entry.png",style="nextjs-portal{display:none!important}")
    page.get_by_role("button",name="ค้นหาแรงงาน",exact=True).click()
    search=page.get_by_role("dialog",name="ค้นหาแรงงานที่ถูกประเมิน")
    expect(search).to_be_visible()
    expect(search.get_by_text("site-context-b",exact=True)).to_have_count(0)
    search.get_by_label("ชื่อหรือรหัสแรงงาน").fill("CONTEXT")
    search.get_by_label("บริษัท / ผู้รับเหมา").fill("อิฐดี")
    search.get_by_role("button",name="ค้นหา",exact=True).click()
    choose=search.get_by_role("button",name="เลือก ช่างสมมติ ชื่อคล้าย ข",exact=False)
    expect(choose).to_be_visible()
    expect(search.get_by_text("ช่างสมมติ ชื่อคล้าย ก",exact=False)).to_have_count(0)
    search.screenshot(path=EVIDENCE/"R9-scoped-assessor-search.png",style="nextjs-portal{display:none!important}")
    choose.click()
    expect(page.get_by_label("รหัสแรงงานที่ถูกประเมิน",exact=True)).to_have_value("CONTEXT-102")
    page.get_by_label("รหัสพนักงานผู้เสนอ",exact=True).fill("AUTH-TEST")
    page.get_by_role("button",name="ไปที่แบบเสนอ").click()
    expect(page.get_by_text(fixtures[1][4],exact=True)).to_be_visible()
    page.get_by_role("button",name="เลือกแรงงานใหม่").click()
    mark(chip)
    page.screenshot(path=EVIDENCE/"R6-fixed-managed-context.png")
    page.set_viewport_size({"width":1380,"height":1250})
    page.goto(BASE+"/operations")
    page.get_by_role("button",name="ตรวจข้อเสนอประเมิน").click()
    modal=page.get_by_role("dialog")
    for typ,tab in (("score","คิวคะแนนทักษะ"),("photo","คิวรูปแรงงาน")):
        modal.get_by_role("button",name=tab,exact=True).click()
        for code,name,kind,contractor,company,site,actor in fixtures[:2]:
            card=modal.locator("article").filter(has_text=code)
            expect(card.get_by_role("heading",name=name)).to_be_visible()
            affiliation=card.get_by_text("บริษัทที่สังกัด: "+company,exact=True)
            expect(affiliation).to_be_visible()
            mark(affiliation)
        expect(modal.get_by_text(fixtures[2][4],exact=True)).to_have_count(0)
        if typ=="score":
            expect(modal.get_by_role("combobox",name="งานปูน").first).to_have_value("0")
        modal.screenshot(path=EVIDENCE/f"R6-fixed-{typ}-queue.png")
    browser.close()
print("PASS R6: managed/guest context, similarly named company/contractor on both real queues, anonymous/cross-site denial, unchanged masonry level")
