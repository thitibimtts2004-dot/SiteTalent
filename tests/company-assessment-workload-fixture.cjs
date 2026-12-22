// Loopback-only Next.js fixture, never loaded by the application or deployment.
const local=/^http:\/\/127\.0\.0\.1:[1-9][0-9]{1,4}$/;
if(process.env.SITETALENT_OPS_TEST_MODE!=="memory"||!local.test(process.env.SITETALENT_LMS_ORIGIN??"")||
  !local.test(process.env.SITETALENT_AUTH_ORIGIN??""))throw new Error("Refusing to stub workload identity outside loopback memory fixture");
const fetchReal=globalThis.fetch;
globalThis.fetch=async function(input,init) {
  const url=new URL(input instanceof Request?input.url:input);
  if(url.hostname==="metadata.google.internal"&&/\/company-assessments?$|\/company-assessment-inbox$/.test(url.searchParams.get("audience")??"")) {
    const encoded=Buffer.from(JSON.stringify({exp:Math.trunc(Date.now()/1000)+3600})).toString("base64url");
    return new Response("fixture."+encoded+".fixture",{headers:{"Metadata-Flavor":"Google"}});
  }
  return fetchReal(input,init);
};
