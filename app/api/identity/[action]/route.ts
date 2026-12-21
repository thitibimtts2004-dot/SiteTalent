import { NextRequest, NextResponse } from "next/server";
import { lmsMode,localIdentityEnabled,lmsProjectCatalogEnabled } from "@/lib/identity/lms-mode";
import { LMS_SESSION_SECONDS,grantLmsAccountProjects,makeLmsInvitation,recordLmsActivity,registerInLms,revokeLmsSession,signInLms,signInLmsWorkspace } from "@/lib/identity/lms-session";
import { isWorkspaceToken,parallelLmsEnabled,workspaceLoginEnabled,lmsMasterCatalogEnabled } from "@/lib/identity/lms-workspace";
import { loginDestination } from "@/lib/identity/login-navigation";
import { readLoginIdentifier } from "@/lib/identity/login-identifier";
import { OpsError } from "@/lib/ops-contract";
import { isOpsMemoryMode } from "@/lib/ops-db";
import { SESSION_COOKIE, currentActor } from "@/lib/identity/session";
import {
  changePassword, claimOwnerSetup, login, normalizeEmail, register, revokeToken, saveAccount, saveProject, recordSessionActivity,
  SESSION_SECONDS, actorFromToken, takeAttempt, type AccountStatus,
} from "@/lib/identity/service";

import { passkeyOrigin, REMEMBERED_BROWSER_COOKIE, REMEMBERED_BROWSER_SECONDS } from "@/lib/identity/passkey-config";
import { startEnrollment, finishEnrollment, startPasskeyLogin, finishPasskeyLogin, forgetPasskeyBrowser, rememberedForAccount } from "@/lib/identity/passkey";

export const runtime = "nodejs";
const redirects: Record<string, string> = {
  login:"/login", register:"/register", logout:"/account", password:"/account",
  "owner-setup":"/setup-owner",
  "project-save":"/accounts", "lms-invite":"/accounts", "lms-project-grant":"/accounts", "user-save":"/accounts", activity:"/login",
};

const passkeyActions = new Set(["passkey-enroll-start","passkey-enroll-finish","passkey-login-start","passkey-login-finish","passkey-forget"]);
async function smallForm(request: NextRequest, limit=8192) {
  if (!request.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded") || !request.body) {
    throw new OpsError(400, "แบบฟอร์มไม่ถูกต้อง");
  }
  const reader=request.body.getReader(), decoder=new TextDecoder();
  let size=0, body="";
  while (true) {
    const chunk=await reader.read();
    if (chunk.done) break;
    size+=chunk.value.byteLength;
    if (size>limit) {
      void reader.cancel();
      throw new OpsError(400, "แบบฟอร์มใหญ่เกินกำหนด");
    }
    body+=decoder.decode(chunk.value,{stream:true});
  }
  return new URLSearchParams(body+decoder.decode());
}

export async function POST(request:NextRequest,{params}:{params:Promise<{action:string}>}) {
  const {action}=await params;
  const isPasskey=passkeyActions.has(action);
  const lms=lmsMode(), local=localIdentityEnabled(), master=lmsMasterCatalogEnabled();
  if ((!lms && !local) || (master&&!lms&&!parallelLmsEnabled())) return new NextResponse(null,{status:503,headers:{"Cache-Control":"no-store"}});
  if ((master && (isPasskey || ["owner-setup","password","user-save","project-save"].includes(action))) ||
      (!local && (isPasskey || ["owner-setup","password","user-save"].includes(action))) ||
      (!lms && !parallelLmsEnabled() && ["lms-invite","lms-project-grant"].includes(action))) return new NextResponse(null,{status:404,headers:{"Cache-Control":"no-store"}});
  if (!isPasskey && !Object.hasOwn(redirects,action)) return new NextResponse(null,{status:404});
  const rawOrigin=process.env.SITETALENT_AUTH_ORIGIN ?? request.nextUrl.origin;
  let expectedOrigin: string;
  const rejected=(status:number)=>new NextResponse(
    action==="login" ? status===403
      ? "ไม่สามารถส่งแบบฟอร์มจากหน้านี้ได้ กรุณากลับไปเปิดหน้าเข้าสู่ระบบ SiteTalent แล้วลองใหม่"
      : "หน้าเข้าสู่ระบบขัดข้อง กรุณาติดต่อผู้ดูแลระบบ"
      : null,
    {status,headers:{"Cache-Control":"private, no-store","Content-Type":"text/plain; charset=utf-8"}}
  );
  try { expectedOrigin=new URL(rawOrigin).origin; } catch { return rejected(500); }
  if ((isPasskey && passkeyOrigin()!==expectedOrigin) || request.headers.get("origin")!==expectedOrigin) return rejected(403);
  const insecureSynthetic=process.env.SITETALENT_OPS_TEST_MODE==="memory" &&
    /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(expectedOrigin);
  const cookieAttrs={httpOnly:true,secure:!insecureSynthetic,sameSite:"lax" as const,path:"/"};
  let workspaceLogin=false, legacyLogin=false;
  let loginTarget:ReturnType<typeof loginDestination>="/operations";
  const redirect=(path:string, key?:string, message?:string)=>{
    const url=new URL(path,expectedOrigin);
    if (key && message) url.searchParams.set(key,message);
    if (action==="login" && path==="/login" && loginTarget!=="/operations") url.searchParams.set("next",loginTarget);
    if (workspaceLogin && path==="/login") url.searchParams.set("provider","lms");
    else if (legacyLogin && path==="/login") url.searchParams.set("provider","legacy");
    const response=NextResponse.redirect(url,303);
    response.headers.set("Cache-Control","no-store");
    return response;
  };
  try {
    const form=await smallForm(request,isPasskey ? 24576 : 8192);
    const get=(k:string)=>form.get(k)??"";
    if (isPasskey) {
      const origin=expectedOrigin;
      const session=request.cookies.get(SESSION_COOKIE)?.value ?? "";
      if (isWorkspaceToken(session)) throw new OpsError(403,"เข้าสู่ระบบด้วยบัญชี LMS ใหม่เพื่อปลดล็อก");
      const browser=request.cookies.get(REMEMBERED_BROWSER_COOKIE)?.value;
      const json=(body:object)=>NextResponse.json(body,{headers:{"Cache-Control":"private, no-store"}});
      if (action==="passkey-forget") {
        if (!(await currentActor())) throw new OpsError(401,"กรุณาเข้าสู่ระบบก่อน");
        await forgetPasskeyBrowser(browser);
        const response=json({ok:true});
        response.cookies.set(REMEMBERED_BROWSER_COOKIE,"",{...cookieAttrs,maxAge:0});
        return response;
      }
      if (action==="passkey-enroll-start") return json(await startEnrollment({session,origin,password:get("password")}));
      if (action==="passkey-enroll-finish") {
        const token=await finishEnrollment({session,origin,existing:browser,response:JSON.parse(get("credential"))});
        const response=json({ok:true});
        response.cookies.set(REMEMBERED_BROWSER_COOKIE,token,{...cookieAttrs,maxAge:REMEMBERED_BROWSER_SECONDS});
        return response;
      }
      if (session && await currentActor()) throw new OpsError(409,"บัญชีเข้าสู่ระบบอยู่แล้ว กรุณากลับไปหน้าทะเบียน");
      if (action==="passkey-login-start") return json(await startPasskeyLogin(browser??"",origin));
      const token=await finishPasskeyLogin({browser:browser??"",origin,response:JSON.parse(get("credential"))});
      if (!token) throw new OpsError(401,"ใช้ Passkey ไม่ได้ กรุณาเข้าสู่ระบบด้วยรหัสผ่าน");
      const response=json({ok:true});
      response.cookies.set(SESSION_COOKIE,token,{...cookieAttrs,maxAge:SESSION_SECONDS});
      return response;
    }
    if (action==="activity") {
      const headers={"Cache-Control":"private, no-store"};
      const token=request.cookies.get(SESSION_COOKIE)?.value;
      const age=get("ageMs");
      if (!/^\d{1,5}$/.test(age)) return NextResponse.json({ error:"ข้อมูลกิจกรรมไม่ถูกต้อง" },{status:400,headers});
      const idle=token ? await ((lms||isWorkspaceToken(token))?recordLmsActivity(token,Number(age)):recordSessionActivity(token,Number(age))) : null;
      return idle ? NextResponse.json(idle,{headers})
        : NextResponse.json({ error:"เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่" },{status:401,headers});
    }
    if (action==="owner-setup") {
      if (get("password")!==get("confirmPassword")) throw new OpsError(400,"รหัสผ่านทั้งสองช่องไม่ตรงกัน");
      await claimOwnerSetup(get("token"),get("password"));
      return redirect("/login","notice","ตั้งรหัสผ่านบัญชีผู้ดูแลแล้ว กรุณาเข้าสู่ระบบ");
    }
    if (action==="login") {
      loginTarget=loginDestination(get("next"));
      workspaceLogin=(master||get("provider")==="lms")&&!lms;
      legacyLogin=!workspaceLogin&&parallelLmsEnabled();
      if (workspaceLogin && !workspaceLoginEnabled()) throw new OpsError(403,"ยังไม่เปิดใช้บัญชี LMS ใน SiteTalent");
      const identifier=readLoginIdentifier(form,lms||workspaceLogin);
      if (lms||workspaceLogin) {
        await takeAttempt(`lms:login:${identifier.toLowerCase()}`,12);
        const {token,actor}=await (workspaceLogin?signInLmsWorkspace:signInLms)(identifier,get("password"));
        const response=redirect(actor.role==="ASSESSOR"?"/assess":loginTarget);
        response.cookies.set(SESSION_COOKIE,token,{...cookieAttrs,maxAge:LMS_SESSION_SECONDS});
        if (!workspaceLogin) response.cookies.set(REMEMBERED_BROWSER_COOKIE,"",{...cookieAttrs,maxAge:0});
        return response;
      }
      const token=await login({email:identifier,password:get("password")});
      const response=redirect(loginTarget);
      const prior=request.cookies.get(REMEMBERED_BROWSER_COOKIE)?.value;
      if (prior) {
        const a=await actorFromToken(token);
        if (!a || !(await rememberedForAccount(prior,a.id))) {
          await forgetPasskeyBrowser(prior);
          response.cookies.set(REMEMBERED_BROWSER_COOKIE,"",{...cookieAttrs,maxAge:0});
        }
      }
      response.cookies.set(SESSION_COOKIE,token,{...cookieAttrs,maxAge:SESSION_SECONDS});
      return response;
    }
    if (action==="register") {
      if (get("password")!==get("confirmPassword")) throw new OpsError(400,"รหัสผ่านทั้งสองช่องไม่ตรงกัน");
      const email=normalizeEmail(get("email"));
      if (lms||parallelLmsEnabled()) {
        workspaceLogin=!lms;
        await takeAttempt(`lms:register:${email}`,6);
        await registerInLms({username:get("username"),email,password:get("password"),name:get("displayName"),code:get("code").trim()});
        return redirect("/login","notice","บัญชี LMS พร้อมใช้งานแล้ว กรุณาเข้าสู่ระบบ");
      }
      await takeAttempt(`register:${email}`,6);
      await register({email,displayName:get("displayName"),password:get("password"),projectId:get("projectId")});
      return redirect("/login","notice","ส่งคำขอแล้ว กรุณารอผู้ดูแลระบบอนุมัติก่อนเข้าใช้");
    }
    if (action==="logout") {
      const token=request.cookies.get(SESSION_COOKIE)?.value;
      workspaceLogin=!!token&&isWorkspaceToken(token);
      if (token) await ((lms||workspaceLogin)?revokeLmsSession(token):revokeToken(token));
      if (local&&!workspaceLogin) await forgetPasskeyBrowser(request.cookies.get(REMEMBERED_BROWSER_COOKIE)?.value);
      const response=redirect("/login","notice","ออกจากระบบแล้ว");
      if (!workspaceLogin) response.cookies.set(REMEMBERED_BROWSER_COOKIE,"",{...cookieAttrs,maxAge:0});
      response.cookies.set(SESSION_COOKIE,"",{...cookieAttrs,maxAge:0});
      return response;
    }
    if (action==="lms-project-grant") {
      await grantLmsAccountProjects(request.cookies.get(SESSION_COOKIE)?.value??"",get("uid").trim(),form.getAll("projectLocationIds"));
      return redirect("/accounts","notice","เพิ่มสิทธิ์โครงการใน LMS แล้ว");
    }
    if (action==="lms-invite") {
      const {code,expiresAt}=await makeLmsInvitation(request.cookies.get(SESSION_COOKIE)?.value??"",{
        mode:get("mode"),email:get("email"),uid:get("uid").trim(),employeeId:get("employeeId"),
        department:get("department"),roleId:get("roleId"),emailVerifiedOutOfBand:get("verified")==="yes",
        projectLocationIds:form.getAll("projectLocationIds").flatMap(ids=>ids.split(",")).map(id=>id.trim()).filter(Boolean),
      });
      return new NextResponse(`<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>รหัสเชิญเข้า LMS</title><main><h1>รหัสเชิญเข้า LMS</h1><p>ส่งรหัสนี้ให้เจ้าของอีเมลที่ตรวจสอบแล้วในช่องทางส่วนตัวเท่านั้น</p><p><code>${code}</code></p><p>หมดอายุ ${new Intl.DateTimeFormat("th-TH",{dateStyle:"short",timeStyle:"short",timeZone:"Asia/Bangkok"}).format(expiresAt)} น. เวลาไทย</p><a href="/accounts">กลับไปจัดการโครงการ</a></main></html>`,{
        headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"private, no-store","Referrer-Policy":"no-referrer","X-Frame-Options":"DENY","X-Robots-Tag":"noindex","Content-Security-Policy":"default-src 'none'; frame-ancestors 'none'; base-uri 'none'"},
      });
    }
    const user=await currentActor();
    if (!user) return redirect("/login","error","กรุณาเข้าสู่ระบบก่อน");
    if (action==="password") {
      if (user.projectScope==="LMS_MAPPED") throw new OpsError(403,"แก้รหัสผ่านใน LMS เท่านั้น");
      if (get("newPassword")!==get("confirmPassword")) throw new OpsError(400,"รหัสผ่านใหม่ทั้งสองช่องไม่ตรงกัน");
      await changePassword(user,get("oldPassword"),get("newPassword"));
      const response=redirect("/login","notice","เปลี่ยนรหัสผ่านแล้ว กรุณาเข้าสู่ระบบใหม่");
      response.cookies.set(REMEMBERED_BROWSER_COOKIE,"",{...cookieAttrs,maxAge:0});
      response.cookies.set(SESSION_COOKIE,"",{...cookieAttrs,maxAge:0});
      return response;
    }
    if (user.role!=="ORG_ADMIN") return new NextResponse(null,{status:403});
    if (user.projectScope==="LMS_MAPPED" && (action==="project-save" || action==="user-save")) throw new OpsError(403,"จัดการบัญชีและโครงการใน LMS เท่านั้น");
    if (action==="project-save") {
      if(lms&&(!isOpsMemoryMode()||lmsProjectCatalogEnabled()))throw new OpsError(409,"แก้ทะเบียนโครงการผ่าน LMS เท่านั้น");
      await saveProject(user,{id:get("id"),name:get("name"),active:get("active")==="yes",legacySiteName:get("legacySiteName")});
      return redirect("/accounts","notice","บันทึกโครงการแล้ว");
    }
    await saveAccount(user,{userId:get("userId"),status:get("status") as AccountStatus,projectIds:form.getAll("projectIds")});
    return redirect("/accounts","notice","บันทึกสิทธิ์บัญชีแล้ว");
  } catch (e) {
    if (isPasskey) return NextResponse.json({error:e instanceof OpsError ? e.message : "ไม่สามารถยืนยัน Passkey ได้ กรุณาลองใหม่หรือใช้รหัสผ่าน"},
      {status:e instanceof OpsError ? e.status : e instanceof SyntaxError ? 400 : 503,headers:{"Cache-Control":"private, no-store"}});
    if (action==="activity") return NextResponse.json({error:"ตรวจสอบเซสชันไม่ได้"},{status:e instanceof OpsError ? e.status : 503,headers:{"Cache-Control":"private, no-store"}});
    const message=e instanceof OpsError ? e.message : "ไม่สามารถดำเนินการได้ กรุณาลองใหม่หรือติดต่อผู้ดูแลระบบ";
    return redirect(redirects[action],"error",message);
  }
}
