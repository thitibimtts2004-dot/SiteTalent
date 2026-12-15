"""Authenticated shell navigation on an isolated synthetic server."""
import os
from pathlib import Path
from urllib.parse import urlencode
from playwright.sync_api import expect, sync_playwright

assert os.environ.get("SITETALENT_OPS_TEST_MODE")=="memory"
assert not os.environ.get("GOOGLE_APPLICATION_CREDENTIALS") and not os.environ.get("FIREBASE_SERVICE_ACCOUNT_PATH")
base=f"http://127.0.0.1:{int(os.environ['SITETALENT_TEST_PORT'])}"
root="qa-root@example.invalid"
site="qa-site@example.invalid"
password="QaOnly-Locally-2026!"
nav_name="เมนูหลัก"
routes={"/":"ภาพรวม","/operations":"จัดการแรงงาน","/accounts":"ผู้ใช้และโครงการ","/account":"บัญชีของฉัน"}

def illustrate(page, target, filename, *, tight=False):
    output=os.environ.get("QA_WORKSPACE_IMAGES")
    if not output:
        return
    from io import BytesIO
    from PIL import Image, ImageDraw
    target.scroll_into_view_if_needed()
    box=target.bounding_box()
    assert box, filename
    page.evaluate("document.fonts.ready")
    bitmap=Image.open(BytesIO(page.screenshot(animations="disabled"))).convert("RGB")
    draw=ImageDraw.Draw(bitmap)
    x,y,w,h=(int(box[k]) for k in ("x","y","width","height"))
    # Draw around the control, with no opaque label covering the UI.
    border=(max(0,x-3),max(0,y-3),min(bitmap.width-1,x+w+3),min(bitmap.height-1,y+h+3))
    draw.rounded_rectangle(border,radius=7,outline=(207,33,48),width=3)
    if tight:
        right=min(bitmap.width, max(x+w+30, int(bitmap.width*.57)))
        bottom=min(bitmap.height, max(y+h+60, int(bitmap.height*.47)))
        bitmap=bitmap.crop((0,0,right,bottom))
    out=Path(output)
    out.mkdir(parents=True,exist_ok=True)
    bitmap.save(out/filename,"JPEG",quality=84,optimize=True)


with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ["CHROME_EXEC"],headless=True,args=["--no-sandbox"])
    admin=browser.new_context(viewport={"width":1440,"height":900})
    def post(context,action,data):
        return context.request.post(base+"/api/identity/"+action,data=urlencode(data,doseq=True),
            headers={"Origin":base,"Content-Type":"application/x-www-form-urlencoded"},max_redirects=0)
    def login(context,email):
        res=post(context,"login",{"email":email,"password":password})
        assert res.status==303 and res.headers["location"]==base+"/operations",res.status
    login(admin,root)
    created=post(admin,"project-save",{"id":"qa-nav-a","name":"โครงการจำลอง A","active":"yes","legacySiteName":"ไซต์ทดสอบ A"})
    assert created.status==303 and "notice=" in created.headers["location"]
    another=post(admin,"project-save",{"id":"qa-nav-b","name":"โครงการจำลอง B","active":"yes","legacySiteName":"ไซต์ทดสอบ B"})
    assert another.status==303 and "notice=" in another.headers["location"]
    site_context=browser.new_context(viewport={"width":390,"height":844},is_mobile=True,has_touch=True)
    pending=post(site_context,"register",{"email":site,"password":password,"confirmPassword":password,"displayName":"QA synthetic user","projectId":"qa-nav-a"})
    assert pending.status==303 and "notice=" in pending.headers["location"]
    desktop=admin.new_page()
    desktop.goto(base+"/accounts")
    user_id=desktop.locator("article").filter(has_text=site).locator("input[name=userId]").get_attribute("value")
    approved=post(admin,"user-save",{"userId":user_id,"status":"ACTIVE","projectIds":["qa-nav-a"]})
    assert approved.status==303 and "notice=" in approved.headers["location"]
    login(site_context,site)
    if os.environ.get("QA_WORKSPACE_IMAGES"):
        def workforce(action,data):
            r=admin.request.post(base+"/api/workforce/"+action,data=data,headers={"Origin":base})
            assert r.status==201, r.status
            return r.json()
        qa_worker=workforce("worker-create",dict(kind="COMPANY",projectId="qa-nav-a",code="QA-NAV-01",name="ทดสอบเมนูและการโอน",position="ช่างทดสอบ"))
        workforce("transfer-create",dict(kind="COMPANY",workerId=qa_worker["id"],expectedRevision=qa_worker["revision"],destinationProjectId="qa-nav-b",reason="ใบงานจำลองสำหรับคู่มือ"))

    desktop.goto(base+"/operations")
    rail=desktop.get_by_role("navigation",name=nav_name)
    if os.environ.get("QA_WORKSPACE_IMAGES"):
        scope=desktop.get_by_label("โครงการก่อสร้าง")
        scope.select_option(label="ทุกโครงการ")
        expect(scope.locator("option:checked")).to_have_text("ทุกโครงการ")
        desktop.get_by_text("มุมมองรวมแสดงเฉพาะโครงการที่เปิดใช้งาน",exact=False).wait_for()
        illustrate(desktop,scope,"workspace-all-rosters.jpg")
        desktop.get_by_role("button",name="ใบงานรับโอน",exact=True).click()
        all_orders=desktop.get_by_role("heading",name="ใบงานทุกโครงการ",exact=True)
        expect(all_orders).to_be_visible()
        illustrate(desktop,desktop.get_by_role("button",name="ใบงานรับโอน",exact=True),"workspace-all-transfers.jpg")
    illustrate(desktop,rail.get_by_role("link",name="ภาพรวม",exact=True),"workspace-desktop-menu.jpg",tight=True)
    for path,label in routes.items():
        expect(rail.get_by_role("link")).to_have_count(4)
        rail.get_by_role("link",name=label,exact=True).click()
        expect(desktop).to_have_url(base+path)
        expect(rail.get_by_role("link",name=label,exact=True)).to_have_attribute("aria-current","page")
        expect(desktop.get_by_role("main")).to_have_count(1)
        if path=="/" and os.environ.get("QA_WORKSPACE_IMAGES"):
            summary=desktop.get_by_role("region",name="ภาพรวมโครงการ")
            summary.get_by_label("โครงการก่อสร้าง").select_option("qa-nav-b")
            expect(summary.get_by_text("6 คน",exact=True)).to_be_visible()
            illustrate(desktop,summary.get_by_label("โครงการก่อสร้าง"),"workspace-overview-filter.jpg")
        expect(desktop.get_by_role("button",name="ออกจากระบบ",exact=True)).to_have_count(1)
        assert desktop.evaluate("document.documentElement.scrollWidth === window.innerWidth")

    phone=site_context.new_page()
    phone.goto(base+"/accounts")
    expect(phone).to_have_url(base+"/operations")
    menu=phone.get_by_role("button",name="เมนู",exact=True)
    nav=phone.get_by_role("navigation",name=nav_name)
    expect(menu).to_have_attribute("aria-expanded","false")
    illustrate(phone,menu,"workspace-mobile-trigger.jpg",tight=True)
    menu.click()
    illustrate(phone,nav.get_by_role("link",name="ภาพรวม",exact=True),"workspace-mobile-menu.jpg",tight=True)
    phone.keyboard.press("Escape")
    for path in ("/","/account","/operations"):
        menu.click()
        expect(menu).to_have_attribute("aria-expanded","true")
        expect(nav.get_by_role("link")).to_have_count(3)
        expect(nav.get_by_role("link",name="ผู้ใช้และโครงการ",exact=True)).to_have_count(0)
        nav.get_by_role("link",name=routes[path],exact=True).click()
        expect(phone).to_have_url(base+path)
        expect(menu).to_have_attribute("aria-expanded","false")
    menu.click()
    nav.get_by_role("link",name="ภาพรวม",exact=True).focus()
    phone.keyboard.press("Escape")
    expect(menu).to_have_attribute("aria-expanded","false")
    expect(menu).to_be_focused()
    phone.set_viewport_size({"width":320,"height":660})
    assert phone.evaluate("document.documentElement.scrollWidth === window.innerWidth")
    menu.click()
    nav.get_by_role("button",name="ออกจากระบบ",exact=True).click()
    expect(phone.get_by_role("heading",name="เข้าสู่ระบบ",exact=True)).to_be_visible()
    expect(phone.get_by_role("navigation",name=nav_name)).to_have_count(0)
    browser.close()

print("PASS desktop rail (all active pages, one menu), mobile 320/390 (active links, Escape/focus, logout), and no central nav or central route for site admin.")
