import Link from "next/link";
import { redirect,notFound } from "next/navigation";
import { currentSession } from "@/lib/identity/session";
import WorkspaceShell from "@/components/WorkspaceShell";
import CompanyTransfers from "./ui";
export const dynamic="force-dynamic";

export default async function CompanyTransfersPage(){
  if(process.env.SITETALENT_COMPANY_TRANSFERS_ENABLED!=="true")notFound();
  const session=await currentSession();
  if(!session)redirect("/login?provider=lms&next=%2Fcompany-transfers");
  return <WorkspaceShell actor={session.actor} idle={session.idle}>
    <main className="mx-auto max-w-5xl space-y-4 px-4 py-5">
      <Link href="/operations" className="underline">ทะเบียนแรงงาน</Link>
      <h1 className="text-2xl font-semibold">โอนย้ายแรงงานบริษัท</h1>
      <p>แรงงานจะอยู่โครงการเดิมจนกว่าโครงการปลายทางจะกดรับ</p>
      <CompanyTransfers/>
    </main>
  </WorkspaceShell>;
}
