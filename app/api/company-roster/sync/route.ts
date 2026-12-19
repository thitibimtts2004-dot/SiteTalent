import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { parseRosterCursor, rosterPilotEnabled, rosterPilotProjects, validRosterProject } from "@/lib/company-roster-device-cache";
import { readAuthorizedCompanyRosterPilot } from "@/lib/identity/lms-session";
import { SESSION_COOKIE } from "@/lib/identity/session";
import { OpsError } from "@/lib/ops-contract";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store"};
const fail=(error:string,status:number)=>NextResponse.json({error},{headers,status});
export async function POST(req:NextRequest) {
  if(!rosterPilotEnabled())return fail("ยังไม่เปิดแคชทะเบียนแรงงานบริษัท",404);
  const token=(await cookies()).get(SESSION_COOKIE)?.value;
  if(!token)return fail("กรุณาเข้าสู่ระบบก่อน",401);
  if(req.headers.get("content-type")?.split(";")[0]?.trim()!=="application/json")return fail("กรุณาเลือกโครงการ",400);
  const reader=req.body?.getReader();
  if(!reader)return fail("กรุณาเลือกโครงการ",400);
  let body:unknown, length=0;
  const parts:Uint8Array[]=[];
  try{
    while(true){
      const chunk=await reader.read();
      if(chunk.done)break;
      length+=chunk.value.byteLength;
      if(length>1024){await reader.cancel();return fail("กรุณาเลือกโครงการ",400);}
      parts.push(chunk.value);
    }
    body=JSON.parse(Buffer.concat(parts).toString("utf8"));
  }catch{return fail("กรุณาเลือกโครงการ",400);}
  if(!body||typeof body!=="object"||Array.isArray(body))return fail("กรุณาเลือกโครงการ",400);
  const {projectId,cursor}=body as Record<string,unknown>;
  const parsedCursor=cursor===null?null:parseRosterCursor(cursor);
  if(Object.keys(body).length!==2||!validRosterProject(projectId)||(cursor!==null&&!parsedCursor))return fail("กรุณาเลือกโครงการ",400);
  if(!rosterPilotProjects().includes(projectId))return fail("ยังไม่เปิดแคชทะเบียนแรงงานบริษัทสำหรับโครงการนี้",404);
  try{
    const result=await readAuthorizedCompanyRosterPilot(token,projectId,parsedCursor);
    return NextResponse.json(result,{headers});
  }catch(error){
    const status=error instanceof OpsError?error.status:503;
    return fail(status<500&&error instanceof OpsError?error.message:"อ่านทะเบียนแรงงานบริษัทจาก LMS ไม่ได้ กรุณาลองใหม่",status);
  }
}
