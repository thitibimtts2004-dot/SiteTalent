"use client";
import { useEffect, useState, useRef } from "react";
import AppDialog from "@/components/AppDialog";
import { assessmentRequest } from "@/lib/assessment/client";
import type { CompanyInboxCandidate, CompanyInboxClaim, CompanyInboxQueue, CompanyInboxStaffAction } from "@/lib/assessment/company-inbox-contract";
import type { ScorePatch } from "@/lib/assessment/contracts";
import { SKILLS } from "@/lib/skills";
import { skillStatusLabel } from "@/lib/skillStatus";

const button="min-h-11 rounded-xl border border-violet-300 px-3 py-2 text-sm font-semibold text-violet-950 hover:bg-violet-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-700 disabled:opacity-50";
const emph=button+" border-violet-700 bg-violet-700 text-white hover:bg-violet-800";
const call=<T,>(body:CompanyInboxStaffAction,signal?:AbortSignal)=>assessmentRequest<T>("company-inbox-review",body,signal);
const date=(s:string)=>{const d=new Date(s);return Number.isFinite(d.valueOf())?new Intl.DateTimeFormat("th-TH",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Bangkok"}).format(d):"ไม่ระบุ";};
export default function CompanySkillInbox({projectId,close}:{projectId:string;close:()=>void}) {
  const [queue,setQueue]=useState<CompanyInboxQueue|null>(null),[claim,setClaim]=useState<CompanyInboxClaim|null>(null);
  const [candidate,setCandidate]=useState<CompanyInboxCandidate|null>(null),[looked,setLooked]=useState(false);
  const [scores,setScores]=useState<ScorePatch>({}),[confirmed,setConfirmed]=useState(false),[reject,setReject]=useState(false);
  const [busy,setBusy]=useState(false),[version,refresh]=useState(0),[error,setError]=useState(""),[notice,setNotice]=useState("");
  const working=useRef(false),lookup=useRef<AbortController|null>(null);
  useEffect(()=>{
    const request=new AbortController();
    setQueue(null);
    call<CompanyInboxQueue>({action:"queue",projectId},request.signal)
      .then(result=>{if(!request.signal.aborted)setQueue(result);})
      .catch(e=>{if(!request.signal.aborted)setError((e as Error).message);});
    const discard=()=>{request.abort();lookup.current?.abort();setQueue(null);setClaim(null);setCandidate(null);setConfirmed(false);setScores({});};
    window.addEventListener("pagehide",discard);
    return ()=>{request.abort();lookup.current?.abort();window.removeEventListener("pagehide",discard);};
  },[projectId,version]);
  function clear() {
    setClaim(null);setCandidate(null);setConfirmed(false);setLooked(false);setReject(false);setScores({});setError("");
  }
  function choose(item:CompanyInboxClaim) {
    setClaim(item);setCandidate(null);setConfirmed(false);setLooked(false);setReject(false);setScores(item.skills);setError("");setNotice("");
  }
  async function verify() {
    if(!claim||working.current)return;
    working.current=true;setBusy(true);setError("");setLooked(false);setConfirmed(false);setCandidate(null);
    const request=new AbortController();
    lookup.current=request;
    try {
      const result=await call<{worker:CompanyInboxCandidate|null}>({action:"candidate",projectId,claimId:claim.claimId},request.signal);
      if(!request.signal.aborted){setLooked(true);setCandidate(result.worker);}
    } catch(e){if(!request.signal.aborted)setError((e as Error).message);}
    finally {working.current=false;if(!request.signal.aborted)setBusy(false);}
  }
  async function decide(decision:"APPROVE"|"REJECT") {
    if(!claim||working.current|| (decision==="APPROVE"&&(!candidate||!confirmed)))return;
    working.current=true;setBusy(true);setError("");setNotice("");
    try {
      const body:CompanyInboxStaffAction=decision==="APPROVE"&&candidate?{
        action:"decide",projectId,claimId:claim.claimId,decision:"APPROVE",confirmIdentity:true,
        workerId:candidate.workerId,workerVersion:candidate.workerVersion,revision:candidate.revision,skills:scores,
      }:{action:"decide",projectId,claimId:claim.claimId,decision:"REJECT"};
      const result=await call<{decision:"APPROVE"|"REJECT"}>(body);
      if(result.decision!==decision)throw new Error("ยังยืนยันผลการตรวจไม่ได้");
      clear();
      setNotice(decision==="APPROVE"?"อนุมัติและบันทึกคะแนนในทะเบียน LMS แล้ว":"ปิดข้อเสนอโดยไม่บันทึกคะแนนแล้ว");
      refresh(x=>x+1);
    } catch(e) {
      // Require a fresh queue and identity check after any uncertain write.
      clear();setQueue(null);setError((e as Error).message+" ให้โหลดคิวใหม่เพื่อตรวจสถานะก่อนทำซ้ำ");
    } finally {working.current=false;setBusy(false);}
  }
  return <AppDialog title="ข้อเสนอแรงงานบริษัทจากผู้ไม่เข้าสู่ระบบ" close={close} closeDisabled={busy} wide>
    <div className="space-y-4">
      <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">รหัสทั้งหมดเป็นข้อมูลที่ผู้เสนอพิมพ์เอง ยังไม่ได้ผูกกับแรงงาน ตรวจชื่อและรหัสในทะเบียนก่อนอนุมัติ ถ้ายืนยันไม่ได้ให้ปิดข้อเสนอและขอให้ส่งใหม่</p>
      {error&&<p role="alert" className="rounded-lg bg-rose-50 p-3 text-rose-900">{error}</p>}
      {notice&&<p role="status" className="rounded-lg bg-emerald-50 p-3 text-emerald-900">{notice}</p>}
      {!claim?<section aria-label="คิวข้อเสนอจากผู้ไม่เข้าสู่ระบบ" className="space-y-3">
        {!queue&&!error&&<p role="status">กำลังโหลดคิว…</p>}
        {queue&&!queue.claims.length&&<p>ไม่มีข้อเสนอรอตรวจในโครงการนี้</p>}
        {queue&&queue.claims.length>0&&<ul className="space-y-2">{queue.claims.map(item=><li className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3" key={item.claimId}>
          <div className="min-w-0 break-words"><p className="font-semibold">รหัสแรงงานที่ผู้เสนอระบุ: {item.workerCode}</p>
            <p className="text-sm">รหัสผู้เสนอ: {item.proposerEmployeeCode} · {date(item.submittedAt)}</p></div>
          <button type="button" aria-label={`เปิดข้อเสนอรหัส ${item.workerCode}`} className={button} onClick={()=>choose(item)}>เปิดข้อเสนอ</button>
        </li>)}</ul>}
        {queue?.truncated&&<p className="text-sm">แสดงชุดล่าสุด เมื่อตรวจแล้วให้โหลดใหม่เพื่อดูรายการต่อไป</p>}
        <button type="button" className={button} disabled={busy||(!queue&&!error)} onClick={()=>{setError("");refresh(x=>x+1);}}>โหลดคิวใหม่</button>
      </section>:<section className="space-y-3" aria-label="ตรวจรายละเอียดข้อเสนอ">
        <h3 className="break-words font-semibold">รหัสแรงงานที่ผู้เสนอระบุ: {claim.workerCode}</h3>
        <p className="break-words text-sm">รหัสผู้เสนอ: {claim.proposerEmployeeCode} · {date(claim.submittedAt)}</p>
        {claim.note&&<p className="whitespace-pre-line break-words text-sm">หมายเหตุผู้เสนอ: {claim.note}</p>}
        <ul className="list-inside list-disc text-sm">{SKILLS.filter(s=>claim.skills[s.id]!==undefined).map(s=><li key={s.id}>{s.label}: {skillStatusLabel(claim.skills[s.id])}</li>)}</ul>
        <button type="button" className={button} disabled={busy||reject} onClick={()=>void verify()}>ตรวจรหัสในทะเบียน LMS</button>
        {looked&&!candidate&&<p role="status" className="rounded-lg bg-amber-50 p-3 text-sm">ระบุแรงงานรายเดียวจากข้อมูลนี้ไม่ได้ หรือทะเบียนเปลี่ยนแล้ว ห้ามอนุมัติข้อเสนอนี้</p>}
        {candidate&&<div className="space-y-3 rounded-lg border border-violet-200 bg-violet-50 p-3">
          <h4 className="break-words font-semibold">พบในทะเบียน: {candidate.name}</h4>
          <p className="break-words text-sm">รหัส {candidate.code} · {candidate.position||"ยังไม่ระบุตำแหน่ง"}</p>
          <div className="grid gap-2 sm:grid-cols-2">{SKILLS.filter(s=>claim.skills[s.id]!==undefined).map(s=><label key={s.id} className="text-sm">{s.label} (เดิม {skillStatusLabel(candidate.skills[s.id])})
            <select aria-label={"คะแนนที่จะอนุมัติ "+s.label} value={scores[s.id]} disabled={busy||reject} className="mt-1 block min-h-11 w-full rounded-lg border bg-white p-2" onChange={e=>{
              const level=Number(e.target.value) as 0|1|2;setScores(old=>({...old,[s.id]:level}));setConfirmed(false);
            }}>{([0,1,2] as const).map(n=><option key={n} value={n}>{skillStatusLabel(n)}</option>)}</select>
          </label>)}</div>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={confirmed} disabled={busy||reject} onChange={e=>setConfirmed(e.target.checked)}/>
            ยืนยันว่าชื่อและรหัสนี้ตรงกับแรงงานที่ถูกประเมิน และคะแนนถูกต้อง
          </label>
          <button type="button" className={emph} disabled={!confirmed||busy||reject} onClick={()=>void decide("APPROVE")}>อนุมัติและบันทึกคะแนน</button>
        </div>}
        {reject?<div role="group" aria-label="ยืนยันปิดข้อเสนอ" className="space-y-2">
          <p>ยืนยันปิดข้อเสนอนี้โดยไม่บันทึกคะแนนหรือไม่?</p>
          <button type="button" className={emph} disabled={busy} onClick={()=>void decide("REJECT")}>ยืนยันปิดข้อเสนอ</button>
          <button type="button" className={button} disabled={busy} onClick={()=>setReject(false)}>ยังไม่ปิด</button>
        </div>:<div className="flex flex-wrap gap-2">
          <button type="button" className={button} disabled={busy} onClick={()=>{setConfirmed(false);setReject(true);}}>ปิดข้อเสนอโดยไม่บันทึกคะแนน</button>
          <button type="button" className={button} disabled={busy} onClick={clear}>กลับไปที่คิว</button>
        </div>}
      </section>}
    </div>
  </AppDialog>;
}
