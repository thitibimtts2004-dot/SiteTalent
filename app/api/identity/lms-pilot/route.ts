import { NextRequest, NextResponse } from "next/server";
import { OpsError } from "@/lib/ops-contract";
import { readLmsPilot } from "@/lib/identity/lms-pilot";
import { proveLmsPilot } from "@/lib/identity/lms-session";
import { takeAttempt } from "@/lib/identity/service";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer","X-Robots-Tag":"noindex",
  "X-Frame-Options":"DENY","Content-Security-Policy":"default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
  "Content-Type":"text/html; charset=utf-8"};
function result(status:number,message:string) {
  return new NextResponse('<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>ผลทดสอบ LMS | SiteTalent</title><main><h1>'+
    message+'</h1><p><a href="/login/lms-pilot">กลับหน้าทดสอบ</a></p></main></html>',{status,headers});
}
export async function POST(req:NextRequest) {
  const pilot=readLmsPilot();
  if (!pilot) return new NextResponse(null,{status:404,headers});
  const expected=process.env.SITETALENT_AUTH_ORIGIN ||
    (process.env.SITETALENT_OPS_TEST_MODE==="memory"?req.nextUrl.origin:"https://sitetalent--sitetalent-b9bb5.asia-southeast1.hosted.app");
  if (req.headers.get("origin")!==expected) return new NextResponse(null,{status:403,headers});
  if (!req.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded")||!req.body)
    return new NextResponse(null,{status:400,headers});
  try {
    const reader=req.body.getReader(), decoder=new TextDecoder();
    let size=0,data="";
    for(;;){
      const part=await reader.read();
      if(part.done)break;
      size+=part.value.length;
      if(size>4096){void reader.cancel();return new NextResponse(null,{status:413,headers});}
      data+=decoder.decode(part.value,{stream:true});
    }
    const form=new URLSearchParams(data+decoder.decode());
    const username=form.get("username")?.trim().toLowerCase(), password=form.get("password");
    if (!username || username!==pilot.username || !password || form.getAll("username").length!==1 ||
        form.getAll("password").length!==1) throw new OpsError(401,"Account rejected");
    await takeAttempt("lms:pilot:"+pilot.uid,6);
    await proveLmsPilot(username,password);
    return result(200,"ยืนยันบัญชี LMS เดียวกันสำเร็จ เทสต์นี้ยังไม่เปิดสิทธิ์เข้า Workspace");
  } catch(e) {
    const status=e instanceof OpsError?e.status:503;
    return result(status,status===429?"ลองหลายครั้งเกินไป กรุณารอแล้วลองใหม่":"ยังยืนยันบัญชี LMS ไม่สำเร็จ");
  }
}
