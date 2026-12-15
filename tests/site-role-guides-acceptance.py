"""Synthetic R6 browser check: role-specific HTML, inline screenshots, and browser-generated PDFs."""
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright,expect
import fitz

assert os.environ.get("SITETALENT_OPS_TEST_MODE")=="memory","Use synthetic environment"
PORT=int(os.environ.get("SITETALENT_TEST_PORT","4210"))
BASE=f"http://127.0.0.1:{PORT}"

def visible_role(p,heading):
    expect(p.get_by_role("heading",name=heading,exact=True)).to_be_visible()
    expect(p.get_by_role("navigation",name="สารบัญคู่มือ")).to_be_visible()
    assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")

def verify_pdf(page,role,expected,folder,render=False):
    button=page.get_by_role("button",name="บันทึกเป็น PDF",exact=True)
    expect(button).to_be_visible()
    button.click()
    page.wait_for_function("window.__guidePrintCount===1",timeout=18000)
    assert page.evaluate("window.__guidePrintImages")==expected
    expect(button).to_be_enabled()
    assert page.get_by_role("link",name="ดาวน์โหลดคู่มือ PDF",exact=True).count()==0
    assert page.request.get(BASE+"/site-guide/"+role.lower()+".pdf").status==404
    if render:
        dest=Path(folder)/f"R6-{role}-HTML-rendered.pdf"
        page.emulate_media(media="print")
        expect(page.get_by_role("navigation",name="การเดินทาง")).to_be_hidden()
        expect(button).to_be_hidden()
        page.pdf(path=str(dest),format="A4",print_background=True,prefer_css_page_size=True)
        page.emulate_media(media="screen")
        with fitz.open(dest) as pdf:
            assert sum(len(p.get_image_info()) for p in pdf)==expected
            assert all(len(p.get_text().strip())>70 for p in pdf)
            text="\n".join(p.get_text() for p in pdf)
            cleaned="".join(text.split())
            assert "บันทึกเป็นPDF" not in cleaned
            if os.environ.get("SITE_GUIDE_PDF_PROOF_DIR"):
                Path(os.environ["SITE_GUIDE_PDF_PROOF_DIR"]).mkdir(exist_ok=True,parents=True)
                proof=Path(os.environ["SITE_GUIDE_PDF_PROOF_DIR"])
                (proof/dest.name).write_bytes(dest.read_bytes())
                for i in [0,len(pdf)-1]:
                    pdf[i].get_pixmap(matrix=fitz.Matrix(.67,.67)).save(proof/f"{role}-{i+1}.png")

with sync_playwright() as p,TemporaryDirectory() as files:
    br=p.chromium.launch(executable_path=os.environ["CHROME_EXEC"],args=["--no-sandbox","--disable-dev-shm-usage"])
    for width in (320,390,1440):
        c=br.new_context(viewport={"width":width,"height":900})
        c.add_init_script("""window.print=()=>{window.__guidePrintCount=(window.__guidePrintCount??0)+1;
          window.__guidePrintImages=[...document.querySelectorAll("main[data-guide-print] img")].filter(i=>i.complete&&i.naturalWidth>0).length;}""")
        c.route("**/*",lambda r:r.continue_() if r.request.url.startswith(BASE+"/") else r.abort())
        a=c.new_page()
        a.goto(BASE+"/login",wait_until="domcontentloaded")
        assert a.evaluate("document.documentElement.scrollWidth <= innerWidth")
        expect(a.get_by_role("link",name="คู่มือสำหรับผู้เสนอประเมิน")).to_have_count(0)
        a.get_by_role("link",name="คู่มือสำหรับผู้ดูแล",exact=True).click()
        visible_role(a,"คู่มือสำหรับผู้ดูแล")
        expect(a.get_by_role("heading",name="บัญชีและสิทธิ์",level=2,exact=True)).to_be_visible()
        expect(a.get_by_role("heading",name="ผู้เสนอ: เริ่มจากรหัสพนักงาน",exact=True)).to_have_count(0)
        assert a.locator("figure img").count()==132
        first=a.locator("figure img").first
        first.scroll_into_view_if_needed()
        assert first.evaluate("async img => {await img.decode();return img.naturalWidth>20}")
        verify_pdf(a,"Admin",132,files,render=width==1440 and os.environ.get("GUIDE_PRINT_FULL_CHECK")=="1")
        a.get_by_role("link",name="กลับหน้าเข้าสู่ระบบ",exact=True).click()
        expect(a.get_by_role("heading",name="เข้าสู่ระบบ",exact=True)).to_be_visible()
        a.goto(BASE+"/assess",wait_until="domcontentloaded")
        expect(a.get_by_role("link",name="คู่มือสำหรับผู้ดูแล")).to_have_count(0)
        assert a.evaluate("document.documentElement.scrollWidth <= innerWidth")
        field=a.get_by_label("รหัสแรงงานที่ถูกประเมิน",exact=True) if a.get_by_label("รหัสแรงงานที่ถูกประเมิน",exact=True).count() else a.get_by_label("รหัสแรงงาน",exact=True)
        field.fill("SYNTHETIC-01")
        with a.expect_popup() as popup:
            a.get_by_role("link",name="คู่มือสำหรับผู้เสนอประเมิน",exact=False).click()
        r=popup.value
        visible_role(r,"คู่มือสำหรับผู้เสนอประเมิน")
        expect(r.get_by_role("heading",name="ค้นหาผู้ถูกประเมินหลังเข้าสู่ระบบ",exact=True)).to_be_visible()
        expect(r.get_by_role("heading",name="ผู้ดูแล: ตรวจรูปแยกจากคะแนน",exact=True)).to_have_count(0)
        expect(r.get_by_role("heading",name="บัญชีและสิทธิ์",level=2,exact=True)).to_have_count(0)
        expect(r.get_by_role("heading",name="ให้คะแนนและส่งรูป",level=2,exact=True)).to_be_visible()
        assert r.locator("figure img").count()==10
        verify_pdf(r,"Assessor",10,files,render=width==1440 and os.environ.get("GUIDE_PRINT_FULL_CHECK")=="1")
        r.close()
        expect(field).to_have_value("SYNTHETIC-01")
        assert a.url==BASE+"/assess"
        c.close()
    broken=br.new_context(viewport={"width":390,"height":844})
    broken.add_init_script("window.print=()=>{window.__guidePrintCount=1}")
    broken.route("**/site-guide/assets/*.jpg",lambda r:r.abort())
    q=broken.new_page()
    q.goto(BASE+"/guide/assessor",wait_until="domcontentloaded")
    q.get_by_role("button",name="บันทึกเป็น PDF",exact=True).click()
    expect(q.get_by_text("ยังเตรียมหน้าพิมพ์ไม่สำเร็จ กรุณารีเฟรชแล้วลองใหม่",exact=True)).to_be_visible()
    assert q.evaluate("window.__guidePrintCount===undefined")
    broken.close()
    br.close()
print("PASS R6 role-specific HTML, native print preparation, broken-image guard and assessment draft preservation at 320/390/1440.")
