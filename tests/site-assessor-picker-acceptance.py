"""Run only against the local credential-free in-memory SiteTalent server."""
import importlib.util
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

loader=importlib.util.spec_from_file_location("assessment_qa",Path(__file__).with_name("site-assessment-acceptance.py"))
assessment=importlib.util.module_from_spec(loader)
loader.loader.exec_module(assessment)

a,b,w,c=assessment.setup()
base=assessment.BASE
qa=assessment.qa
qa.add(b,"PICKER-PRIVATE",project="site-b")
assessment.post(qa.session(),"search-workers",dict(projectId="site-a",query=""),401)
assessment.post(a,"search-workers",dict(projectId="site-b",query=""),403)
assert assessment.post(a,"search-workers",dict(projectId="site-a",query="",kind="COMPANY"))["workers"][0]["kind"]=="COMPANY"

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ["CHROME_EXEC"],args=["--no-sandbox","--disable-dev-shm-usage"])
    guest=browser.new_context(viewport={"width":320,"height":740})
    guest.route("**/*",lambda r:r.continue_() if r.request.url.startswith(base+"/") else r.abort())
    page=guest.new_page()
    page.goto(base+"/assess")
    expect(page.get_by_role("link",name="เข้าสู่ระบบเพื่อค้นหาแรงงาน")).to_be_visible()
    expect(page.get_by_role("button",name="ค้นหาแรงงาน",exact=True)).to_have_count(0)
    assert w["name"] not in page.locator("body").inner_text()
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    for width in (320,1440):
        context=browser.new_context(viewport={"width":width,"height":850})
        context.route("**/*",lambda r:r.continue_() if r.request.url.startswith(base+"/") else r.abort())
        panel=context.new_page()
        panel.goto(base+"/login")
        assessment.entry(panel,assessment.GOOD_A,qa.PASSWORD)
        panel.goto(base+"/assess")
        open_search=panel.get_by_role("button",name="ค้นหาแรงงาน",exact=True)
        open_search.click()
        popup=panel.get_by_role("dialog",name="ค้นหาแรงงานที่ถูกประเมิน")
        expect(popup.get_by_role("button",name="ปิด",exact=True)).to_be_visible()
        expect(popup.get_by_label("โครงการก่อสร้าง").locator("option")).to_have_count(1)
        popup.get_by_label("ประเภทแรงงาน").select_option("CONTRACTOR")
        popup.get_by_label("บริษัท / ผู้รับเหมา").fill("จำลอง")
        popup.get_by_label("ชื่อหรือรหัสแรงงาน").fill("ทดสอบ")
        popup.get_by_role("button",name="ค้นหา",exact=True).click()
        card=popup.locator("article")
        expect(card).to_have_count(1)
        expect(card.get_by_text(c["name"],exact=True)).to_be_visible()
        expect(card.get_by_text("ช่างประจำโครงการ",exact=True)).to_be_visible()
        expect(card.get_by_text("โครงการจำลอง A",exact=True)).to_be_visible()
        expect(card.get_by_role("img",name="ไอคอนแรงงาน")).to_be_visible()
        assert popup.evaluate("node => node.scrollWidth <= node.clientWidth")
        assert panel.evaluate("document.documentElement.scrollWidth<=innerWidth")
        card.get_by_role("button",name=f"เลือก {c['name']} รหัส {c['code']}").click()
        expect(popup).to_have_count(0)
        expect(panel.get_by_label("รหัสแรงงานที่ถูกประเมิน",exact=True)).to_have_value(c["code"])
        expect(open_search).to_be_focused()
        open_search.click()
        panel.keyboard.press("Escape")
        expect(open_search).to_be_focused()
        context.close()
    browser.close()
print("PASS: guest help, no guest/cross-site search, signed-in filters and card selection, focus, 320/1440 px")
