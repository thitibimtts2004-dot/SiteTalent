"""SiteTalent R7: real Chromium flow, synthetic memory backend only."""
import os
import importlib.util
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

spec=importlib.util.spec_from_file_location('site_qa',Path(__file__).with_name('site-operations-acceptance.py'))
qa=importlib.util.module_from_spec(spec)
spec.loader.exec_module(qa)

def screenshot(locator,name):
    proof=os.environ.get('SITETALENT_GROUP_PROOF')
    if proof:
        Path(proof).mkdir(exist_ok=True,parents=True)
        locator.screenshot(path=Path(proof)/name,animations='disabled')

def signed_page(browser,width,email):
    cx=browser.new_context(viewport={'width':width,'height':850},is_mobile=width<400,has_touch=width<400)
    cx.route('**/*',lambda route:route.continue_() if route.request.url.startswith(qa.BASE+'/') else route.abort())
    p=cx.new_page()
    p.goto(qa.BASE+'/login')
    p.get_by_label('อีเมล').fill(email)
    p.get_by_label('รหัสผ่าน',exact=True).fill(qa.PASSWORD)
    p.get_by_role('button',name='เข้าสู่ระบบ',exact=True).click()
    expect(p).to_have_url(qa.BASE+'/operations')
    return p

def compose(page):
    page.get_by_role('button',name='โอนย้ายแบบกลุ่ม',exact=True).click()
    d=page.get_by_role('dialog',name='โอนย้ายแบบกลุ่ม')
    expect(d.get_by_role('table')).to_be_visible()
    go=d.get_by_role('button',name='เลือกโครงการปลายทาง')
    expect(go).to_be_disabled()
    search=d.get_by_role('textbox',name='ค้นหาชื่อหรือรหัส')
    search.fill('GR-A1')
    d.get_by_role('checkbox',name='เลือก ทดสอบ GR-A1 (GR-A1)',exact=True).check()
    expect(go).to_be_disabled()
    search.fill('')
    d.get_by_role('combobox',name='บริษัทที่สังกัด').select_option(label='ผู้รับเหมาจำลอง')
    expect(d.get_by_text('อยู่นอกตัวกรอง 1 คน',exact=False)).to_be_visible()
    d.get_by_role('checkbox',name='เลือก ทดสอบ GR-A2 (GR-A2)',exact=True).check()
    d.get_by_role('combobox',name='บริษัทที่สังกัด').select_option('')
    search.fill('ทดสอบ GR-A1')
    expect(d.get_by_role('checkbox',name='เลือก ทดสอบ GR-A1 (GR-A1)',exact=True)).to_be_checked()
    expect(d.get_by_text('เลือกแล้ว 2 คน')).to_be_visible()
    screenshot(d,'group-mobile-selection.png')
    go.click()
    to=d.get_by_role('combobox',name='โครงการปลายทาง')
    expect(to.get_by_role('option',name='โครงการ A',exact=True)).to_have_count(0)
    to.select_option('site-b')
    d.get_by_role('textbox',name='เหตุผลการโอน').fill('ใบงานทดสอบข้อมูลสมมติ')
    screenshot(d,'group-mobile-destination.png')
    d.get_by_role('button',name='ตรวจสรุปก่อนส่ง').click()
    expect(d.get_by_text('โอนย้ายแบบกลุ่ม 2 คน',exact=True)).to_be_visible()
    expect(d.get_by_text('โครงการ A → โครงการ B',exact=True)).to_be_visible()
    expect(d.get_by_text('GR-A2 · ทดสอบ GR-A2',exact=False)).to_be_visible()
    screenshot(d,'group-mobile-confirm.png')
    d.get_by_role('button',name='ตกลง ส่งใบงานโอนแบบกลุ่ม').click()
    expect(page.get_by_text('ส่งใบงานโอนแบบกลุ่ม 2 คนแล้ว',exact=False)).to_be_visible()
    expect(page.get_by_role('dialog',name='โอนย้ายแบบกลุ่ม')).to_have_count(0)

def current_order(page):
    if page.get_by_role('button',name='ใบงานรับโอน').get_attribute('aria-pressed')=='false':
        page.get_by_role('button',name='ใบงานรับโอน').click()
    else:
        page.get_by_role('button',name='รีเฟรชข้อมูล').click()
    card=page.locator('article').filter(has=page.get_by_role('heading',name='โอนย้ายแบบกลุ่ม · 2 คน')).filter(has_text='รอปลายทางรับ')
    expect(card).to_have_count(1)
    return card

def run():
    assert os.environ.get('SITETALENT_OPS_TEST_MODE')=='memory' and qa.BASE.startswith('http://127.0.0.1:')
    assert not any(os.environ.get(k) for k in ('FIREBASE_SERVICE_ACCOUNT_PATH','GOOGLE_APPLICATION_CREDENTIALS','FIREBASE_CONFIG','K_SERVICE'))
    root=qa.session();qa.login(root,qa.ADMIN)
    for letter in ('a','b','c'):
        qa.identity(root,'project-save',dict(id='site-'+letter,name='โครงการ '+letter.upper(),active='yes'),'/accounts')
    a=qa.provision(root,'site-a','group-a@example.invalid')
    b=qa.provision(root,'site-b','group-b@example.invalid')
    c=qa.provision(root,'site-c','group-c@example.invalid')
    one=qa.add(a,'GR-A1');two=qa.add(a,'GR-A2',kind='CONTRACTOR');qa.add(a,'GR-SINGLE')
    qa.post(a,'assessment',dict(kind='COMPANY',workerId=one['id'],expectedRevision=one['revision'],skills={'s01':0}))
    with sync_playwright() as p:
        br=p.chromium.launch(executable_path=os.environ['CHROME_EXEC'],args=['--no-sandbox','--disable-dev-shm-usage'])
        sender=signed_page(br,390,'group-a@example.invalid')
        receiver=signed_page(br,1440,'group-b@example.invalid')
        compose(sender)
        assert sender.evaluate('document.documentElement.scrollWidth <= innerWidth')
        status=sender.get_by_text('ระหว่างเคลื่อนย้าย',exact=True)
        expect(status).to_be_visible()
        expect(sender.get_by_role('heading',name='ทดสอบ GR-A1',exact=True)).to_be_visible()
        screenshot(sender.locator('article').filter(has=sender.get_by_role('heading',name='ทดสอบ GR-A1',exact=True)),'group-pending.png')
        sourced=qa.get(a,'transfers',{'projectId':'site-a'})
        order=next(o for o in sourced if o['status']=='PENDING_RECEIPT')
        assert {m['workerId'] for m in order['members']}=={one['id'],two['id']}
        assert qa.get(c,'transfers',{'projectId':'site-c'})==[]
        assert not qa.workers(b,'site-b') and not qa.workers(b,'site-b','CONTRACTOR')
        card=current_order(receiver)
        card.get_by_text('ดูรายชื่อในใบงาน (2)',exact=True).click()
        expect(card.get_by_text('GR-A2 · ทดสอบ GR-A2',exact=False)).to_be_visible()
        card.get_by_role('button',name='ไม่รับ',exact=True).click()
        decline=receiver.get_by_role('dialog',name='ยืนยันไม่รับใบงาน')
        expect(decline.get_by_text('ไม่รับทั้งกลุ่ม 2 คน')).to_be_visible()
        decline.get_by_role('textbox',name='เหตุผล').fill('ทดสอบไม่รับ')
        decline.get_by_role('button',name='ยืนยัน',exact=True).click()
        expect(receiver.get_by_text('ปลายทางไม่รับ',exact=True)).to_be_visible()
        assert all(not w['pendingTransferId'] for w in qa.workers(a)+qa.workers(a,kind='CONTRACTOR'))

        sender.get_by_role('button',name='รีเฟรชข้อมูล').click()
        compose(sender)
        card=current_order(receiver)
        screenshot(card,'group-desktop-order.png')
        card.get_by_role('button',name='รับเข้าโครงการ',exact=True).click()
        accept=receiver.get_by_role('dialog',name='ยืนยันรับเข้าโครงการ')
        expect(accept.get_by_text('รับทั้งกลุ่ม 2 คน')).to_be_visible()
        accept.get_by_role('button',name='ยืนยัน',exact=True).click()
        expect(receiver.get_by_text('รับเข้าแล้ว',exact=True)).to_be_visible()
        assert [w['code'] for w in qa.workers(a)]==['GR-SINGLE']
        assert qa.workers(a,kind='CONTRACTOR')==[]
        assert [(w['code'],w['skills']['s01']) for w in qa.workers(b,'site-b')]==[('GR-A1',0)]
        assert [w['code'] for w in qa.workers(b,'site-b','CONTRACTOR')]==['GR-A2']

        sender.get_by_role('button',name='รีเฟรชข้อมูล').click()
        single=sender.locator('article').filter(has=sender.get_by_role('heading',name='ทดสอบ GR-SINGLE',exact=True))
        menu=single.get_by_role('button',name='จัดการแรงงาน GR-SINGLE · ทดสอบ GR-SINGLE',exact=True)
        expect(menu).to_be_visible()
        menu.focus(); menu.press('Enter')
        expect(sender.get_by_role('menuitem',name='โอนย้าย',exact=True)).to_be_visible()
        screenshot(sender.get_by_role('menu'),'card-menu.png')
        sender.get_by_role('menuitem',name='โอนย้าย',exact=True).press('Escape')
        expect(menu).to_be_focused()
        menu.click()
        sender.get_by_role('menuitem',name='โอนย้าย',exact=True).click()
        expect(sender.get_by_role('dialog',name='สร้างใบงานโอนย้าย')).to_be_visible()
        br.close()
    print('PASS: filter persistence, mixed workers, no self destination, group rejection/receipt, score retained, single-card menu; mobile 390 and desktop 1440.')

if __name__=='__main__':
    run()
