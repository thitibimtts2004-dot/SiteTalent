import { notFound } from "next/navigation";
import { localIdentityEnabled } from "@/lib/identity/lms-mode";
import LocalSetup from "./local-setup";
export const dynamic="force-dynamic";
export default function Page() {
  if (!localIdentityEnabled()) notFound();
  return <LocalSetup/>;
}
