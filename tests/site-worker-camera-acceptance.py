"""Credential-free local SiteTalent acceptance; Chromium fake camera, no human images."""
import importlib.util
import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

path=Path(__file__).with_name("site-assessment-acceptance.py")
loader=importlib.util.spec_from_file_location("assess_qa",path)
qa=importlib.util.module_from_spec(loader)
loader.loader.exec_module(qa)
EVIDENCE=Path("ops-evidence")
CAMERA_SOURCE=os.environ.get("SITETALENT_CAMERA_TEST_SOURCE","chrome")


def add(page,kind,code):
    page.get_by_role("tab",name=("แรงงานบริษัท" if kind=="COMPANY" else "แรงงานผู้รับเหมา"),exact=True).click()
    page.get_by_text("เพิ่มรายชื่อ",exact=True).click()
    page.get_by_role("button",name="เพิ่มทีละรายชื่อ",exact=True).click()
    dialog=page.get_by_role("dialog")
    dialog.get_by_label("รหัสแรงงาน",exact=True).fill(code)
    dialog.get_by_label("ชื่อ–นามสกุล",exact=True).fill("แรงงานจำลอง "+code)
    dialog.get_by_label("ตำแหน่ง",exact=True).fill("ช่างทดสอบ")
    if kind=="CONTRACTOR":
        dialog.get_by_label("บริษัทผู้รับเหมา",exact=True).fill("ผู้รับเหมาจำลอง")
    return dialog

def test(a,b):
    EVIDENCE.mkdir(exist_ok=True)
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ["CHROME_EXEC"],args=[
            "--no-sandbox","--disable-dev-shm-usage","--use-fake-device-for-media-stream",
        ])
        mobile=browser.new_context(viewport={"width":390,"height":844},is_mobile=True,has_touch=True,permissions=["camera"])
        desktop=browser.new_context(viewport={"width":1280,"height":850})
        for c in (mobile,desktop):
            c.route("**/*",lambda r:r.continue_() if r.request.url.startswith(qa.BASE+"/") else r.abort())
        if CAMERA_SOURCE=="canvas":
            # This headless build has no camera service. The app still consumes a real browser video
            # MediaStream and canvas JPEG, with no camera permission overrides in app code.
            mobile.add_init_script("""
                navigator.mediaDevices.getUserMedia=async opts=>{
                  if (!opts.video || opts.audio!==false) throw new Error("Unexpected camera constraints");
                  const src=document.createElement("canvas");src.width=640;src.height=480;
                  const ctx=src.getContext("2d");
                  const draw=()=>{
                    ctx.fillStyle="#394268";ctx.fillRect(0,0,640,480);
                    ctx.fillStyle="#cba774";ctx.fillRect(215,95,210,300);
                    ctx.fillStyle="#252445";ctx.font="30px sans-serif";
                    ctx.fillText("TEST CAMERA",221,250);
                  };
                  draw();window.__qaCanvas=src;
                  const stream=src.captureStream(12);
                  const tick=setInterval(draw,70);
                  const stop=stream.getVideoTracks()[0].stop.bind(stream.getVideoTracks()[0]);
                  stream.getVideoTracks()[0].stop=()=>{ clearInterval(tick);stop(); };
                  return stream;
                };
            """)
            desktop.add_init_script("""
                navigator.mediaDevices.getUserMedia=async ()=>{
                  throw new DOMException("Camera permission denied in synthetic QA","NotAllowedError");
                };
            """)
        phone=mobile.new_page()
        desktop_page=desktop.new_page()
        failures=[]
        for page in (phone,desktop_page):page.on("pageerror",lambda error:failures.append(str(error)))

        phone.goto(qa.BASE+"/login",wait_until="domcontentloaded")
        qa.entry(phone,qa.GOOD_A,qa.qa.PASSWORD)
        dialog=add(phone,"COMPANY","NEW-WITH-CAMERA")
        phone.set_viewport_size({"width":320,"height":844})
        assert phone.evaluate("document.documentElement.scrollWidth <= innerWidth")
        phone.set_viewport_size({"width":390,"height":844})
        dialog.get_by_role("button",name="ถ่ายรูป",exact=True).tap()
        capture=dialog.get_by_role("button",name="ถ่ายและใช้รูปนี้")
        expect(capture).to_be_visible(timeout=9000)
        expect(dialog.get_by_role("button",name="บันทึก",exact=True)).to_be_disabled()
        preview=dialog.locator("video")
        assert preview.evaluate("v => v.srcObject.getVideoTracks().length === 1 && v.srcObject.getAudioTracks().length === 0")
        preview.evaluate("v => { window.__cameraQaTrack = v.srcObject.getVideoTracks()[0] }")
        dialog.screenshot(path=EVIDENCE/"R4-new-worker-camera.png")
        capture.tap()
        expect(dialog.get_by_role("img",name="ตัวอย่างรูปที่จะส่งตรวจ")).to_be_visible()
        expect(dialog.get_by_role("button",name="บันทึก",exact=True)).to_be_enabled()
        assert phone.evaluate("window.__cameraQaTrack.readyState")=="ended"
        assert not qa.queue(a,"PHOTO"),"capture alone must not upload"
        dialog.get_by_role("button",name="บันทึก",exact=True).tap()
        expect(phone.get_by_text("เพิ่มแรงงานแล้ว · รูปอยู่ในคิวรออนุมัติ")).to_be_visible()
        created=next(w for w in qa.qa.workers(a) if w["code"]=="NEW-WITH-CAMERA")
        pending=next(x for x in qa.queue(a,"PHOTO") if x["workerId"]==created["id"])
        qa.get(a,"portrait",qa.ref(created),404)
        qa.get(b,"pending-photo",{"id":pending["id"],"requestId":pending["requestId"]},404)
        qa.post(a,"decide",{"id":pending["id"],"requestId":pending["requestId"],"decision":"APPROVE"})
        assert qa.get(a,"portrait",qa.ref(created)).headers["Content-Type"]=="image/jpeg"

        discard=add(phone,"COMPANY","CAMERA-CANCEL")
        discard.get_by_role("button",name="ถ่ายรูป",exact=True).tap()
        expect(discard.get_by_role("button",name="ถ่ายและใช้รูปนี้")).to_be_visible()
        discard.locator("video").evaluate("v => { window.__cameraQaTrack = v.srcObject.getVideoTracks()[0] }")
        discard.get_by_role("button",name="ปิด",exact=True).tap()
        expect(discard).to_have_count(0)
        assert phone.evaluate("window.__cameraQaTrack.readyState")=="ended"
        assert not any(w["code"]=="CAMERA-CANCEL" for w in qa.qa.workers(a))

        desktop_page.goto(qa.BASE+"/login",wait_until="domcontentloaded")
        qa.entry(desktop_page,qa.GOOD_A,qa.qa.PASSWORD)
        if CAMERA_SOURCE!="canvas":
            cdp=desktop.new_cdp_session(desktop_page)
            cdp.send("Browser.setPermission",{"permission":{"name":"camera"},"setting":"denied","origin":qa.BASE})
        attach=add(desktop_page,"CONTRACTOR","NEW-WITH-FILE")
        attach.get_by_role("button",name="ถ่ายรูป",exact=True).click()
        expect(attach.get_by_role("alert")).to_contain_text("ไม่ได้รับอนุญาตให้ใช้กล้อง")
        # The selected-file path remains usable even when the user declines camera permission.
        qa.take_file(desktop_page,attach.get_by_role("button",name="แนบรูปจากเครื่อง",exact=True),b"not a PNG","bad.png")
        attach.get_by_role("button",name="บันทึก",exact=True).click()
        expect(attach.get_by_role("alert")).to_contain_text("ใช้รูปนิ่ง JPG, PNG หรือ WebP")
        expect(attach.get_by_label("รหัสแรงงาน",exact=True)).to_have_value("NEW-WITH-FILE")
        assert not any(w["code"]=="NEW-WITH-FILE" for w in qa.qa.workers(a,kind="CONTRACTOR"))
        assert not qa.queue(a,"PHOTO")
        qa.take_file(desktop_page,attach.get_by_role("button",name="แนบรูปใหม่",exact=True),qa.image((100,93,141)),"synthetic-attach.png")
        expect(attach.get_by_role("img",name="ตัวอย่างรูปที่จะส่งตรวจ")).to_be_visible()
        expect(attach.get_by_role("alert")).to_have_count(0)
        attach.screenshot(path=EVIDENCE/"R4-new-worker-attach.png")
        attach.get_by_role("button",name="บันทึก",exact=True).click()
        expect(desktop_page.get_by_text("เพิ่มแรงงานแล้ว · รูปอยู่ในคิวรออนุมัติ")).to_be_visible()
        uploaded=next(w for w in qa.qa.workers(a,kind="CONTRACTOR") if w["code"]=="NEW-WITH-FILE")
        assert len(qa.queue(a,"PHOTO"))==1 and qa.queue(a,"PHOTO")[0]["workerId"]==uploaded["id"]
        assert uploaded.get("hasPortrait") is None
        qa.get(a,"portrait",qa.ref(uploaded),404)
        plain=add(desktop_page,"COMPANY","NEW-WITHOUT-PHOTO")
        plain.get_by_role("button",name="บันทึก",exact=True).click()
        expect(desktop_page.locator("article").filter(has_text="NEW-WITHOUT-PHOTO")).to_be_visible()
        assert len(qa.queue(a,"PHOTO"))==1
        assert not failures,failures
        browser.close()

if __name__=="__main__":
    assert os.environ.get("SITETALENT_OPS_TEST_MODE")=="memory" and qa.BASE.startswith("http://127.0.0.1:")
    a,b,_,_=qa.setup()
    test(a,b)
    print(f"PASS [{CAMERA_SOURCE}]: camera with synthetic video, stopped on capture/cancel, permission-denied fallback, photo attach, atomic registration, and photo-free registration")
