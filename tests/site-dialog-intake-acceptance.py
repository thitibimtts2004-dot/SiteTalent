"""Common modal and roster intake browser acceptance, synthetic accounts only."""
import os
from importlib import import_module
from io import BytesIO
from pathlib import Path
from openpyxl import load_workbook
from playwright.sync_api import sync_playwright, expect

qa=import_module("site-operations-acceptance")
assert os.environ.get("SITETALENT_OPS_TEST_MODE")=="memory"
assert not os.environ.get("GOOGLE_APPLICATION_CREDENTIALS") and not os.environ.get("FIREBASE_SERVICE_ACCOUNT_PATH")
assert qa.BASE.startswith("http://127.0.0.1:")
a=qa.session()
qa.login(a,qa.ADMIN)
qa.identity(a,"project-save",dict(id="qa-modal-a",name="ไซต์ตัวอย่าง A",active="yes"),"/accounts")
qa.identity(a,"project-save",dict(id="qa-modal-b",name="ไซต์ตัวอย่าง B",active="yes"),"/accounts")
fixture=qa.workbook(a,"COMPANY",[("QA-DIALOG-01","แรงงานจำลอง","ช่างทดสอบ")])
evidence=os.environ.get("QA_DIALOG_IMAGES")

def capture(page,target,name):
    if not evidence:
        return
    from PIL import Image,ImageDraw
    path=Path(evidence)
    path.mkdir(exist_ok=True,parents=True)
    target.scroll_into_view_if_needed()
    pos=target.bounding_box()
    assert pos
    page.evaluate("document.fonts.ready")
    img=Image.open(BytesIO(page.screenshot(animations="disabled"))).convert("RGB")
    x,y,w,h=(int(pos[k]) for k in ("x","y","width","height"))
    ImageDraw.Draw(img).rounded_rectangle((max(0,x-3),max(0,y-3),min(img.width-1,x+w+3),min(img.height-1,y+h+3)),radius=8,outline=(196,26,47),width=3)
    # Keep controls and the associated body readable in the guide.
    img=img.crop((0,0,img.width,min(img.height,max(460,y+h+160))))
    img.save(path/name,"JPEG",quality=85,optimize=True)

with sync_playwright() as p:
    br=p.chromium.launch(executable_path=os.environ["CHROME_EXEC"],args=["--no-sandbox","--disable-dev-shm-usage"])
    for width in (390,1440):
        cx=br.new_context(viewport={"width":width,"height":850},is_mobile=width<500,has_touch=width<500,accept_downloads=True)
        cx.route("**/*",lambda r:r.continue_() if r.request.url.startswith(qa.BASE+"/") else r.abort())
        page=cx.new_page();page.goto(qa.BASE+"/login")
        page.get_by_label("อีเมล",exact=True).fill(qa.ADMIN)
        page.get_by_label("รหัสผ่าน",exact=True).fill(qa.PASSWORD)
        page.get_by_role("button",name="เข้าสู่ระบบ",exact=True).click()
        trigger=page.locator("summary").get_by_text("เพิ่มรายชื่อ",exact=True)
        expect(trigger).to_be_visible()
        expect(page.get_by_role("link",name="ดาวน์โหลดเทมเพลต Excel",exact=True)).to_have_count(0)
        trigger.click()
        single=page.get_by_role("button",name="เพิ่มทีละรายชื่อ",exact=True)
        excel=page.get_by_role("button",name="นำเข้าจาก Excel",exact=True)
        expect(single).to_be_visible()
        expect(excel).to_be_visible()
        if width==390:capture(page,excel,"r9-intake-options.jpg")
        single.click()
        d=page.get_by_role("dialog",name="เพิ่มแรงงานรายคน")
        expect(d).to_be_visible()
        expect(d.locator("header").get_by_role("button",name="ปิด",exact=True)).to_be_visible()
        assert d.get_attribute("data-app-dialog") is not None
        if width==390:capture(page,d.get_by_role("button",name="ปิด",exact=True),"r9-dialog-close.jpg")
        page.keyboard.press("Escape")
        expect(d).to_have_count(0)
        expect(trigger).to_be_focused()
        trigger.click();excel.click()
        d=page.get_by_role("dialog",name="นำเข้ารายชื่อจาก Excel")
        expect(d).to_be_visible()
        link=d.get_by_role("link",name="ดาวน์โหลดเทมเพลต Excel")
        chooser=d.get_by_role("button",name="เลือกไฟล์ Excel")
        expect(link).to_be_visible();expect(chooser).to_be_visible()
        if width==1440:capture(page,link,"r9-excel-template.jpg")
        with page.expect_download() as request:
            link.click()
        wb=load_workbook(BytesIO(request.value.path().read_bytes()),read_only=True)
        assert "รายชื่อบริษัท" in wb.sheetnames
        wb.close()
        with page.expect_file_chooser() as chosen:
            chooser.click()
        chosen.value.set_files({"name":"qa-dialog.xlsx","mimeType":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","buffer":fixture})
        expect(d.get_by_role("status")).to_contain_text("qa-dialog.xlsx")
        d.get_by_role("button",name="ตรวจตัวอย่าง").click()
        expect(d.get_by_text("QA-DIALOG-01",exact=False)).to_be_visible()
        d.get_by_role("button",name="ปิด",exact=True).click()
        expect(d).to_have_count(0)
        expect(trigger).to_be_focused()
        # Group and automatic logout use the same primitive, not a second style.
        page.get_by_role("button",name="โอนย้ายแบบกลุ่ม",exact=True).click()
        group=page.get_by_role("dialog",name="โอนย้ายแบบกลุ่ม")
        assert group.get_attribute("data-app-dialog") is not None
        group.get_by_role("button",name="ปิด",exact=True).click()
        expect(group).to_have_count(0)
        cx.clear_cookies()
        page.goto(qa.BASE+"/login?reason=session-idle")
        idle=page.get_by_role("alertdialog",name="ออกจากระบบอัตโนมัติ")
        expect(idle.get_by_role("button",name="ตกลง",exact=True)).to_be_focused()
        assert idle.get_attribute("data-app-dialog") is not None
        idle.get_by_role("button",name="ปิด",exact=True).click()
        expect(idle).to_have_count(0)
        expect(page.get_by_label("อีเมล",exact=True)).to_be_focused()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        cx.close()
        print(f"PASS {width}px: one add dropdown, workbook download/pick/preview, shared sticky header + X, Escape/focus, group and idle dialogs")
    br.close()
