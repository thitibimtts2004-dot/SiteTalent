import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE } from "@/lib/identity/session";
import { requestLmsCompanyTransfer } from "@/lib/identity/lms-session";
import { OpsError } from "@/lib/ops-contract";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store"};
const reply=(error:string,status:number)=>NextResponse.json({error},{headers,status});
export async function POST(req:NextRequest){
  if(process.env.SITETALENT_COMPANY_TRANSFERS_ENABLED!=="true")return reply("ยังไม่เปิดระบบโอนแรงงานบริษัท",404);
  if(req.headers.get("sec-fetch-site")==="cross-site"||req.headers.get("content-type")?.split(";")[0]!=="application/json")return reply("คำขอไม่ถูกต้อง",400);
  const token=(await cookies()).get(SESSION_COOKIE)?.value;
  if(!token)return reply("กรุณาเข้าสู่ระบบ SiteTalent",401);
  const reader=req.body?.getReader(),parts:Uint8Array[]=[];
  if(!reader)return reply("คำขอไม่ถูกต้อง",400);
  let size=0,input:Record<string,unknown>;
  try{
    while(true){
      const t=await reader.read();
      if(t.done)break;
      size+=t.value.byteLength;
      if(size>8192){await reader.cancel();return reply("คำขอมีขนาดใหญ่เกินกำหนด",413);}
      parts.push(t.value);
    }
    input=JSON.parse(Buffer.concat(parts).toString("utf8"));
    if(!input||typeof input!=="object"||Array.isArray(input))return reply("คำขอไม่ถูกต้อง",400);
  }catch{return reply("คำขอไม่ถูกต้อง",400);}
  try{return NextResponse.json(await requestLmsCompanyTransfer(token,input),{headers});}
  catch(e){return e instanceof OpsError&&e.status<500?reply(e.message,e.status):reply("เชื่อมทะเบียน LMS ไม่ได้ กรุณาลองใหม่",503);}
}
