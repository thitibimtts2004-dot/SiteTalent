"""Credential-free synthetic SiteTalent server only; no employee names or portraits."""
import importlib.util
import os
from pathlib import Path
from struct import pack
from zlib import compress, crc32
from playwright.sync_api import sync_playwright, expect

loader=importlib.util.spec_from_file_location("existing_qa",Path(__file__).with_name("site-operations-acceptance.py"))
qa=importlib.util.module_from_spec(loader)
loader.loader.exec_module(qa)
BASE=qa.BASE
GOOD_A="qa-assessment-a@example.invalid"
GOOD_B="qa-assessment-b@example.invalid"
EVIDENCE=Path("ops-evidence")
COMP="DC-R4-QA"
CONT="CT-R4-QA"

def image(rgb):
    def chunk(kind,data):
        return pack("!I",len(data))+kind+data+pack("!I",crc32(kind+data)&0xffffffff)
    width,height=100,120
    scan=b"".join(b"\0"+bytes(rgb)*width for _ in range(height))
    return b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",pack("!2I5B",width,height,8,2,0,0,0))+chunk(b"IDAT",compress(scan))+chunk(b"IEND",b"")

def get(s,key,params=None,expected=200):
    r=s.get(BASE+"/api/assessment/"+key,params=params,timeout=12)
    assert r.status_code==expected,(key,r.status_code,r.text[:400])
    return r

def post(s,key,body=None,expected=200,files=None,origin=BASE):
    args={"data":body,"files":files} if files is not None else {"json":body}
    r=s.post(BASE+"/api/assessment/"+key,headers={"Origin":origin},timeout=14,**args)
    assert r.status_code==expected,(key,r.status_code,r.text[:400])
    return r.json()

def ref(w):
    return {"kind":w["kind"],"workerId":w["id"]}

def queue(s,typ,project="site-a",expected=200):
    return get(s,"queue",{"projectId":project,"type":typ},expected).json()

def setup():
    root=qa.session()
    qa.login(root,qa.ADMIN)
    for pid,suffix in [("site-a","A"),("site-b","B")]:
        qa.identity(root,"project-save",dict(id=pid,name="โครงการจำลอง "+suffix,active="yes"),"/accounts")
    a=qa.provision(root,"site-a",GOOD_A)
    b=qa.provision(root,"site-b",GOOD_B)
    return a,b,qa.add(a,COMP),qa.add(a,CONT,kind="CONTRACTOR")

def entry(page, label, password):
    page.get_by_label("อีเมล",exact=True).fill(label)
    page.get_by_label("รหัสผ่าน",exact=True).fill(password)
    page.get_by_role("button",name="เข้าสู่ระบบ",exact=True).click()
    expect(page.get_by_role("heading",name="จัดการแรงงานรายโครงการ")).to_be_visible()

def take_file(page,button,raw,name):
    with page.expect_file_chooser() as chooser:
        button.click()
    chooser.value.set_files({"name":name,"mimeType":"image/png","buffer":raw})

def browser(a,b,w,c):
    sample=image((56,113,158))
    alt=image((139,115,182))
    anon=qa.session()
    get(anon,"portrait",ref(w),401)
    get(anon,"queue",{"projectId":"site-a","type":"SKILLS"},401)
    queue(b,"SKILLS",expected=403)
    post(b,"issue",ref(w),404)
    post(anon,"preview",{},403,origin="https://outside.example.invalid")
    post(anon,"preview",{"kind":w["kind"],"code":w["code"],"accessCode":""},404)
    assert not queue(a,"PHOTO") and not queue(a,"SKILLS")
    EVIDENCE.mkdir(exist_ok=True)
    with sync_playwright() as p:
        args={"args":["--no-sandbox","--disable-dev-shm-usage"],"executable_path":os.environ["CHROME_EXEC"]}
        br=p.chromium.launch(**args)
        admin_context=br.new_context(viewport={"width":1280,"height":850})
        guest_context=br.new_context(viewport={"width":390,"height":844},is_mobile=True,has_touch=True)
        for context in (admin_context,guest_context):
            context.route("**/*",lambda r:r.continue_() if r.request.url.startswith(BASE+"/") else r.abort())
        desktop_guest=br.new_context(viewport={"width":1440,"height":900})
        desktop_guest.route("**/*",lambda r:r.continue_() if r.request.url.startswith(BASE+"/") else r.abort())
        pgdesk=desktop_guest.new_page()
        pgdesk.goto(BASE+"/assess",wait_until="domcontentloaded")
        expect(pgdesk.get_by_label("รหัสจากผู้ดูแลไซต์",exact=True)).to_be_visible()
        assert pgdesk.evaluate("document.documentElement.scrollWidth <= innerWidth")
        expect(pgdesk.get_by_text("รหัสนี้คนละตัวกับรหัสแรงงาน",exact=False)).to_be_visible()
        pgdesk.screenshot(path=EVIDENCE/"R5-desktop-entry.png")
        pa=admin_context.new_page(); pg=guest_context.new_page()
        errors=[]
        for page in (pa,pg):page.on("pageerror",lambda error:errors.append(str(error)))
        pa.goto(BASE+"/login",wait_until="domcontentloaded");entry(pa,GOOD_A,qa.PASSWORD)
        card=pa.locator("article").filter(has_text=COMP)
        card.get_by_role("button",name="จัดการแรงงาน "+COMP).click()
        pa.get_by_role("menuitem",name="รูปและรหัสเสนอ",exact=True).click()
        dlg=pa.get_by_role("dialog")
        dlg.get_by_role("button",name="ออกรหัสเสนอครั้งเดียว",exact=True).click()
        access=dlg.get_by_label("รหัสเสนอครั้งเดียวที่ออกให้")
        expect(access).to_be_visible()
        token=access.input_value()
        assert len(token)==32
        dlg.get_by_role("button",name="ปิด",exact=True).click()
        pg.goto(BASE+"/login",wait_until="domcontentloaded")
        pg.get_by_role("link",name="เสนอประเมินทักษะแรงงาน (ไม่ต้องเข้าสู่ระบบ)").tap()
        expect(pg.get_by_role("heading",name="เสนอประเมินทักษะแรงงาน")).to_be_visible()
        assert pg.url.endswith("/assess") and not guest_context.cookies()
        pg.get_by_label("รหัสแรงงาน",exact=True).fill(COMP)
        pg.get_by_label("รหัสจากผู้ดูแลไซต์",exact=True).fill(token)
        pg.get_by_role("button",name="ยืนยันรหัสแรงงาน").tap()
        expect(pg.get_by_role("heading",name="โครงการ: โครงการจำลอง A")).to_be_visible()
        expect(pg.get_by_role("combobox",name="งานปูน",exact=True)).to_be_visible()
        assert w["name"] not in pg.locator("body").inner_text()
        for width in (320,390):
            pg.set_viewport_size({"width":width,"height":844})
            assert pg.evaluate("document.documentElement.scrollWidth <= innerWidth"),width
        expect(pg.get_by_role("link",name="ไปที่แนบรูป",exact=True)).to_be_visible()
        pg.get_by_role("link",name="ไปที่แนบรูป",exact=True).tap()
        expect(pg.get_by_role("heading",name="เสนอรูปแรงงาน (ไม่บังคับ)")).to_be_in_viewport()
        pg.screenshot(path=EVIDENCE/"R5-mobile-photo-shortcut.png")
        pgdesk.get_by_label("รหัสแรงงาน",exact=True).fill(COMP)
        pgdesk.get_by_label("รหัสจากผู้ดูแลไซต์",exact=True).fill(token)
        pgdesk.get_by_role("button",name="ยืนยันรหัสแรงงาน",exact=True).click()
        expect(pgdesk.get_by_role("heading",name="โครงการ: โครงการจำลอง A")).to_be_visible()
        assert pgdesk.evaluate("document.documentElement.scrollWidth <= innerWidth")
        pgdesk.screenshot(path=EVIDENCE/"R5-desktop-proposal.png")
        pg.get_by_role("combobox",name="งานปูน",exact=True).select_option("0")
        pg.get_by_role("combobox",name="งานสี",exact=True).select_option("2")
        take_file(pg,pg.get_by_role("button",name="เลือกรูป",exact=True),sample,"synthetic-r4.png")
        expect(pg.get_by_role("button",name="ส่งให้ผู้ดูแลตรวจ")).to_be_in_viewport()
        expect(pgdesk.get_by_role("button",name="ส่งให้ผู้ดูแลตรวจ")).to_be_in_viewport()
        pg.get_by_role("button",name="ส่งให้ผู้ดูแลตรวจ").tap()
        expect(pg.get_by_role("heading",name="ส่งข้อเสนอแล้ว")).to_be_visible()
        expect(pg.get_by_text("คะแนนทักษะ: รอผู้ดูแลอนุมัติ")).to_be_visible()
        expect(pg.get_by_text("รูปแรงงาน: รอผู้ดูแลอนุมัติ")).to_be_visible()
        pg.screenshot(path=EVIDENCE/"R4-guest-confirmation.png",full_page=True)
        assert not guest_context.cookies()
        p=queue(a,"PHOTO")[0]
        imgref={"id":p["id"],"requestId":p["requestId"]}
        get(anon,"pending-photo",imgref,401);get(b,"pending-photo",imgref,404);get(a,"portrait",ref(w),404)
        assert qa.workers(a)[0]["skills"]["s01"] is None
        pa.get_by_role("button",name="ตรวจข้อเสนอประเมิน").click()
        score_row=dlg.get_by_role("listitem").filter(has_text="งานปูน")
        expect(score_row.get_by_text("ก่อนเสนอ",exact=True)).to_be_visible()
        expect(score_row.get_by_text("0 · ทำไม่ได้",exact=True).first).to_be_visible()
        dlg.get_by_role("combobox",name="งานสี",exact=False).select_option("1")
        dlg.screenshot(path=EVIDENCE/"R5-admin-score-review.png")
        dlg.get_by_role("button",name="อนุมัติคะแนนที่เลือก").click()
        expect(dlg.get_by_text("บันทึกผลตรวจแล้ว")).to_be_visible()
        assert qa.workers(a)[0]["skills"]["s01"]==0 and qa.workers(a)[0]["skills"]["s02"]==1
        get(a,"portrait",ref(w),404)
        dlg.get_by_role("button",name="คิวรูปแรงงาน").click()
        expect(dlg.get_by_role("button",name="อนุมัติรูปนี้")).to_be_disabled()
        dlg.get_by_role("button",name="เปิดรูปที่เสนอ").click()
        expect(dlg.get_by_role("img",name="รูปใหม่ที่อยู่ระหว่างตรวจ")).to_be_visible()
        expect(dlg.get_by_role("button",name="อนุมัติรูปนี้")).to_be_enabled()
        dlg.screenshot(path=EVIDENCE/"R4-admin-photo-queue.png")
        dlg.get_by_role("button",name="อนุมัติรูปนี้").click()
        expect(dlg.get_by_text("บันทึกผลตรวจแล้ว")).to_be_visible()
        img=get(a,"portrait",ref(w))
        assert img.headers["Content-Type"]=="image/jpeg" and "no-store" in img.headers["Cache-Control"]
        get(b,"portrait",ref(w),404)
        assert qa.workers(a)[0]["skills"]["s03"] is None
        still=qa.workers(a)[0]["skills"]
        assert still["s01"]==0 and still["s02"]==1
        dlg.get_by_role("button",name="ปิด",exact=True).click()
        card.get_by_role("button",name="จัดการแรงงาน "+COMP).click()
        pa.get_by_role("menuitem",name="ดูรูปและรหัสเสนอ",exact=True).click()
        dlg.get_by_role("button",name="เปิดรูปปัจจุบัน").click()
        expect(dlg.get_by_role("img",name="รูปปัจจุบันของแรงงาน")).to_be_visible()

        # Attach a replacement from the actual administrator file picker, not the guest form or a direct upload API.
        take_file(pa,dlg.get_by_role("button",name="เลือกรูปจากเครื่อง"),alt,"admin-replacement.png")
        expect(dlg.get_by_role("img",name="ตัวอย่างไฟล์แนบจากเครื่อง")).to_be_visible()
        assert queue(a,"PHOTO")==[]  # local preview never uploads.
        dlg.screenshot(path=EVIDENCE/"R5-admin-attach.png")
        dlg.get_by_role("button",name="ส่งรูปเข้าคิวตรวจ").click()
        expect(dlg.get_by_text("ส่งรูปเข้าคิวแล้ว",exact=False)).to_be_visible()
        assert get(a,"portrait",ref(w)).content==img.content
        dlg.get_by_role("button",name="ปิด",exact=True).click()
        pa.get_by_role("button",name="ตรวจข้อเสนอประเมิน").click()
        dlg.get_by_role("button",name="คิวรูปแรงงาน").click()
        expect(dlg.get_by_role("button",name="อนุมัติรูปนี้")).to_be_disabled()
        dlg.get_by_role("button",name="เปิดรูปปัจจุบันเพื่อเทียบ",exact=True).click()
        dlg.get_by_role("button",name="เปิดรูปที่เสนอ",exact=True).click()
        expect(dlg.get_by_role("img",name="รูปปัจจุบันเพื่อเปรียบเทียบ")).to_be_visible()
        expect(dlg.get_by_role("img",name="รูปใหม่ที่อยู่ระหว่างตรวจ")).to_be_visible()
        expect(dlg.get_by_role("button",name="อนุมัติรูปนี้")).to_be_enabled()
        assert dlg.get_by_role("img",name="รูปปัจจุบันเพื่อเปรียบเทียบ").evaluate("async el=>{await el.decode();return el.naturalWidth>0}")
        old_image=dlg.get_by_role("img",name="รูปปัจจุบันเพื่อเปรียบเทียบ").bounding_box()
        new_image=dlg.get_by_role("img",name="รูปใหม่ที่อยู่ระหว่างตรวจ").bounding_box()
        assert old_image["x"]<new_image["x"] and abs(old_image["y"]-new_image["y"])<15
        dlg.screenshot(path=EVIDENCE/"R5-admin-photo-compare.png")
        dlg.get_by_role("button",name="ไม่รับรูป",exact=True).click()
        expect(dlg.get_by_text("บันทึกผลตรวจแล้ว")).to_be_visible()
        assert get(a,"portrait",ref(w)).content==img.content
        dlg.get_by_role("button",name="ปิด",exact=True).click()

        # Contractor path: guest submits score only, administrator uploads a photo separately and rejects it.
        contractor_token=post(a,"issue",ref(c),201)["accessCode"]
        pg.goto(BASE+"/assess",wait_until="domcontentloaded")
        pg.get_by_label("ประเภทแรงงาน").select_option("CONTRACTOR")
        pg.get_by_label("รหัสแรงงาน",exact=True).fill(CONT)
        pg.get_by_label("รหัสจากผู้ดูแลไซต์",exact=True).fill(contractor_token)
        pg.get_by_role("button",name="ยืนยันรหัสแรงงาน").tap()
        pg.get_by_role("combobox",name="งานปูน",exact=True).select_option("2")
        pg.get_by_role("button",name="ส่งให้ผู้ดูแลตรวจ").tap()
        expect(pg.get_by_text("คะแนนทักษะ: รอผู้ดูแลอนุมัติ")).to_be_visible()
        expect(pg.get_by_text("รูปแรงงาน: รอผู้ดูแลอนุมัติ")).to_have_count(0)
        pa.get_by_role("tab",name="แรงงานผู้รับเหมา").click()
        pa.locator("article").filter(has_text=CONT).get_by_role("button",name="จัดการแรงงาน "+CONT).click()
        pa.get_by_role("menuitem",name="รูปและรหัสเสนอ",exact=True).click()
        take_file(pa,dlg.get_by_role("button",name="เลือกรูปจากเครื่อง"),alt,"admin-synthetic.png")
        dlg.get_by_role("button",name="ส่งรูปเข้าคิวตรวจ").click()
        expect(dlg.get_by_text("ส่งรูปเข้าคิวแล้ว",exact=False)).to_be_visible()
        assert queue(a,"PHOTO")[0]["source"]=="ADMIN"
        dlg.get_by_role("button",name="ปิด",exact=True).click()
        pa.get_by_role("button",name="ตรวจข้อเสนอประเมิน").click()
        dlg.get_by_role("button",name="คิวรูปแรงงาน").click()
        dlg.get_by_role("button",name="ไม่รับรูป",exact=True).click()
        expect(dlg.get_by_text("บันทึกผลตรวจแล้ว")).to_be_visible()
        get(a,"portrait",ref(c),404)
        assert len(queue(a,"SKILLS"))==1 and queue(a,"SKILLS")[0]["kind"]=="CONTRACTOR"
        dlg.get_by_role("button",name="ปิด",exact=True).click()
        contractor=pa.locator("article").filter(has_text=CONT)
        def transfer():
            contractor.get_by_role("button",name="จัดการแรงงาน "+CONT).click()
            pa.get_by_role("menuitem",name="โอนย้าย",exact=True).click()
            dlg.get_by_label("โครงการปลายทาง").select_option("site-b")
            dlg.get_by_label("เหตุผล").fill("ทดสอบโอนหลังปิดข้อเสนอ")
            dlg.get_by_role("button",name="ยืนยันสร้างใบงาน").click()
        transfer()
        expect(dlg.get_by_role("alert")).to_contain_text("มีข้อเสนอคะแนนทักษะรอตรวจ")
        dlg.screenshot(path=EVIDENCE/"R4-transfer-hold.png")
        assert not qa.get(a,"transfers",{"projectId":"site-a"})
        dlg.get_by_role("button",name="ปิด",exact=True).click()
        pa.get_by_role("button",name="ตรวจข้อเสนอประเมิน").click()
        dlg.get_by_role("button",name="ไม่รับข้อเสนอคะแนน",exact=True).click()
        expect(dlg.get_by_text("บันทึกผลตรวจแล้ว")).to_be_visible()
        dlg.get_by_role("button",name="ปิด",exact=True).click()
        transfer()
        expect(contractor.get_by_text("ระหว่างเคลื่อนย้าย",exact=True)).to_be_visible()
        order=qa.get(b,"transfers",{"projectId":"site-b"})[0]
        qa.post(b,"transfer-decide",{"transferId":order["id"],"decision":"ACCEPT"})
        assert not qa.workers(a,"site-a","CONTRACTOR")
        assert qa.workers(b,"site-b","CONTRACTOR")[0]["code"]==CONT
        new_code=post(b,"issue",ref(c),201)["accessCode"]
        assert post(anon,"preview",{"kind":"CONTRACTOR","code":CONT,"accessCode":new_code})["projectName"]=="โครงการจำลอง B"
        assert not queue(b,"PHOTO","site-b") and not queue(b,"SKILLS","site-b")
        assert not errors,errors
        br.close()
    print("PASS R5: guest 320/390px and 1440px, code wording, mobile photo shortcut, independent review, administrator attachment and side-by-side photo comparison, rejection preserves prior photo, transfer and access boundaries",flush=True)

if __name__=="__main__":
    assert os.environ.get("SITETALENT_OPS_TEST_MODE")=="memory" and BASE.startswith("http://127.0.0.1:")
    browser(*setup())
