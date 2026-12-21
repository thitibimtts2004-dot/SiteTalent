import { localIdentityEnabled,lmsMode } from "@/lib/identity/lms-mode";
import { isWorkspaceToken,parallelLmsEnabled,workspaceLoginEnabled,lmsMasterCatalogEnabled } from "@/lib/identity/lms-workspace";
import { readLmsOptions } from "@/lib/identity/lms-session";
import { cookies } from "next/headers";
import PasskeyControls from "@/lib/identity/PasskeyControls";
import { REMEMBERED_BROWSER_COOKIE } from "@/lib/identity/passkey-config";
import Link from "next/link";
import { redirect } from "next/navigation";
import { assessmentEnabled } from "@/lib/assessment/availability";
import { loginDestination } from "@/lib/identity/login-navigation";
import { currentActor,SESSION_COOKIE } from "@/lib/identity/session";
import { SiteTalentBrand, SiteTalentMark } from "@/components/SiteTalentBrand";
import RoleGuideLink from "@/components/RoleGuideLink";
import IdleTimeoutDialog from "@/components/IdleTimeoutDialog";
import { IDLE_REASON } from "@/lib/identity/idle-config";
import { Feedback, type Params } from "@/lib/identity/ui";
import { loginIdentifierField } from "@/lib/identity/login-identifier";

export const dynamic = "force-dynamic";

const formInput = "w-full min-w-0 rounded-xl border border-slate-300 bg-white px-4 py-3 text-base text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-violet-700 focus:ring-2 focus:ring-violet-700/25";

export default async function LoginPage({ searchParams }: { searchParams: Params }) {
  const status = await searchParams;
  const destination = loginDestination(status.next);
  const actor=await currentActor();
  if (actor) redirect(actor.role==="ASSESSOR"?"/assess":destination);
  const lms=lmsMode(), local=localIdentityEnabled();
  const workspace=workspaceLoginEnabled(), master=lmsMasterCatalogEnabled();
  const jar=await cookies();
  const requestedWorkspace=!lms&&(master || status.provider==="lms" || (status.provider===undefined &&
    (status[IDLE_REASON.param]===IDLE_REASON.value
      ? isWorkspaceToken(jar.get(SESSION_COOKIE)?.value??"")
      : parallelLmsEnabled())));
  const workspaceLogin=workspace&&requestedWorkspace;
  const opts=lms||workspaceLogin&&parallelLmsEnabled()?await readLmsOptions(!lms):null;
  const identifier = loginIdentifierField(lms||requestedWorkspace, opts?.emailEnabled === true);
  const switchQuery=destination!=="/operations"?"&next="+encodeURIComponent(destination):"";
  const remembered = local&&jar.has(REMEMBERED_BROWSER_COOKIE);
  return (
    <main className="flex min-h-[100svh] w-full items-start justify-center bg-[#f2f0f8] px-3 pb-6 pt-10 sm:items-center sm:p-8 lg:px-12 lg:py-10">
      {status[IDLE_REASON.param] === IDLE_REASON.value && <IdleTimeoutDialog />}
      <div className="w-full max-w-5xl overflow-hidden rounded-3xl border border-violet-100 bg-white shadow-[0_22px_65px_-34px_rgba(44,28,87,0.36)] lg:grid lg:min-h-[552px] lg:grid-cols-[minmax(0,0.93fr)_minmax(0,1.07fr)]">
        <aside aria-label="เกี่ยวกับ SiteTalent" className="relative overflow-hidden border-b border-violet-100 bg-violet-50 px-5 py-5 text-slate-950 sm:px-8 lg:flex lg:flex-col lg:border-0 lg:bg-[#2b1b51] lg:px-11 lg:py-10 lg:text-white">
          <SiteTalentBrand />
          <div className="relative z-10 mt-16 hidden lg:block">
            <p className="mb-3 text-[13px] font-semibold text-violet-200">สำหรับทีมงานประจำไซต์และส่วนกลาง</p>
            <p className="max-w-sm text-[34px] font-bold leading-[1.35] tracking-tight">จัดการแรงงาน<br />ตามโครงการได้ในที่เดียว</p>
            <p className="mt-5 max-w-[305px] text-base leading-relaxed text-violet-100">เปิดทะเบียน ประเมินทักษะ และติดตามการรับโอนแรงงานตามสิทธิ์ของคุณ</p>
          </div>
          <div className="hidden lg:block"><SiteTalentMark gridId="site-login-grid" /></div>
        </aside>
        <section aria-labelledby="login-title" className="flex min-w-0 flex-col justify-center px-5 pb-7 pt-7 sm:px-10 sm:py-11 lg:px-14 xl:px-16">
          <div className="mb-6">
            <h1 id="login-title" className="text-[28px] font-bold leading-tight text-slate-950 sm:text-[34px]">เข้าสู่ระบบ</h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">{(lms||workspaceLogin)?"ใช้บัญชี LMS เพื่อเข้า SiteTalent":requestedWorkspace?"ยังไม่เปิดให้ใช้บัญชี LMS ที่หน้านี้":local?"หน้านี้ใช้บัญชี SiteTalent เดิม ไม่ใช่รหัส LMS":"ยังไม่เปิดให้เข้าสู่ระบบ ติดต่อผู้ดูแล"}</p>
          </div>
          <Feedback error={status.error} notice={status.notice} />
          {workspace&&!master&&<Link className="mb-4 text-sm font-semibold text-violet-800 underline" href={requestedWorkspace?`/login?provider=legacy${switchQuery}`:`/login?provider=lms${switchQuery}`}>{requestedWorkspace?"ใช้บัญชี SiteTalent เดิม":"ใช้บัญชี LMS"}</Link>}
          {!workspace&&!master&&requestedWorkspace&&<Link className="mb-4 text-sm font-semibold text-violet-800 underline" href="/login">กลับไปใช้บัญชี SiteTalent เดิม</Link>}
          {local&&!requestedWorkspace&&<PasskeyControls mode="login" remembered={remembered} destination={destination} />}
          {(!requestedWorkspace||workspaceLogin)&&<form action="/api/identity/login" method="post" className="space-y-4">
            {workspaceLogin&&<input type="hidden" name="provider" value="lms" />}
            <input type="hidden" name="next" value={destination} />
            <div>
              <label htmlFor="login-email" className="mb-1.5 block text-sm font-semibold text-slate-800">{identifier.label}</label>
              <input id="login-email" className={formInput} name={identifier.name} type="text" inputMode={identifier.inputMode} autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={254} required />
            </div>
            <div>
              <label htmlFor="login-password" className="mb-1.5 block text-sm font-semibold text-slate-800">รหัสผ่าน</label>
              <input id="login-password" className={formInput} name="password" type="password" autoComplete="current-password" maxLength={256} required />
            </div>
            <button className="min-h-12 w-full rounded-xl bg-violet-700 px-4 py-3 text-base font-semibold text-white transition hover:bg-violet-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-700" type="submit" disabled={!lms&&!workspaceLogin&&!local}>เข้าสู่ระบบ</button>
          </form>}
          {((local&&!requestedWorkspace&&!parallelLmsEnabled())||(lms||workspaceLogin)&&opts?.registration)&&<div className="mt-5 flex flex-wrap items-baseline gap-x-2 border-t border-slate-200 pt-4 text-sm leading-relaxed text-slate-600">
            <span>ยังไม่มีบัญชี?</span>
            <Link className="rounded-sm font-semibold text-violet-800 underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-violet-700" href="/register" prefetch={false}>{lms||workspaceLogin?"ลงทะเบียนด้วยรหัสเชิญ LMS":"ลงทะเบียน"}</Link>
          </div>}
          <RoleGuideLink audience="admin" className="mt-1 self-start text-violet-800 focus-visible:outline-violet-700" />
          {assessmentEnabled()&&<Link href="/assess" prefetch={false} className="mt-3 inline-flex min-h-11 items-center self-start rounded-sm text-sm font-semibold text-violet-800 underline underline-offset-4">
            เสนอประเมินทักษะแรงงาน (ไม่ต้องเข้าสู่ระบบ)
          </Link>}
        </section>
      </div>
    </main>
  );
}
