import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { currentSession } from "@/lib/identity/session";
import SessionIdleGuard from "@/lib/identity/SessionIdleGuard";
import { overlayProjectLabels } from "@/lib/identity/lms-project-catalog";
import { opsStore } from "@/lib/ops-db";
import { canAccessProject, type OpsProject } from "@/lib/ops-contract";
import { assessmentEnabled, codeOnlyAssessmentEnabled, companyAssessmentInboxEnabled, companyAssessmentMode } from "@/lib/assessment/availability";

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
  const projects=session ? overlayProjectLabels(await opsStore().list<OpsProject>("projects",{active:true}),session.projectDisplays)
    .filter(p=>p.active&&canAccessProject(session.actor,p.id)&&(!session.projectDisplays||session.actor.projectIds.includes(p.id))).map(({id,name})=>({id,name}))
    .sort((a,b)=>a.name.localeCompare(b.name,"th")) : [];
  return <>{session && <SessionIdleGuard initial={session.idle}/>}{session?.departmentCode&&<div className="mx-auto max-w-4xl px-4 pt-4"><Link href="/department" prefetch={false} className="underline">ดูรายชื่อในสังกัด {session.departmentCode}</Link></div>}<ProposalForm defaultProjectId={session?.defaultProjectId} codeOnly={codeOnly} canonicalCompany={companyAssessmentMode()!=="OFF"} companyAllActive={companyAssessmentMode()==="ALL_ACTIVE"} companyInbox={companyAssessmentInboxEnabled()} managed={!!session} assessorOnly={session?.actor.role==="ASSESSOR"} projects={projects} /></>;
}
