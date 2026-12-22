const audience="https://lms-backend-515109143375.asia-southeast1.run.app/api/auth/sitetalent/project-active";
const companyPhotosAudience="https://lms-backend-515109143375.asia-southeast1.run.app/api/auth/sitetalent/company-photos";

function workloadToken(target: string) {
 const metadataUrl="http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity?audience="+encodeURIComponent(target);
 let cached:{token:string;reuseUntil:number}|null=null;
 let pending:Promise<string>|null=null;
 /** Uses the existing runtime service identity. Never called by the browser. */
 return async function tokenForAudience():Promise<string> {
  if(cached&&Date.now()<cached.reuseUntil)return cached.token;
  if(!pending)pending=(async()=>{
    const response=await fetch(metadataUrl,{headers:{"Metadata-Flavor":"Google"},redirect:"error",
      cache:"no-store",signal:AbortSignal.timeout(2500)});
    if(!response.ok||response.headers.get("Metadata-Flavor")!=="Google")throw new Error("Workload identity unavailable");
    const token=(await response.text()).trim();
    if(token.length>8192||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw new Error("Workload identity unavailable");
    const claims=JSON.parse(Buffer.from(token.split(".")[1],"base64url").toString("utf8"));
    // This unverified claim is used only for short cache expiry. The LMS independently verifies the signature and claims.
    if(!Number.isSafeInteger(claims.exp)||claims.exp*1000<Date.now()+30_000)throw new Error("Workload identity unavailable");
    cached={token,reuseUntil:Math.min(Date.now()+5*60_000,claims.exp*1000-30_000)};
    return token;
  })().finally(()=>{pending=null});
  return pending;
}
}
export const lmsWorkloadStatusToken=workloadToken(audience);
export const lmsCompanyPhotosWorkloadToken=workloadToken(companyPhotosAudience);

export const lmsCompanyTransfersWorkloadToken=workloadToken("https://lms-backend-515109143375.asia-southeast1.run.app/api/auth/sitetalent/company-transfers");

export const lmsCompanyAssessmentsWorkloadToken=workloadToken("https://lms-backend-515109143375.asia-southeast1.run.app/api/auth/sitetalent/company-assessments");

export const lmsCompanyAssessmentInboxWorkloadToken=workloadToken("https://lms-backend-515109143375.asia-southeast1.run.app/api/auth/sitetalent/company-assessment-inbox");
