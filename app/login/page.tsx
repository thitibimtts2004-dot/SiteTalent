import Link from "next/link";
import { redirect } from "next/navigation";
import { assessmentEnabled } from "@/lib/assessment/availability";
import { currentActor } from "@/lib/identity/session";
import IdleTimeoutDialog from "@/components/IdleTimeoutDialog";
import { IDLE_REASON } from "@/lib/identity/idle-config";
import { Feedback, type Params } from "@/lib/identity/ui";

export const dynamic = "force-dynamic";

const formInput = "w-full min-w-0 rounded-xl border border-slate-300 bg-white px-4 py-3 text-base text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-violet-700 focus:ring-2 focus:ring-violet-700/25";

function Brand() {
  return (
    <div className="flex items-center gap-3">
      <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-xl bg-violet-700 font-bold text-white lg:bg-white/15 lg:ring-1 lg:ring-white/25">
        <svg viewBox="0 0 24 24" fill="none" className="size-6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 20h16M6 20V9l6-5 6 5v11M9 11h2m2 0h2m-6 4h2m2 0h2" />
        </svg>
      </span>
      <div className="min-w-0">
        <p className="text-lg font-bold leading-tight">SiteTalent</p>
        <p className="mt-0.5 text-xs font-medium text-slate-600 lg:text-violet-200">ระบบจัดการแรงงานโครงการก่อสร้าง</p>
      </div>
    </div>
  );
}

function SiteMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 400 230" fill="none" className="pointer-events-none absolute -bottom-5 -right-8 h-[230px] w-[400px] max-w-none">
      <defs>
        <pattern id="site-login-grid" width="24" height="24" patternUnits="userSpaceOnUse">
          <path d="M24 0H0v24" stroke="#c4b5fd" strokeOpacity=".18" />
        </pattern>
      </defs>
      <rect width="400" height="230" fill="url(#site-login-grid)" />
      <path d="M82 206V121l75-43 74 43v85M231 159l78-45 72 42v50M157 79V41l47-28 47 28v112M82 121l75 44 74-44m-74 44v42m0-166 47 28 47-28m-47 28v35m27 55 78 44 72-47m-72 47v9M52 206h336" stroke="#ddd6fe" strokeOpacity=".68" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="m157 78 47 27 47-27m-94 87 0 40m74-84v84m78-90v88" stroke="#a78bfa" strokeOpacity=".7" strokeDasharray="4 5" />
      <path d="M58 171h12m-6-6v12m268-97h12m-6-6v12M268 36h12m-6-6v12" stroke="#f4bf90" strokeOpacity=".95" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export default async function LoginPage({ searchParams }: { searchParams: Params }) {
  if (await currentActor()) redirect("/operations");
  const status = await searchParams;
  return (
    <main className="flex min-h-[100svh] w-full items-start justify-center bg-[#f2f0f8] px-3 pb-6 pt-10 sm:items-center sm:p-8 lg:px-12 lg:py-10">
      {status[IDLE_REASON.param] === IDLE_REASON.value && <IdleTimeoutDialog />}
      <div className="w-full max-w-5xl overflow-hidden rounded-3xl border border-violet-100 bg-white shadow-[0_22px_65px_-34px_rgba(44,28,87,0.36)] lg:grid lg:min-h-[552px] lg:grid-cols-[minmax(0,0.93fr)_minmax(0,1.07fr)]">
        <aside aria-label="เกี่ยวกับ SiteTalent" className="relative overflow-hidden border-b border-violet-100 bg-violet-50 px-5 py-5 text-slate-950 sm:px-8 lg:flex lg:flex-col lg:border-0 lg:bg-[#2b1b51] lg:px-11 lg:py-10 lg:text-white">
          <Brand />
          <div className="relative z-10 mt-16 hidden lg:block">
            <p className="mb-3 text-[13px] font-semibold text-violet-200">สำหรับทีมงานประจำไซต์และส่วนกลาง</p>
            <p className="max-w-sm text-[34px] font-bold leading-[1.35] tracking-tight">จัดการแรงงาน<br />ตามโครงการได้ในที่เดียว</p>
            <p className="mt-5 max-w-[305px] text-base leading-relaxed text-violet-100">เปิดทะเบียน ประเมินทักษะ และติดตามการรับโอนแรงงานตามสิทธิ์ของคุณ</p>
          </div>
          <div className="hidden lg:block"><SiteMark /></div>
        </aside>
        <section aria-labelledby="login-title" className="flex min-w-0 flex-col justify-center px-5 pb-7 pt-7 sm:px-10 sm:py-11 lg:px-14 xl:px-16">
          <div className="mb-6">
            <h1 id="login-title" className="text-[28px] font-bold leading-tight text-slate-950 sm:text-[34px]">เข้าสู่ระบบ</h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">ใช้อีเมลที่ลงทะเบียนไว้เพื่อเข้าโครงการของคุณ</p>
          </div>
          <Feedback error={status.error} notice={status.notice} />
          <form action="/api/identity/login" method="post" className="space-y-4">
            <div>
              <label htmlFor="login-email" className="mb-1.5 block text-sm font-semibold text-slate-800">อีเมล</label>
              <input id="login-email" className={formInput} name="email" type="email" inputMode="email" autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={254} required />
            </div>
            <div>
              <label htmlFor="login-password" className="mb-1.5 block text-sm font-semibold text-slate-800">รหัสผ่าน</label>
              <input id="login-password" className={formInput} name="password" type="password" autoComplete="current-password" maxLength={256} required />
            </div>
            <button className="min-h-12 w-full rounded-xl bg-violet-700 px-4 py-3 text-base font-semibold text-white transition hover:bg-violet-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-700" type="submit">เข้าสู่ระบบ</button>
          </form>
          <div className="mt-5 flex flex-wrap items-baseline gap-x-2 border-t border-slate-200 pt-4 text-sm leading-relaxed text-slate-600">
            <span>ยังไม่มีบัญชี?</span>
            <Link className="rounded-sm font-semibold text-violet-800 underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-violet-700" href="/register" prefetch={false}>ลงทะเบียน</Link>
          </div>
          {assessmentEnabled()&&<Link href="/assess" prefetch={false} className="mt-3 inline-flex min-h-11 items-center self-start rounded-sm text-sm font-semibold text-violet-800 underline underline-offset-4">
            เสนอประเมินทักษะแรงงาน (ไม่ต้องเข้าสู่ระบบ)
          </Link>}
        </section>
      </div>
    </main>
  );
}
