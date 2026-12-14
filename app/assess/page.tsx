import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { assessmentEnabled } from "@/lib/assessment/availability";

export const dynamic = "force-dynamic";
import ProposalForm from "./proposal-form";

export const metadata: Metadata = {
  title:"เสนอประเมินทักษะแรงงาน | SiteTalent",
  description:"ส่งข้อเสนอให้ผู้ดูแลโครงการตรวจ โดยไม่ต้องมีบัญชี",
  robots:{index:false,follow:false},
  referrer:"no-referrer",
};

export default function AssessPage() {
  if (!assessmentEnabled()) notFound();
  return <main className="min-h-[100svh] bg-[#f2f0f8] px-3 py-6 sm:px-6 sm:py-10">
    <div className="mx-auto grid max-w-4xl overflow-hidden rounded-3xl border border-violet-100 bg-white shadow-sm md:grid-cols-[260px_minmax(0,1fr)]">
      <aside className="bg-[#2b1b51] px-5 py-6 text-violet-100 sm:px-8 md:py-9">
        <p className="font-bold text-white">SiteTalent</p>
        <p className="mt-2 text-sm">ส่งให้ผู้ดูแลโครงการตรวจ โดยไม่ต้องเข้าสู่ระบบ</p>
        <Link href="/login" prefetch={false} className="mt-4 inline-flex min-h-11 items-center rounded-lg border border-violet-300/60 px-3 text-sm font-semibold text-white">สำหรับผู้ดูแล: เข้าสู่ระบบ</Link>
      </aside>
      <section className="min-w-0 space-y-4 p-5 sm:p-8">
        <h1 className="text-2xl font-bold text-slate-950">เสนอประเมินทักษะแรงงาน</h1>
        <ProposalForm />
      </section>
    </div>
  </main>;
}
