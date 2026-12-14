"""Browser checks for the redesigned login. Start an isolated synthetic server first."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import os, time, tempfile
from urllib.request import urlopen
base=os.environ.get("QA_URL","http://127.0.0.1:4193")
from urllib.parse import urlsplit
assert urlsplit(base).scheme == "http" and urlsplit(base).hostname == "127.0.0.1"
assert not os.environ.get("FIREBASE_SERVICE_ACCOUNT_PATH") and not os.environ.get("GOOGLE_APPLICATION_CREDENTIALS")
out=Path(os.environ.get("QA_OUT", str(Path(tempfile.gettempdir()) / "sitetalent-login-qa")))
out.mkdir(parents=True,exist_ok=True)
for i in range(80):
    try:
        with urlopen(base+"/login",timeout=1) as response:
            if response.status==200: break
    except OSError:
        pass
    time.sleep(.15)
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ["CHROME_EXEC"],headless=True,args=["--no-sandbox"])
    for w,h in [(320,660),(390,844),(768,1024),(1024,768),(1440,900)]:
        c=browser.new_context(viewport={"width":w,"height":h},device_scale_factor=1,has_touch=w<=390,is_mobile=w<=390)
        page=c.new_page()
        errors=[]
        page.on("pageerror", lambda msg: errors.append(str(msg)))
        page.goto(base+"/login",wait_until="domcontentloaded")
        expect(page.get_by_role("heading",name="เข้าสู่ระบบ",exact=True)).to_be_visible()
        email=page.get_by_label("อีเมล",exact=True)
        pw=page.get_by_label("รหัสผ่าน",exact=True)
        button=page.get_by_role("button",name="เข้าสู่ระบบ",exact=True)
        expect(email).to_have_attribute("autocomplete","username")
        expect(pw).to_have_attribute("autocomplete","current-password")
        expect(pw).to_have_attribute("type","password")
        expect(button).to_be_in_viewport()
        expect(page.get_by_role("link",name="ลงทะเบียน",exact=True)).to_be_visible()
        assert page.evaluate("document.documentElement.scrollWidth === window.innerWidth"), "horizontal overflow"
        assert button.bounding_box()["height"] >= 44
        brand=page.get_by_text("สำหรับทีมงานประจำไซต์และส่วนกลาง",exact=True)
        assert brand.is_visible() == (w>=1024), "wrong desktop/mobile split"
        if w in (390,1440):
            page.evaluate("document.fonts.ready")
            page.screenshot(path=str(out/f"SiteTalent-Login-{'Mobile' if w<500 else 'PC'}.png"),animations="disabled",full_page=True)
        page.keyboard.press("Tab")
        expect(email).to_be_focused()
        page.keyboard.press("Tab")
        expect(pw).to_be_focused()
        page.keyboard.press("Tab")
        expect(button).to_be_focused()
        assert not errors, errors
        print(f"PASS {w}x{h}: no side scroll, visible submit, >=44px target, keyboard order, password managers, responsive brand")
        c.close()
    page=browser.new_page(viewport={"width":1440,"height":850})
    page.goto(base+"/login?notice=%E0%B8%AD%E0%B8%AD%E0%B8%81%E0%B8%88%E0%B8%B2%E0%B8%81%E0%B8%A3%E0%B8%B0%E0%B8%9A%E0%B8%9A")
    expect(page.get_by_role("status")).to_contain_text("ออกจากระบบ")
    print("PASS login notice is accessible")
    browser.close()
