"""Browser/HTTP acceptance on synthetic loopback. Optional images never contain real people."""
import os
from importlib import import_module
from pathlib import Path
from urllib.parse import urlsplit,parse_qs
from playwright.sync_api import expect,sync_playwright
audit=import_module("site-assessment-acceptance")
group=import_module("site-group-transfer-acceptance")
qa=group.qa
assert os.environ.get("SITETALENT_OPS_TEST_MODE")=="memory" and qa.BASE.startswith("http://127.0.0.1:")
assert not any(os.environ.get(k) for k in ("FIREBASE_SERVICE_ACCOUNT_PATH","GOOGLE_APPLICATION_CREDENTIALS","FIREBASE_CONFIG","K_SERVICE"))
proof=Path(os.environ["CARD_ARCHIVE_PROOF"]) if os.environ.get("CARD_ARCHIVE_PROOF") else None
if proof: proof.mkdir(parents=True,exist_ok=True)
def shot(obj,name):
    if proof: obj.screenshot(path=proof/name,animations="disabled")
root=qa.session();qa.login(root,qa.ADMIN)
for key,title in [("site-a","โครงการตัวอย่าง A"),("site-b","โครงการตัวอย่าง B")]:
    qa.identity(root,"project-save",dict(id=key,name=title,active="yes"),"/accounts")
A="card-a@example.invalid";B="card-b@example.invalid"
a=qa.provision(root,"site-a",A);b=qa.provision(root,"site-b",B)
visible=qa.add(a,"CARD-01");offscreen=qa.add(a,"ZZ-PHOTO");archive=qa.add(a,"ARCH-01");other=qa.add(b,"ARCH-02",project="site-b")
def photo(w,rgb):
    audit.post(a,"admin-photo",audit.ref(w),201,files={"photo":("abstract-demo.png",audit.image(rgb),"image/png")})
    p=next(p for p in audit.queue(a,"PHOTO") if p["workerId"]==w["id"])
    audit.post(a,"decide",{"id":p["id"],"requestId":p["requestId"],"decision":"APPROVE"})
photo(visible,(85,117,156));photo(offscreen,(133,105,170))
photo(archive,(80,135,127))
filled={f"s{i:02d}":(2 if i%2 else 1) for i in range(1,18)}
filled.update(s01=0,s04=None)
qa.post(a,"assessment",dict(**audit.ref(visible),skills=filled))
qa.post(a,"assessment",dict(**audit.ref(archive),skills={"s02":2}))
archived=qa.post(a,"worker-archive",dict(**audit.ref(archive),reason="ตัวอย่างเก็บถาวรเพื่อทดสอบคืนกลับ"))
qa.post(b,"worker-archive",dict(**audit.ref(other),reason="Other site archive"))
for i in range(15): qa.add(a,f"MID-{i:02d}")
request={"kind":archive["kind"],"workerId":archive["id"],"projectId":"site-a","expectedRevision":archived["revision"]}
qa.get(qa.session(),"archive-roster",{"kind":"COMPANY","projectId":"site-a"},401)
qa.get(b,"archive-roster",{"kind":"COMPANY","projectId":"site-a"},403)
qa.get(a,"archive-roster",{"kind":"COMPANY","scope":"all"},403)
assert {w["id"] for w in qa.get(root,"archive-roster",{"kind":"COMPANY","scope":"all"})["items"]}=={archive["id"],other["id"]}
qa.post(b,"worker-restore",request,403)
qa.post(a,"worker-restore",{**request,"expectedRevision":None},400)
qa.post(a,"worker-restore",{**request,"expectedRevision":archived["revision"]-1},409)
audit.get(b,"portrait",audit.ref(visible),404)
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ["CHROME_EXEC"],args=["--no-sandbox","--disable-dev-shm-usage"])
    desktop=group.signed_page(browser,1280,A)
    portrait_requests=[]
    def collect(req):
        url=urlsplit(req.url)
        if url.path=="/api/assessment/portrait": portrait_requests.append(parse_qs(url.query)["workerId"][0])
    desktop.on("request",collect);desktop.reload()
    def card(p,code): return p.locator("article").filter(has=desktop.get_by_role("heading",name="ทดสอบ "+code,exact=True)) if p is desktop else p.locator("article").filter(has_text="ทดสอบ "+code)
    w=card(desktop,"CARD-01")
    expect(w.get_by_text("บริษัท",exact=True)).to_be_visible()
    expect(w.get_by_text("โครงการ",exact=True)).to_be_visible()
    approved=w.get_by_role("img",name="รูปแรงงานที่อนุมัติแล้ว")
    expect(approved).to_be_visible()
    assert approved.evaluate("(img)=>img.decode().then(()=>img.naturalWidth>0)")
    assert visible["id"] in portrait_requests and offscreen["id"] not in portrait_requests
    expect(card(desktop,"MID-00").get_by_text("ยังไม่มีรูปที่แสดงได้")).to_be_attached()
    shot(w,"R9-worker-id-card.png")
    skill=w.get_by_role("button",name="ทักษะ 15/17",exact=True)
    original=w.bounding_box()
    skill.hover()
    tip=desktop.get_by_role("region",name="สรุปทักษะที่ทำได้")
    expect(tip).to_be_visible()
    assert w.bounding_box()["height"]==original["height"]
    outcomes=tip.get_by_role("listitem").all_text_contents()
    assert len(outcomes)==15 and "งานปูน" not in "".join(outcomes) and "งานฝ้า/เพดาน" not in "".join(outcomes)
    first1=next(i for i,x in enumerate(outcomes) if "1 ·" in x)
    assert all("2 ·" in x for x in outcomes[:first1]) and all("1 ·" in x for x in outcomes[first1:])
    assert tip.evaluate("(e)=>e.scrollHeight>e.clientHeight")
    tip.hover();expect(tip).to_be_visible()
    shot(desktop,"R9-worker-skills-floating.png")
    skill.focus();skill.press("ArrowDown");expect(tip).to_be_focused()
    tip.press("Escape");expect(tip).to_have_count(0)
    w.get_by_role("button",name="เปิดจัดการรูปแรงงาน ทดสอบ CARD-01").click()
    photo_dialog=desktop.get_by_role("dialog",name="รูปและรหัสเสนอประเมิน")
    expect(photo_dialog).to_be_visible()
    photo_dialog.get_by_role("button",name="ปิด",exact=True).click()
    last=card(desktop,"ZZ-PHOTO")
    last.scroll_into_view_if_needed()
    expect(last.get_by_role("img",name="รูปแรงงานที่อนุมัติแล้ว")).to_be_visible()
    assert offscreen["id"] in portrait_requests

    mobile=group.signed_page(browser,390,A)
    m=card(mobile,"CARD-01")
    ms=m.get_by_role("button",name="ทักษะ 15/17",exact=True)
    ms.tap()
    mt=mobile.get_by_role("region",name="สรุปทักษะที่ทำได้");expect(mt).to_be_visible()
    coords=mt.bounding_box()
    assert coords["x"]>=0 and coords["x"]+coords["width"]<=391
    assert mobile.evaluate("document.documentElement.scrollWidth<=innerWidth")
    ms.tap();expect(mt).to_have_count(0)
    mobile.get_by_role("button",name="จัดการรายชื่อเก็บถาวร",exact=True).tap()
    modal=mobile.get_by_role("dialog",name="จัดการรายชื่อเก็บถาวร")
    record=card(modal,"ARCH-01")
    expect(record.get_by_role("heading",name="ทดสอบ ARCH-01")).to_be_visible()
    expect(modal.get_by_role("heading",name="ทดสอบ ARCH-02")).to_have_count(0)
    expect(record.get_by_role("img",name="รูปแรงงานที่อนุมัติแล้ว")).to_be_visible()
    s=record.get_by_role("button",name="ทักษะ 1/17",exact=True)
    s.tap();expect(modal.get_by_role("region",name="สรุปทักษะที่ทำได้")).to_be_visible();s.tap()
    shot(modal,"R9-archive-manager-mobile.png")
    restore=record.get_by_role("button",name="คืนกลับทะเบียน",exact=True)
    restore.tap()
    expect(modal.get_by_role("heading",name="ยืนยันคืนกลับทะเบียน",exact=True)).to_be_visible()
    expect(modal.get_by_role("button",name="ไม่คืนกลับ",exact=True)).to_be_focused()
    shot(modal,"R9-archive-restore-confirm-mobile.png")
    modal.get_by_role("button",name="ไม่คืนกลับ",exact=True).tap()
    expect(restore).to_be_focused()
    restore.tap()
    modal.get_by_role("button",name="ยืนยันคืนกลับ",exact=True).tap()
    expect(modal.get_by_text("คืนกลับทะเบียนแล้ว: ทดสอบ ARCH-01")).to_be_visible()
    expect(modal.get_by_role("heading",name="ทดสอบ ARCH-01")).to_have_count(0)
    shot(modal,"R9-archive-restore-success-mobile.png")
    modal.get_by_role("button",name="ปิด",exact=True).tap()
    expect(card(mobile,"ARCH-01").get_by_text("ใช้งาน",exact=True)).to_be_visible()
    restored=next(w for w in qa.workers(a) if w["id"]==archive["id"])
    assert restored["projectId"]=="site-a" and restored["skills"]["s02"]==2 and restored["hasPortrait"]
    assert len(qa.audit(a,archive,"RESTORE"))==1
    qa.post(a,"worker-restore",request,409)
    browser.close()
print("PASS cards/archive: lazy scoped portraits, tooltip hover/touch/keyboard, only archived, safe confirm/cancel/restore, 390/1280 Chromium and HTTP")
