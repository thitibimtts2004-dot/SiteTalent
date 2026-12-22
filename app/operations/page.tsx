import { lmsMasterCatalogEnabled } from "@/lib/identity/lms-workspace";
import Link from "next/link";
import { redirect } from "next/navigation";
import { companyAssessmentRouting, linkedCompanyAssessmentProject } from "@/lib/assessment/company-routing";
import { currentSession } from "@/lib/identity/session";
import WorkspaceShell from "@/components/WorkspaceShell";
import { canAccessProject, type OpsProject } from "@/lib/ops-contract";
import { overlayProjectLabels } from "@/lib/identity/lms-project-catalog";
import { opsStore } from "@/lib/ops-db";
import { assessmentEnabled, codeOnlyAssessmentEnabled, companyAssessmentEnabled, companyAssessmentInboxEnabled } from "@/lib/assessment/availability";
import { companyLmsHandoff } from "@/lib/workforce/company-native-lms";
import { workerCompanyName } from "@/lib/assessment/photo-stage";
import Operations from "./ui";
import { rosterPilotProjects } from "@/lib/company-roster-device-cache";

export const dynamic = "force-dynamic";

export default async function OperationsPage() {
  const session = await currentSession();
  if (!session) redirect("/login");
  const { actor, idle } = session;
  if (actor.role==="ASSESSOR") redirect("/assess");
  const localProjects=await opsStore().list<OpsProject & {lmsSourceId?:string}>("projects",{active:true});
  const active = overlayProjectLabels(localProjects,session.projectDisplays)
    .filter(p=>p.active).sort((a,b) => a.name.localeCompare(b.name,"th"));
  // Other project names and IDs are needed solely to select a transfer destination.
  const options = active.filter(p=>actor.projectScope!=="LMS_MAPPED" || canAccessProject(actor,p.id)).map(({ id, name }) => ({ id, name }));
  const managed = active.filter((p) => canAccessProject(actor,p.id)&&(!session.projectDisplays||actor.projectIds.includes(p.id))).map(({ id, name, legacySiteName }) => ({
    id, name, hasLegacy: Boolean(legacySiteName),
  }));
  const companySkillProjects=companyAssessmentEnabled()&&actor.projectScope==="LMS_MAPPED"
    ? localProjects.filter(p=>managed.some(m=>m.id===p.id)) : [];
  const companySkillWriteProjects=companySkillProjects.filter(p=>companyAssessmentRouting(p)==="CANONICAL").map(p=>p.id);
  const companySkillReadProjects=companySkillProjects.filter(p=>Boolean(linkedCompanyAssessmentProject(p))).map(p=>p.id);
  const pilotProjects=actor.projectScope==="LMS_MAPPED"?rosterPilotProjects().filter(id=>managed.some(project=>project.id===id)):[];
  const companyTransferProjects=process.env.SITETALENT_COMPANY_TRANSFERS_ENABLED==="true"&&actor.projectScope==="LMS_MAPPED"
    ? localProjects.flatMap(p=>p.lmsSourceId&&managed.some(m=>m.id===p.id)?[{id:p.id,lmsId:p.lmsSourceId}]:[]) : [];
  return (
    <WorkspaceShell actor={actor} idle={idle}>
    <div className="mx-auto w-full max-w-7xl space-y-5 px-4 py-5 sm:px-7">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-950">จัดการแรงงานรายโครงการ</h1>
          <p className="mt-1 text-sm text-slate-600">{actor.displayName} · {actor.role === "ORG_ADMIN" ? "ผู้ดูแลส่วนกลาง" : "ผู้ดูแลไซต์"}</p>
        </div>
        {process.env.SITETALENT_COMPANY_TRANSFERS_ENABLED==="true"&&actor.projectScope==="LMS_MAPPED"&&
          <Link href="/company-transfers" className="rounded-xl border px-4 py-2">โอนย้ายแรงงานบริษัท</Link>}
        {session.departmentCode&&<Link href="/department" prefetch={false} className="underline">ดูรายชื่อในสังกัด {session.departmentCode}</Link>}
        {assessmentEnabled()&&<Link href="/assess" prefetch={false}
          className="inline-flex min-h-11 items-center rounded-xl border border-violet-200 bg-white px-4 py-2 text-sm font-semibold text-violet-800 hover:bg-violet-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-700">เสนอประเมินทักษะแรงงาน</Link>}
      </header>
      <Operations key={JSON.stringify([actor.id, actor.role, session.defaultProjectId, managed.map(p=>p.id).sort()])} projects={options} managed={managed} defaultProjectId={session.defaultProjectId} allowAllProjects={actor.role==="ORG_ADMIN"} assessmentTools={assessmentEnabled()} codeOnlyAssessment={codeOnlyAssessmentEnabled()} companyIntakeUrl={companyLmsHandoff("COMPANY")} companyRosterFromLms={lmsMasterCatalogEnabled()} companySkillTools={companyAssessmentEnabled()&&actor.projectScope==="LMS_MAPPED"} companyInboxTools={companyAssessmentInboxEnabled()&&actor.projectScope==="LMS_MAPPED"} companySkillWriteProjects={companySkillWriteProjects} companySkillReadProjects={companySkillReadProjects} companyTransferProjects={companyTransferProjects} companyCacheAccount={pilotProjects.length?actor.id:undefined} companyCacheProjects={pilotProjects} companyName={workerCompanyName({kind:"COMPANY",contractor:""})??undefined} />
    </div>
    </WorkspaceShell>
  );
}
