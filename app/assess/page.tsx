import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { currentSession } from "@/lib/identity/session";
import SessionIdleGuard from "@/lib/identity/SessionIdleGuard";
import { assessmentEnabled, codeOnlyAssessmentEnabled } from "@/lib/assessment/availability";

export const dynamic = "force-dynamic";
import ProposalForm from "./proposal-form";

export const metadata: Metadata = {
  title:"เสนอประเมินทักษะแรงงาน | SiteTalent",
  description:"ส่งข้อเสนอให้ผู้ดูแลโครงการตรวจ",
  robots:{index:false,follow:false},
  referrer:"no-referrer",
};

export default async function AssessPage() {
  if (!assessmentEnabled()) notFound();
  const codeOnly=codeOnlyAssessmentEnabled();
  const session=codeOnly ? await currentSession() : null;
  return <>{session && <SessionIdleGuard initial={session.idle}/>}<ProposalForm codeOnly={codeOnly} managed={!!session} /></>;
}
