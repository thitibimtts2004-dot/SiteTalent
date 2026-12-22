"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import AppDialog from "@/components/AppDialog";
import { assessmentRequest } from "@/lib/assessment/client";
import type { CompanyAssessmentAction, CompanyAssessmentDetails } from "@/lib/assessment/company-contract";
import type { ScorePatch } from "@/lib/assessment/contracts";
import { SKILLS } from "@/lib/skills";
import { skillStatusLabel } from "@/lib/skillStatus";

const button="inline-flex min-h-11 items-center rounded-xl border border-violet-300 px-3 py-2 text-sm font-semibold text-violet-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-700 disabled:opacity-50";
const primary=button+" border-violet-700 bg-violet-700 text-white";
const field="mt-1 block min-h-11 w-full rounded-xl border border-slate-300 bg-white px-2 text-base";
const date=(value:string)=>{const d=new Date(value);return Number.isFinite(d.valueOf())?new Intl.DateTimeFormat("th-TH",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Bangkok"}).format(d):"ไม่ระบุ";};
const call=(body:CompanyAssessmentAction,signal?:AbortSignal)=>assessmentRequest<CompanyAssessmentDetails>("company-skill",body,signal);

function Scores({title,scores}:{title:string;scores:ScorePatch}) {
  return <fieldset className="rounded-xl border p-3">
    <legend className="px-1 font-semibold">{title}</legend>
    <dl className="grid gap-2 sm:grid-cols-2">{SKILLS.map(({id,label})=><div key={id} className="rounded-lg bg-slate-50 p-2">
      <dt className="font-medium">{label}</dt><dd className="text-sm text-slate-700">{skillStatusLabel(scores[id])}</dd>
    </div>)}</dl>
  </fieldset>;
}

export default function CompanySkillDialog({worker,mode,close}:{worker:{id:string;projectId:string;name:string;code:string;active:boolean};mode:"assessment"|"history";close:()=>void}) {
  const [data,setData]=useState<CompanyAssessmentDetails|null>(null);
  const [scores,setScores]=useState<ScorePatch>({});
  const [review,setReview]=useState<ScorePatch>({});
  const [note,setNote]=useState(""),[reviewNote,setReviewNote]=useState("");
  const [busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[refresh,setRefresh]=useState(0);
  const [error,setError]=useState(""),[notice,setNotice]=useState("");
  const [decision,setDecision]=useState<"APPROVE"|"REJECT"|null>(null);
  const write=useRef(false);
  const ref={projectId:worker.projectId,workerId:worker.id};
  useEffect(()=>{
    const abort=new AbortController();
    setLoading(true);setError("");setData(null);setDecision(null);
    call({action:"details",projectId:worker.projectId,workerId:worker.id},abort.signal).then(next=>{
      if(!abort.signal.aborted){setData(next);setReview(next.pending?.skills??{});setReviewNote("");}
    }).catch(e=>{if(!abort.signal.aborted)setError((e as Error).message);}).finally(()=>{
      if(!abort.signal.aborted)setLoading(false);
    });
    function discard(){abort.abort();setData(null);setScores({});setNote("");setReview({});setReviewNote("");setDecision(null);}
    window.addEventListener("pagehide",discard);
    return ()=>{abort.abort();window.removeEventListener("pagehide",discard);};
  },[worker.id,worker.projectId,refresh]);

  async function submit(body:CompanyAssessmentAction,success:string) {
    if(write.current)return;
    write.current=true;setBusy(true);setError("");setNotice("");
    try {
      const next=await call(body);
      setData(next);setReview(next.pending?.skills??{});setReviewNote("");setDecision(null);
      setScores({});setNote("");setNotice(success);
    } catch(e) {
      setError((e as Error).message+" หากไม่แน่ใจว่าระบบบันทึกแล้ว ให้ตรวจสถานะล่าสุดก่อนส่งใหม่");
      // A proposal may have committed before the response was lost; do not offer a blind retry.
      setData(null);setDecision(null);
    } finally {write.current=false;setBusy(false);}
  }
  function propose(e:FormEvent) {
    e.preventDefault();
    if(!worker.active||!data?.canPropose||data.pending||!Object.keys(scores).length)return;
    void submit({action:"propose",...ref,revision:data.revision,workerVersion:data.workerVersion,skills:scores,note},"ส่งข้อเสนอแล้ว รอผู้ดูแลตรวจ");
  }
  function decide() {
    if(!data?.pending||!data.canDecide||!decision)return;
    void submit({action:"decide",...ref,proposalId:data.pending.proposalId,decision,
      ...(decision==="APPROVE"?{skills:review}:{}),note:reviewNote},
      decision==="APPROVE"?"อนุมัติและบันทึกผลประเมินแล้ว":"ไม่อนุมัติข้อเสนอ ผลประเมินเดิมไม่เปลี่ยน");
  }

  return <AppDialog title={mode==="history"?"ประวัติการประเมินทักษะ":"ดูและประเมินทักษะ"} close={close} closeDisabled={busy} wide>
    <div className="space-y-4">
      <header className="break-words rounded-xl bg-violet-50 p-3">
        <h3 className="font-bold">{worker.name}</h3><p className="text-sm">รหัส {worker.code} · แรงงานบริษัท</p>
      </header>
      {loading&&<p role="status">กำลังโหลดผลประเมินจาก LMS…</p>}
      {notice&&<p role="status" className="rounded-lg bg-emerald-50 p-3 text-emerald-900">{notice}</p>}
      {error&&<div className="space-y-2"><p role="alert" className="rounded-lg bg-rose-50 p-3 text-rose-900">{error}</p>
        <button type="button" className={button} onClick={()=>setRefresh(x=>x+1)} disabled={busy||loading}>ตรวจสถานะล่าสุด</button>
      </div>}
      {data&&mode==="history"&&<section aria-label="รายการประวัติการประเมิน" className="space-y-2">
        <p className="text-sm text-slate-700">แสดงรายการล่าสุดที่ปิดแล้ว</p>
        {!data.history.length&&<p>ยังไม่มีประวัติผลประเมิน</p>}
        {data.history.map(item=><article key={item.proposalId} className="space-y-2 rounded-xl border p-3">
          <p className="font-semibold">{item.decision==="APPROVE"?"อนุมัติ":"ไม่อนุมัติ"} · {date(item.decidedAt)}</p>
          {item.note&&<p className="whitespace-pre-line break-words text-sm">หมายเหตุผู้เสนอ: {item.note}</p>}
          {item.reviewNote&&<p className="whitespace-pre-line break-words text-sm">หมายเหตุผู้ตรวจ: {item.reviewNote}</p>}
          <ul className="list-inside list-disc text-sm">{SKILLS.filter(s=>item.skills[s.id]!==undefined).map(s=><li key={s.id}>{s.label}: {skillStatusLabel(item.skills[s.id])}</li>)}</ul>
        </article>)}
      </section>}
      {data&&mode==="assessment"&&<>
        <Scores title="ผลประเมินที่อนุมัติแล้ว" scores={data.skills}/>
        {data.pending&&<section className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-3" aria-label="ข้อเสนอรอตรวจ">
          <h3 className="font-semibold">ข้อเสนอรอตรวจ</h3>
          <p className="text-sm">เสนอเมื่อ {date(data.pending.proposedAt)}</p>
          {data.pending.proposerEmployeeCode&&<p className="text-sm break-words">รหัสผู้เสนอ (ตามที่ระบุ): {data.pending.proposerEmployeeCode}</p>}
          {data.pending.note&&<p className="whitespace-pre-line break-words text-sm">หมายเหตุผู้เสนอ: {data.pending.note}</p>}
          <div className="grid gap-2 sm:grid-cols-2">{SKILLS.filter(s=>data.pending?.skills[s.id]!==undefined).map(s=><label key={s.id} className="min-w-0 text-sm">{s.label} (เสนอ {skillStatusLabel(data.pending?.skills[s.id])})
            {data.canDecide&&<select aria-label={"ตรวจคะแนน "+s.label} value={review[s.id]} className={field} disabled={busy||Boolean(decision)} onChange={e=>setReview(old=>({...old,[s.id]:Number(e.target.value) as 0|1|2}))}>
              {([0,1,2] as const).map(n=><option key={n} value={n}>{skillStatusLabel(n)}</option>)}
            </select>}
          </label>)}</div>
          {data.canDecide&&<>
            <label className="block text-sm font-medium">หมายเหตุผู้ตรวจ (ไม่บังคับ)<textarea className={field} rows={2} value={reviewNote} onChange={e=>setReviewNote(e.target.value)} maxLength={300} disabled={busy||Boolean(decision)}/></label>
            {decision?<div className="space-y-2" role="group" aria-label="ยืนยันผลการตรวจ">
              <p>{decision==="APPROVE"?"ยืนยันบันทึกคะแนนลงทะเบียนประเมินหรือไม่?":"ยืนยันไม่อนุมัติข้อเสนอนี้หรือไม่?"}</p>
              <div className="flex flex-wrap gap-2"><button type="button" className={primary} disabled={busy} onClick={decide}>ยืนยัน{decision==="APPROVE"?"อนุมัติ":"ไม่อนุมัติ"}</button><button type="button" className={button} disabled={busy} onClick={()=>setDecision(null)}>กลับ</button></div>
            </div>:<div className="flex flex-wrap gap-2">
              <button type="button" className={primary} disabled={busy} onClick={()=>setDecision("APPROVE")}>อนุมัติ</button>
              <button type="button" className={button} disabled={busy} onClick={()=>setDecision("REJECT")}>ไม่อนุมัติ</button>
            </div>}
          </>}
        </section>}
        {worker.active&&data.canPropose&&!data.pending&&<form onSubmit={propose} className="space-y-3">
          <fieldset disabled={busy} className="rounded-xl border p-3">
            <legend className="px-1 font-semibold">เสนอผลประเมินทักษะ</legend>
            <p className="text-sm text-slate-600">เลือกเฉพาะข้อที่ประเมิน ข้อที่เว้นไว้จะคงคะแนนเดิม</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">{SKILLS.map(s=><label className="min-w-0 text-sm" key={s.id}>{s.label}
              <select aria-label={"เสนอคะแนน "+s.label} className={field} value={scores[s.id]??""} onChange={e=>{const value=e.target.value;setScores(previous=>{
                const next={...previous};if(value==="")delete next[s.id];else next[s.id]=Number(value) as 0|1|2;return next;});}}>
                <option value="">ไม่เสนอ (คงเดิม)</option>
                {([0,1,2] as const).map(n=><option key={n} value={n}>{skillStatusLabel(n)}</option>)}
              </select></label>)}</div>
            <label className="mt-3 block text-sm font-medium">หมายเหตุผู้เสนอ (ไม่บังคับ)<textarea className={field} rows={2} value={note} onChange={e=>setNote(e.target.value)} maxLength={300}/></label>
          </fieldset>
          <button className={primary} disabled={busy||!Object.keys(scores).length}>{busy?"กำลังส่ง…":"ส่งให้ผู้ดูแลตรวจ"}</button>
        </form>}
      </>}
    </div>
  </AppDialog>;
}
