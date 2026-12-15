"""Use the credential-free SiteTalent acceptance server on loopback only."""
import os
import sys
from hashlib import sha256
from urllib.parse import parse_qs, urlsplit
from playwright.sync_api import expect, sync_playwright

BASE="http://127.0.0.1:"+str(int(os.environ.get("SITETALENT_TEST_PORT","4184")))
ADMIN="qa-root@example.invalid"
PASSWORD="QaOnly-Locally-2026!"
assert os.environ.get("SITETALENT_OPS_TEST_MODE")=="memory","Run against a synthetic loopback server only"

def form(ctx,key,data,redirect=""):
    res=ctx.post("/api/identity/"+key,form=data,max_redirects=0)
    if redirect: assert res.status==303 and urlsplit(res.headers["location"]).path==redirect and "error=" not in res.headers["location"],(key,res.status,res.headers)
    return res

def post(ctx,key,data,status=200):
    res=ctx.post("/api/workforce/"+key,data=data)
    assert res.status==status,(key,res.status,res.text())
    return res.json()

def provision(api,root,project,email):
    u=api.request.new_context(base_url=BASE,extra_http_headers={"Origin":BASE})
    form(u,"register",dict(email=email,displayName="Synthetic Test",projectId=project,password=PASSWORD,confirmPassword=PASSWORD),"/login")
    form(root,"user-save",dict(userId=sha256(email.encode()).hexdigest(),status="ACTIVE",projectIds=project),"/accounts")
    form(u,"login",dict(email=email,password=PASSWORD),"/operations")
    return u

def sign_in(page,email):
    page.goto(BASE+"/login")
    page.locator('input[name="email"]').fill(email)
    page.locator('input[name="password"]').fill(PASSWORD)
    page.locator('form button[type="submit"]').first.click()
    page.wait_for_url(BASE+"/operations")

def select_control(page, name):
    if name in ("แรงงานบริษัท", "แรงงานผู้รับเหมา"):
        control = page.get_by_role("tab", name=name, exact=True)
        if not control.is_visible():
            page.get_by_role("button", name="ทะเบียนแรงงาน", exact=True).click()
        return control
    return page.get_by_role("button", name=name, exact=True)

with sync_playwright() as playwright:
    root=playwright.request.new_context(base_url=BASE,extra_http_headers={"Origin":BASE})
    form(root,"login",dict(email=ADMIN,password=PASSWORD),"/operations")
    workers={}
    for project,code in (("cache-a","CACHE-A"),("cache-b","CACHE-B")):
        form(root,"project-save",dict(id=project,name=project,active="yes"),"/accounts")
        workers[project]=post(root,"worker-create",dict(projectId=project,kind="COMPANY",code=code,name="ทดสอบ "+code,position="ช่างประจำโครงการ"),201)
    br=playwright.chromium.launch(executable_path=os.environ["CHROME_EXEC"],args=["--no-sandbox"])
    ctx=br.new_context(viewport={"width":390,"height":844})
    ctx.route("**/*",lambda r:r.continue_() if r.request.url.startswith(BASE+"/") else r.abort())
    page=ctx.new_page()
    page.goto(BASE+"/login")
    page.locator('input[name="email"]').fill(ADMIN)
    page.locator('input[name="password"]').fill(PASSWORD)
    events=[]
    def on_request(req):
        url=urlsplit(req.url)
        if req.method=="GET" and url.path in ("/api/workforce/roster","/api/workforce/transfers"):
            events.append((url.path.rsplit("/",1)[1],parse_qs(url.query)))
    page.on("request",on_request)
    page.locator('form button[type="submit"]').first.click()
    expect(page.get_by_text("ทดสอบ CACHE-A",exact=True)).to_be_visible()
    assert len(events)==1,events
    tab=lambda name:select_control(page,name)
    page.get_by_role("combobox",name="โครงการก่อสร้าง").select_option("cache-b")
    expect(page.get_by_text("ทดสอบ CACHE-B",exact=True)).to_be_visible()
    assert len(events)==2,events
    page.get_by_role("combobox",name="โครงการก่อสร้าง").select_option("cache-a")
    expect(page.get_by_text("ทดสอบ CACHE-A",exact=True)).to_be_visible()
    expect(page.get_by_text("ทดสอบ CACHE-B",exact=True)).to_have_count(0)
    assert len(events)==2,events
    tab("แรงงานผู้รับเหมา").click()
    expect(page.get_by_text("ไม่พบรายชื่อตามเงื่อนไข",exact=True)).to_be_visible()
    assert len(events)==3 and events[-1][1]["kind"]==["CONTRACTOR"],events
    tab("แรงงานบริษัท").click()
    expect(page.get_by_text("ทดสอบ CACHE-A",exact=True)).to_be_visible()
    assert len(events)==3,events
    tab("ใบงานรับโอน").click()
    expect(page.get_by_text("ยังไม่มีใบงาน",exact=True).first).to_be_visible()
    assert len(events)==4 and events[-1]==("transfers",{"projectId":["cache-a"]}),events
    tab("แรงงานบริษัท").click()
    expect(page.get_by_text("ทดสอบ CACHE-A",exact=True)).to_be_visible()
    tab("ใบงานรับโอน").click()
    expect(page.get_by_text("ยังไม่มีใบงาน",exact=True).first).to_be_visible()
    assert len(events)==4,events
    # A cache hit never replaces server auth. Full page navigation and new
    # browser documents do not inherit any of the previous component's data.
    page.reload()
    expect(page.get_by_text("ทดสอบ CACHE-A",exact=True)).to_be_visible()
    assert len(events)==5,events
    print("PASS workforce browser request count: 4 distinct scopes = 4 GETs after 8 scope views; reload revalidates via API",flush=True)
    tab("ใบงานรับโอน").click()
    expect(page.get_by_text("ยังไม่มีใบงาน",exact=True).first).to_be_visible()
    assert len(events)==6,events
    tab("แรงงานบริษัท").click()
    expect(page.get_by_text("ทดสอบ CACHE-A",exact=True)).to_be_visible()
    assert len(events)==6,events
    page.get_by_text("เพิ่มรายชื่อ",exact=True).click()
    tab("เพิ่มทีละรายชื่อ").click()
    page.locator('input[name="code"]').fill("CACHE-M")
    page.locator('input[name="name"]').fill("ทดสอบ CACHE-M")
    page.locator('input[name="position"]').fill("ช่าง")
    tab("บันทึก").click()
    expect(page.get_by_text("ทดสอบ CACHE-M",exact=True)).to_be_visible()
    assert len(events)==7 and events[-1][0]=="roster",events
    tab("ใบงานรับโอน").click()
    expect(page.get_by_text("ยังไม่มีใบงาน",exact=True).first).to_be_visible()
    assert len(events)==7 and events[-1][0]=="roster",events
    print("PASS adding a roster item reloads only the affected roster; cached transfer scope remains",flush=True)
    # Separate logged-in users: A has cached its active roster; B receives a
    # transfer using its own authorized session. Explicit refresh sees it now.
    if "--with-refresh" in sys.argv:
        a=provision(playwright,root,"cache-a","cache-a@example.invalid")
        b=provision(playwright,root,"cache-b","cache-b@example.invalid")
        move=post(a,"transfer-create",dict(kind="COMPANY",workerId=workers["cache-a"]["id"],destinationProjectId="cache-b",reason="synthetic"),201)
        cx=br.new_context(viewport={"width":390,"height":844})
        cx.route("**/*",lambda r:r.continue_() if r.request.url.startswith(BASE+"/") else r.abort())
        pa=cx.new_page()
        sign_in(pa,"cache-a@example.invalid")
        expect(pa.get_by_text("ทดสอบ CACHE-A",exact=True)).to_be_visible()
        post(b,"transfer-decide",dict(transferId=move["id"],decision="ACCEPT"))
        expect(pa.get_by_text("ทดสอบ CACHE-A",exact=True)).to_be_visible()
        pa.get_by_role("button",name="รีเฟรชข้อมูล",exact=True).click()
        expect(pa.get_by_text("ทดสอบ CACHE-A",exact=True)).to_have_count(0)
        expect(pa.get_by_text("ทดสอบ CACHE-M",exact=True)).to_be_visible()
        tab_a=lambda text:select_control(pa,text)
        tab_a("ใบงานรับโอน").click()
        expect(pa.get_by_text("รับเข้าแล้ว",exact=True)).to_be_visible()
        print("PASS external destination receipt: pending source cache cleared via explicit refresh; ticket then reads accepted",flush=True)
        form(root,"user-save",dict(userId=sha256(b"cache-a@example.invalid").hexdigest(),status="DISABLED"),"/accounts")
        pa.get_by_role("button",name="รีเฟรชข้อมูล",exact=True).click()
        expect(pa.get_by_text("กรุณาเข้าสู่ระบบก่อน",exact=True)).to_be_visible()
        expect(pa.get_by_text("รับเข้าแล้ว",exact=True)).to_have_count(0)
        tab_a("แรงงานบริษัท").click()
        expect(pa.get_by_text("กรุณาเข้าสู่ระบบก่อน",exact=True)).to_be_visible()
        print("PASS 401 clears private current/cached scope data",flush=True)
    br.close()
