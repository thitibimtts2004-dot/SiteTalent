"""Synthetic browser acceptance. Use only an isolated memory fixture (see fixture setup)."""
import os
from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile
from playwright.sync_api import sync_playwright, expect

assert os.environ.get("SITETALENT_OPS_TEST_MODE") == "memory"
base = "http://127.0.0.1:" + os.environ.get("SITETALENT_TEST_PORT", "4214")
password = os.environ["SITETALENT_BOOTSTRAP_PASSWORD"]
evidence = Path(os.environ["QA_OUT"]) if os.environ.get("QA_OUT") else None
if evidence: evidence.mkdir(parents=True,exist_ok=True)

with sync_playwright() as pw:
    def api():
        return pw.request.new_context(base_url=base, extra_http_headers={"Origin":base})
    def send(ctx, action, body):
        r = ctx.post("/api/identity/"+action, form=body, max_redirects=0, timeout=60000)
        assert r.status == 303 and "error=" not in r.headers["location"], (action, r.status, r.headers.get("location"))
    root, site, anon = api(), api(), api()
    assert anon.get("/?site=ไซต์ทดสอบ%20B", max_redirects=0, timeout=60000).headers["location"].endswith("/login")
    send(root,"login",dict(email="qa-root@example.invalid",password=password))
    for id, label, alias in [
        ("summary-a","โครงการทดสอบเหนือ","ไซต์ทดสอบ A"),
        ("summary-b","โครงการทดสอบใต้","ไซต์ทดสอบ B"),
        ("summary-c","โครงการยังไม่เชื่อม",""),
    ]:
        send(root,"project-save",dict(id=id,name=label,legacySiteName=alias,active="yes"))
    email = "qa-summary-a@example.invalid"
    send(site,"register",dict(email=email,displayName="ผู้ดูแลสมมติ",projectId="summary-a",password=password,confirmPassword=password))
    send(root,"user-save",dict(userId=sha256(email.encode()).hexdigest(),status="ACTIVE",projectIds="summary-a"))
    send(site,"login",dict(email=email,password=password))
    assert site.get("/api/workforce/roster?projectId=summary-b&kind=COMPANY").status == 403
    for headers in ({}, {"RSC":"1"}):
        response=site.get("/?site=ไซต์ทดสอบ%20B",headers=headers,timeout=60000)
        assert response.ok, response.status
        payload=response.text()
        assert "QA-001" in payload and "QA-003" not in payload and "PRIVATE-B-WORKER" not in payload
    browser=pw.chromium.launch(executable_path=os.environ["CHROME_EXEC"],args=["--no-sandbox","--disable-dev-shm-usage"])
    for width in (390, 1440):
        ctx=browser.new_context(viewport={"width":width,"height":900},is_mobile=width<500,has_touch=width<500,storage_state=site.storage_state(),accept_downloads=True)
        ctx.route("**/*",lambda route: route.continue_() if route.request.url.startswith(base+"/") else route.abort())
        page=ctx.new_page()
        page.goto(base+"/")
        summary=page.get_by_role("region",name="ภาพรวมโครงการ")
        selector=summary.get_by_label("โครงการก่อสร้าง")
        expect(selector.locator("option:checked")).to_have_text("ทุกโครงการ")
        expect(summary.get_by_text("โครงการทดสอบใต้",exact=True).last).to_be_visible()
        selector.select_option("summary-b")
        expect(summary.get_by_text("6 คน",exact=True)).to_be_visible()
        expect(summary.get_by_role("heading",name="โครงการทดสอบเหนือ")).to_have_count(0)
        expect(page.get_by_text("PRIVATE-B-WORKER",exact=False)).to_have_count(0)
        selector.select_option("summary-a")
        expect(summary.get_by_text("ไม่แสดงตัวเลข เพราะโครงการนี้มีข้อมูลแรงงานน้อยกว่า 5 คน")).to_be_visible()
        selector.select_option("summary-c")
        expect(summary.get_by_text("โครงการนี้ยังไม่ได้เชื่อม",exact=False)).to_be_visible()
        selector.select_option("summary-b")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        if evidence: page.screenshot(path=evidence/f"project-overview-{width}.png")
        if width == 1440:
            with page.expect_download() as result:
                page.get_by_role("button",name="Export Excel").click()
            with ZipFile(result.value.path()) as workbook:
                content=b"".join(workbook.read(name) for name in workbook.namelist() if name.endswith(".xml"))
                assert b"QA-001" in content and b"QA-003" not in content and b"PRIVATE-B-WORKER" not in content
            page.goto(base+"/operations")
            expect(page.get_by_label("โครงการก่อสร้าง").locator("option")).to_have_count(1)
            expect(page.get_by_label("โครงการก่อสร้าง").locator("option:checked")).to_have_text("โครงการทดสอบเหนือ")
        ctx.close()
        print(f"PASS {width}: all projects default, cross-site summary only, small cohort protected, unmapped message, no overflow")
    browser.close()
print("PASS guest redirect; forged project parameter in HTML/RSC, XLSX and roster remain scoped")
