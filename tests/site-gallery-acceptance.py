"""R6 Chromium smoke. Only use a loopback server seeded with synthetic records."""
import os
from playwright.sync_api import sync_playwright, expect
from importlib import import_module

gallery = import_module("site-assessment-acceptance")
qa = gallery.qa
BASE = gallery.BASE

def photos(n, shade):
    return [("photo",(f"synthetic-{i}.png",gallery.image((shade,50+i*24,175)),"image/png")) for i in range(n)]

def pick(page, name, files):
    with page.expect_file_chooser() as chooser:
        page.get_by_role("button",name=name,exact=True).click()
    chooser.value.set_files([{"name":v[0],"mimeType":v[2],"buffer":v[1]} for _,v in files])

def request(worker, anon, files, scores="{}", code=None, expected=202):
    return gallery.post(anon,"submit-by-code",{"code":code or worker["code"],"proposerEmployeeCode":"PROPOSER-QA","skills":scores},expected,files)

def step(page,code):
    page.goto(BASE+"/assess",wait_until="domcontentloaded")
    expect(page.get_by_label("รหัสแรงงานที่ถูกประเมิน",exact=True)).to_be_visible()
    expect(page.get_by_label("รหัสจากผู้ดูแลไซต์",exact=True)).to_have_count(0)
    page.get_by_label("รหัสแรงงานที่ถูกประเมิน",exact=True).fill(code)
    page.get_by_label("รหัสพนักงานผู้เสนอ",exact=True).fill("PROPOSER-QA")
    page.get_by_role("button",name="ไปที่แบบเสนอ",exact=True).click()

def has_image(locator):
    expect(locator).to_be_visible()
    assert locator.evaluate("async el => {await el.decode(); return el.naturalWidth > 0;}")

def main():
    a,b,w,c=gallery.setup()
    anon=qa.session()
    ref=gallery.ref(w)
    assert gallery.post(anon,"pick-by-code",{"code":w["code"]})=={"worker":None}
    assert gallery.post(b,"pick-by-code",{"code":w["code"]})=={"worker":None}
    wrong=request(w,anon,photos(1,30),code="NOT-IN-REGISTRY")
    assert wrong=={"received":True}
    assert not gallery.queue(a,"PHOTO")
    request(w,anon,photos(4,40),expected=400)
    assert not gallery.queue(a,"PHOTO")
    gallery.get(anon,"gallery",ref,401)
    gallery.EVIDENCE.mkdir(exist_ok=True)
    with sync_playwright() as pw:
        br=pw.chromium.launch(executable_path=os.environ["CHROME_EXEC"],args=["--no-sandbox","--disable-dev-shm-usage"])
        guest=br.new_context(viewport={"width":390,"height":844},is_mobile=True,has_touch=True)
        admin=br.new_context(viewport={"width":1280,"height":900})
        for cx in (guest,admin):
            cx.route("**/*",lambda r:r.continue_() if r.request.url.startswith(BASE+"/") else r.abort())
        pg,pa=guest.new_page(),admin.new_page()
        errors=[]
        for page in (pg,pa):page.on("pageerror",lambda e:errors.append(str(e)))
        step(pg,w["code"])
        expect(pg.get_by_role("img",name="ไอคอนแรงงาน")).to_be_visible()
        assert w["name"] not in pg.locator("body").inner_text() and not guest.cookies()
        expect(pg.get_by_text("บริษัทที่สังกัด:",exact=True)).to_have_count(0)
        pick(pg,"เลือกรูป",photos(4,80))
        expect(pg.get_by_text("แนบได้ไม่เกิน 3 รูปต่อครั้ง",exact=True)).to_be_visible()
        pick(pg,"เลือกรูป",photos(3,80))
        expect(pg.get_by_text("3/3 รูป",exact=True)).to_be_visible()
        assert len(pg.get_by_role("img",name="ตัวอย่างไฟล์แนบรูปที่",exact=False).all())==3
        for width in (320,390):
            pg.set_viewport_size({"width":width,"height":844})
            assert pg.evaluate("document.documentElement.scrollWidth <= innerWidth")
        assert not gallery.queue(a,"PHOTO")
        pg.screenshot(path=gallery.EVIDENCE/"R6-guest-three-photos.png",full_page=False)
        pg.get_by_role("combobox",name="งานปูน",exact=True).select_option("0")
        pg.get_by_role("button",name="ส่งให้ผู้ดูแลตรวจ").click()
        expect(pg.get_by_role("heading",name="ส่งคำขอแล้ว")).to_be_visible()
        assert gallery.get(a,"gallery",ref).json()["ids"]==[]
        pic=gallery.queue(a,"PHOTO")[0]
        assert pic["photoCount"]==3 and pic["unverified"]
        gallery.get(b,"pending-photo",{"id":pic["id"],"requestId":pic["requestId"],"index":2},404)
        pa.goto(BASE+"/login",wait_until="domcontentloaded")
        gallery.entry(pa,gallery.GOOD_A,qa.PASSWORD)
        pa.get_by_role("button",name="ตรวจข้อเสนอประเมิน").click()
        modal=pa.get_by_role("dialog")
        modal.get_by_role("button",name="คิวรูปแรงงาน").click()
        submit=modal.get_by_role("button",name="อนุมัติชุดรูปที่เลือก")
        expect(submit).to_be_disabled()
        modal.get_by_role("button",name="เปิดรูปที่เสนอ").click()
        for i in (1,2,3):
            has_image(modal.get_by_role("img",name=f"รูปใหม่ที่อยู่ระหว่างตรวจ {i}",exact=True))
        expect(submit).to_be_enabled()
        submit.click()
        expect(modal.get_by_text("บันทึกผลตรวจแล้ว")).to_be_visible()
        assert len(gallery.get(a,"gallery",ref).json()["ids"])==3
        assert gallery.queue(a,"SKILLS")[0]["skills"]["s01"]==0 and qa.workers(a)[0]["skills"]["s01"] is None

        # The same proposal screen shows a real image only to an authorized site user.
        step(pa,w["code"])
        has_image(pa.get_by_role("img",name="รูปแรงงานที่อนุมัติแล้ว"))
        expect(pa.get_by_role("heading",name=w["name"])).to_be_visible()
        expect(pa.get_by_text("บริษัทที่สังกัด:",exact=True)).to_be_visible()
        expect(pa.get_by_text("บริษัท ที.ที.เอส. เอ็นจิเนียริ่ง (2004) จำกัด",exact=True)).to_be_visible()
        assert gallery.post(a,"pick-by-code",{"code":w["code"]})["worker"]["companyName"]=="บริษัท ที.ที.เอส. เอ็นจิเนียริ่ง (2004) จำกัด"
        assert pa.evaluate("document.documentElement.scrollWidth <= innerWidth")
        step(pa,c["code"])
        expect(pa.get_by_role("img",name="ไอคอนแรงงาน")).to_be_visible()
        expect(pa.get_by_text(c["contractor"],exact=True)).to_be_visible()
        assert gallery.post(a,"pick-by-code",{"code":c["code"]})["worker"]["companyName"]==c["contractor"]
        assert gallery.post(b,"pick-by-code",{"code":c["code"]})=={"worker":None}
        assert gallery.post(anon,"pick-by-code",{"code":c["code"]})=={"worker":None}
        for width in (320,390,1280):
            pa.set_viewport_size({"width":width,"height":900})
            assert pa.evaluate("document.documentElement.scrollWidth <= innerWidth")
            expect(pa.get_by_text(c["contractor"],exact=True)).to_be_visible()
        pa.screenshot(path=gallery.EVIDENCE/"R6-affiliation-admin.png")
        step(pg,w["code"])
        expect(pg.get_by_role("img",name="ไอคอนแรงงาน")).to_be_visible()
        expect(pg.get_by_role("img",name="รูปแรงงานที่อนุมัติแล้ว")).to_have_count(0)
        assert gallery.post(anon,"pick-by-code",{"code":w["code"]})=={"worker":None}
        gallery.get(b,"portrait",ref,404);gallery.get(anon,"portrait",ref,401)

        # Fill the private gallery to ten; a real administrator chooses what to retain in Chromium.
        for n in (3,3,1):
            gallery.post(a,"admin-photo",ref,201,photos(n,105+n))
            entry=gallery.queue(a,"PHOTO")[0]
            gallery.post(a,"decide",{"id":entry["id"],"requestId":entry["requestId"],"decision":"APPROVE"})
        old=gallery.get(a,"gallery",ref).json()
        assert len(old["ids"])==10
        gallery.post(a,"admin-photo",ref,201,photos(3,160))
        overflow=gallery.queue(a,"PHOTO")[0]
        gallery.post(a,"decide",{"id":overflow["id"],"requestId":overflow["requestId"],"decision":"APPROVE"},409)
        assert gallery.get(a,"gallery",ref).json()==old
        pa.goto(BASE+"/operations",wait_until="domcontentloaded")
        pa.get_by_role("button",name="ตรวจข้อเสนอประเมิน").click()
        modal.get_by_role("button",name="คิวรูปแรงงาน").click()
        modal.get_by_role("button",name="เปิดรูปที่เสนอ").click()
        expect(submit).to_be_disabled()
        expect(modal.get_by_role("checkbox",name="เก็บรูปใหม่ 1",exact=True)).to_be_disabled()
        modal.get_by_role("button",name="เปิดรูปปัจจุบันเพื่อเทียบ").click()
        modal.get_by_role("checkbox",name="เก็บรูปในคลัง 1",exact=True).uncheck()
        modal.get_by_role("checkbox",name="เก็บรูปใหม่ 1",exact=True).check()
        modal.get_by_role("combobox",name="รูปหลักที่แสดงในทะเบียน").select_option(label="รูปใหม่ 1")
        expect(submit).to_be_enabled()
        modal.get_by_text("เลือกเก็บ 10/10 รูป",exact=False).scroll_into_view_if_needed()
        modal.screenshot(path=gallery.EVIDENCE/"R6-admin-select-ten.png")
        submit.click()
        expect(modal.get_by_text("บันทึกผลตรวจแล้ว")).to_be_visible()
        now=gallery.get(a,"gallery",ref).json()
        assert len(now["ids"])==10 and now["coverId"]==overflow["requestId"]
        assert old["ids"][0] not in now["ids"]
        gallery.get(a,"portrait",{**ref,"photoId":old["ids"][0]},404)
        assert gallery.queue(a,"SKILLS")[0]["skills"]["s01"]==0
        assert errors==[],errors
        br.close()
    print("R6 Chromium/API passed: one-code entry, 3 photos, separate queues, album 10, explicit replacement, private views (320/390/1280).")

if __name__=="__main__":
    assert os.environ.get("SITETALENT_OPS_TEST_MODE")=="memory" and BASE.startswith("http://127.0.0.1:")
    main()
