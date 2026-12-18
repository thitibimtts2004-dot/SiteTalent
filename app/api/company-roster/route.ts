import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { getLmsCompanyRoster } from "@/lib/identity/lms-session";
import { SESSION_COOKIE } from "@/lib/identity/session";
import { OpsError } from "@/lib/ops-contract";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store"};
export async function GET(req:NextRequest) {
  const projects=req.nextUrl.searchParams.getAll("projectId");
  if (projects.length!==1 || !/^(?:\*|[A-Za-z0-9_-]{1,128})$/.test(projects[0])) {
    return NextResponse.json({error:"กรุณาเลือกโครงการ"}, {status:400,headers});
  }
  const token=(await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return NextResponse.json({error:"กรุณาเข้าสู่ระบบก่อน"}, {status:401,headers});
  try {
    return NextResponse.json(await getLmsCompanyRoster(token,projects[0]==="*"?null:projects[0]),{headers});
  } catch(e) {
    const status=e instanceof OpsError?e.status:503;
    return NextResponse.json({error:status<500&&e instanceof OpsError?e.message:"อ่านทะเบียนแรงงานบริษัทจาก LMS ไม่ได้ กรุณาลองใหม่"}, {status,headers});
  }
}
