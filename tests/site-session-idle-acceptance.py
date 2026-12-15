"""Verify browser and server clocks agree at the five-minute boundary in memory QA."""
import os
import time
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlsplit

from playwright.sync_api import expect, sync_playwright

assert os.environ.get("SITETALENT_OPS_TEST_MODE") == "memory"
assert not os.environ.get("GOOGLE_APPLICATION_CREDENTIALS") and not os.environ.get("FIREBASE_SERVICE_ACCOUNT_PATH")
base = "http://127.0.0.1:" + str(int(os.environ["SITETALENT_TEST_PORT"]))
clock_file = Path(os.environ["SITETALENT_QA_CLOCK_FILE"])
clock_file.write_text("0")
with sync_playwright() as api:
    browser = api.chromium.launch(executable_path=os.environ["CHROME_EXEC"], headless=True, args=["--no-sandbox"])
    context = browser.new_context(viewport={"width":390,"height":844}, is_mobile=True, has_touch=True)
    context.route("**/*", lambda r:r.continue_() if r.request.url.startswith(base+"/") else r.abort())
    page = context.new_page()
    page.clock.install()
    events = []
    page.on("request", lambda req: events.append(req.url) if urlsplit(req.url).path=="/api/identity/activity" else None)
    page.goto(base+"/login")
    page.get_by_label("อีเมล",exact=True).fill("qa-root@example.invalid")
    page.get_by_label("รหัสผ่าน",exact=True).fill("QaOnly-Locally-2026!")
    page.get_by_role("button",name="เข้าสู่ระบบ",exact=True).tap()
    expect(page.get_by_role("heading",name="จัดการแรงงานรายโครงการ")).to_be_visible()
    # Wait for the client guard to install event listeners before advancing the synthetic clock.
    page.wait_for_function('!!localStorage.getItem("sitetalent:session-activity:v1")')
    clock_file.write_text("31000")
    page.clock.fast_forward(31000)
    assert events == [], events
    with page.expect_response(lambda r: urlsplit(r.url).path == "/api/identity/activity", timeout=10000) as hit:
        page.keyboard.press("Shift")
        page.clock.run_for(600)
    actual=hit.value
    assert actual.status==200, (actual.status,actual.text())
    record=actual.json()
    assert 290000 < record["idleExpiresAt"]-record["checkedAt"] <= 300000
    assert len(events)==1, events
    clock_file.write_text(str(record["idleExpiresAt"]-int(time.time()*1000)+10))
    blocked=context.request.get(base+"/api/workforce/roster?projectId=unused&kind=COMPANY",max_redirects=0)
    assert blocked.status==401, blocked.status
    page.clock.fast_forward(300400)
    dialog=page.get_by_role("alertdialog",name="ออกจากระบบอัตโนมัติ")
    expect(dialog).to_be_visible()
    expect(dialog).to_contain_text("ไม่มีกิจกรรม 5 นาที")
    confirm=dialog.get_by_role("button",name="ตกลง",exact=True)
    expect(confirm).to_be_focused()
    expect(page.get_by_text("จัดการแรงงานรายโครงการ",exact=True)).to_have_count(0)
    assert parse_qs(urlsplit(page.url).query).get("reason")==["session-idle"], page.url
    page.set_viewport_size({"width":320,"height":620})
    box=dialog.bounding_box()
    assert box and box["x"]>=0 and box["width"]+box["x"]<=320 and box["height"]<=620, box
    assert len(events)==1, events
    if out:=os.environ.get("QA_OUT"):
        page.screenshot(path=str(Path(out)/"SiteTalent-Idle-5-minutes.png"))
    confirm.tap()
    expect(dialog).to_have_count(0)
    expect(page.get_by_label("อีเมล",exact=True)).to_be_focused()
    expect(page.get_by_role("heading",name="เข้าสู่ระบบ",exact=True)).to_be_visible()
    assert "reason" not in parse_qs(urlsplit(page.url).query)
    assert context.request.get(base+"/api/workforce/roster?projectId=unused&kind=COMPANY").status==401
    page.reload()
    expect(dialog).to_have_count(0)
    page.goto(base+"/login?"+urlencode({"notice":"ข้อความปกติ","reason":"manual"}))
    expect(page.get_by_role("status")).to_have_text("ข้อความปกติ")
    expect(dialog).to_have_count(0)
    page.goto(base+"/login?"+urlencode({"notice":"ข้อความปกติ","reason":"session-idle"}))
    expect(dialog).to_be_visible()
    confirm.press("Enter")
    expect(dialog).to_have_count(0)
    expect(page.get_by_role("status")).to_have_text("ข้อความปกติ")
    assert parse_qs(urlsplit(page.url).query)=={"notice":["ข้อความปกติ"]}
    context.close()
    browser.close()
print("PASS integrated mobile Chromium: idle no requests, trusted interaction renews, expired API gets 401, and signed-out timeout dialog remains dismissed after acknowledgement")
