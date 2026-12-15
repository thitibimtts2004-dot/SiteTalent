"""End-to-end test using an isolated memory store and a synthetic Chromium authenticator."""
import os
import time
from pathlib import Path
from urllib.parse import urlencode
from playwright.sync_api import expect, sync_playwright

assert os.environ.get("SITETALENT_OPS_TEST_MODE") == "memory"
assert not os.environ.get("FIREBASE_SERVICE_ACCOUNT_PATH") and not os.environ.get("GOOGLE_APPLICATION_CREDENTIALS")
base = "http://localhost:" + str(int(os.environ["SITETALENT_TEST_PORT"]))
clock = Path(os.environ["SITETALENT_QA_CLOCK_FILE"])
clock.write_text("0")
password = "QaOnly-Locally-2026!"
cookie = "sitetalent_remembered"

with sync_playwright() as api:
    browser = api.chromium.launch(executable_path=os.environ["CHROME_EXEC"], headless=True, args=["--no-sandbox"])
    ctx = browser.new_context(viewport={"width":390,"height":844}, is_mobile=True, has_touch=True)
    ctx.route("**/*", lambda route: route.continue_() if route.request.url.startswith(base+"/") else route.abort())
    page = ctx.new_page()
    page.add_init_script("""for (const name of ['create','get']) {
      if (!navigator.credentials) continue;
      const orig=navigator.credentials[name].bind(navigator.credentials);
      navigator.credentials[name]=(...a)=>orig(...a).catch(e=>{console.warn('QA WebAuthn:',name,e.name,e.message);throw e});
    }""")
    page.on("console", lambda m: print(m.text, flush=True) if m.text.startswith("QA WebAuthn:") else None)
    dev = ctx.new_cdp_session(page)
    dev.send("WebAuthn.enable")
    dev.send("WebAuthn.addVirtualAuthenticator", {"options":{"protocol":"ctap2","transport":"internal","hasResidentKey":True,
        "hasUserVerification":True,"isUserVerified":True,"automaticPresenceSimulation":True}})

    def call(action, data=None, origin=base):
        return ctx.request.post(base+"/api/identity/"+action, data=urlencode({"intent":"qa",**(data or {})}),
            headers={"Origin":origin, "Content-Type":"application/x-www-form-urlencoded"}, max_redirects=0)

    def login():
        page.goto(base+"/login")
        page.get_by_label("อีเมล",exact=True).fill("qa-root@example.invalid")
        page.get_by_label("รหัสผ่าน",exact=True).fill(password)
        page.get_by_role("button",name="เข้าสู่ระบบ",exact=True).click()
        expect(page.get_by_role("heading",name="จัดการแรงงานรายโครงการ")).to_be_visible()

    def enroll(label):
        page.goto(base+"/account")
        page.get_by_label("รหัสผ่านปัจจุบัน",exact=True).fill(password)
        page.get_by_role("button",name=label,exact=True).click()
        expect(page.get_by_text("เบราว์เซอร์นี้ใช้ Passkey ได้",exact=False)).to_be_visible()
        return next(c for c in ctx.cookies() if c["name"]==cookie)

    assert call("passkey-login-start").status==401
    assert call("passkey-enroll-start",{"password":password}).status==401
    login()
    assert call("passkey-enroll-start",{"password":"wrong"}).status==401
    assert call("passkey-enroll-start",{"password":password},origin="https://example.invalid").status==403
    remembered=enroll("จำเบราว์เซอร์นี้ 30 วัน")
    assert remembered["httpOnly"] and remembered["sameSite"]=="Lax"
    assert abs(remembered["expires"]-time.time()-30*86400)<10
    assert cookie not in page.evaluate("document.cookie")
    assert call("passkey-login-start").status==409

    clock.write_text("301000")
    assert ctx.request.get(base+"/api/workforce/roster?projectId=unused&kind=COMPANY").status==401
    page.goto(base+"/login?reason=session-idle")
    expect(page.get_by_role("alertdialog",name="ออกจากระบบอัตโนมัติ")).to_be_visible()
    page.get_by_role("button",name="ตกลง",exact=True).click()
    expect(page.get_by_role("button",name="เข้าสู่ระบบด้วย Passkey")).to_be_visible()
    assert ctx.request.get(base+"/api/workforce/roster?projectId=unused&kind=COMPANY").status==401
    with page.expect_request(lambda r:r.url.endswith("/passkey-login-finish")) as signed:
        page.get_by_role("button",name="เข้าสู่ระบบด้วย Passkey").click()
    expect(page.get_by_role("heading",name="จัดการแรงงานรายโครงการ")).to_be_visible()
    assert next(c for c in ctx.cookies() if c["name"]==cookie)["expires"]==remembered["expires"]

    # A previous signed response must not create another session after the new one expires.
    clock.write_text("602000")
    replay=ctx.request.post(base+"/api/identity/passkey-login-finish",data=signed.value.post_data,
        headers={"Origin":base,"Content-Type":"application/x-www-form-urlencoded"})
    assert replay.status==401, replay.text()
    clock.write_text(str(30*86400_000+20_000))
    assert call("passkey-login-start").status==401

    login()
    renewed=enroll("จำเบราว์เซอร์นี้ 30 วัน")
    logout=call("logout")
    assert logout.status==303 and all(c["name"]!=cookie for c in ctx.cookies())
    ctx.add_cookies([renewed])
    assert call("passkey-login-start").status==401

    login()
    changed=enroll("จำเบราว์เซอร์นี้ 30 วัน")
    reply=call("password",{"oldPassword":password,"newPassword":"QaOnly-Changed-2026!","confirmPassword":"QaOnly-Changed-2026!"})
    assert reply.status==303 and "notice=" in reply.headers["location"]
    ctx.add_cookies([changed])
    assert call("passkey-login-start").status==401
    browser.close()

print("PASS Chromium virtual authenticator: enroll, mandatory verification, idle lock/return, one-time challenge, 30-day expiry, logout/password revocation, origin, cookie scope and password fallback")
