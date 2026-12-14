"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { assessmentRequest } from "@/lib/assessment/client";
import { MAX_PORTRAIT_UPLOAD, PORTRAIT_ACCEPT, type AssessCredential, type ProposeResult, type ScorePatch } from "@/lib/assessment/contracts";
import { SKILLS } from "@/lib/skills";
import { SKILL_STATUS_LABELS } from "@/lib/skillStatus";

const field="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 text-base text-slate-950";
const primary="min-h-11 rounded-lg bg-violet-700 px-4 py-2 font-semibold text-white hover:bg-violet-800 focus-visible:ring-2 focus-visible:ring-violet-800 focus-visible:ring-offset-2 disabled:opacity-50";
const subtle="min-h-11 rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-800";
const blank:AssessCredential={kind:"COMPANY",code:"",accessCode:""};

export default function ProposalForm() {
  const [credential,setCredential]=useState<AssessCredential>(blank);
  const [pickedWorker,setPickedWorker]=useState<{identityHint:string;projectName:string}|null>(null);
  const [scores,setScores]=useState<ScorePatch>({});
  const [photo,setPhoto]=useState<File|null>(null);
  const [result,setResult]=useState<ProposeResult|null>(null);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const picker=useRef<HTMLInputElement>(null);
  const start=useRef<HTMLSelectElement>(null);
  const picked=useRef<HTMLHeadingElement>(null);
  const sent=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{if(pickedWorker)picked.current?.focus();if(result)sent.current?.focus();},[pickedWorker,result]);

  function reset(){setCredential(blank);setPickedWorker(null);setScores({});setPhoto(null);setResult(null);setError("");requestAnimationFrame(()=>start.current?.focus());}
  async function check(e:FormEvent<HTMLFormElement>){
    e.preventDefault();setBusy(true);setError("");
    try{const r=await assessmentRequest<{identityHint:string;projectName:string}>("preview",credential);setPickedWorker(r);}
    catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();setBusy(true);setError("");
    try{
      const form=new FormData(); for(const [k,v] of Object.entries(credential))form.set(k,v);
      form.set("skills",JSON.stringify(scores));
      form.set("note",new FormData(e.currentTarget).get("note")??"");
      if(photo)form.set("photo",photo);
      const response=await assessmentRequest<ProposeResult>("submit",form);
      setCredential(blank);setPickedWorker(null);setScores({});setPhoto(null);setResult(response);
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  return <div className="space-y-4">
    {error&&<p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-950">{error}</p>}
    {result?<div className="space-y-3">
      <h2 ref={sent} tabIndex={-1} className="text-xl font-bold text-emerald-900">ส่งข้อเสนอแล้ว</h2>
      {result.skills&&<p>คะแนนทักษะ: รอผู้ดูแลอนุมัติ</p>}
      {result.photo&&<p>รูปแรงงาน: รอผู้ดูแลอนุมัติ</p>}
      <p className="text-sm text-slate-700">ทะเบียนจริงยังไม่เปลี่ยนจนกว่าผู้ดูแลจะตรวจแต่ละรายการ</p>
      <button className={subtle} onClick={reset}>เริ่มใหม่</button>
    </div>:pickedWorker?<form onSubmit={submit} className="space-y-4">
      <h2 ref={picked} tabIndex={-1} className="rounded-lg bg-violet-50 p-3 font-semibold text-violet-950">โครงการ: {pickedWorker.projectName}</h2>
      <p className="break-words text-sm text-slate-700">รหัสแรงงาน {credential.code} · ชื่อขึ้นต้น {pickedWorker.identityHint} · ข้อเสนอจะส่งให้ผู้ดูแลโครงการนี้</p>
      <fieldset>
        <legend className="font-semibold">คะแนนที่ต้องการเสนอ</legend>
        <p className="mt-1 text-sm text-slate-600">เลือกเฉพาะทักษะที่ประเมินจริง เว้นช่องที่ไม่ต้องการเปลี่ยน ระบบไม่ใช้ 0 แทนช่องว่าง</p>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">{SKILLS.map(({id,label})=><label key={id} className="rounded-lg border border-slate-200 p-2 text-sm font-medium">
          {label}
          <select className={field} value={scores[id]??""} onChange={e=>{const v=e.target.value;setScores(old=>{
            const next={...old}; if(v==="")delete next[id];else next[id]=Number(v) as 0|1|2; return next;
          });}}>
            <option value="">ไม่เสนอ (คงเดิม)</option>
            {[0,1,2].map(v=><option key={v} value={v}>{SKILL_STATUS_LABELS[String(v) as "0"|"1"|"2"]}</option>)}
          </select>
        </label>)}</div>
      </fieldset>
      <label className="block text-sm font-medium">หมายเหตุสำหรับคะแนน
        <textarea className={field} name="note" rows={2} maxLength={300} placeholder="เช่น อธิบายงานที่สังเกต ไม่ใส่เลขบัตรหรือข้อมูลติดต่อ" />
      </label>
      <section aria-labelledby="photo-title" className="space-y-2 rounded-xl border border-slate-200 p-3">
        <h3 id="photo-title" className="font-semibold">เสนอรูปแรงงาน (ไม่บังคับ)</h3>
        <p className="text-sm text-slate-600">ใช้รูปคนนี้ที่ได้รับอนุญาตเท่านั้น ไม่แนบรูปบัตรหรือเอกสารส่วนตัว · JPG, PNG, WebP ไม่เกิน 6 MB รูปส่งให้ผู้ดูแลเท่านั้น</p>
        <input ref={picker} hidden type="file" accept={PORTRAIT_ACCEPT} onChange={e=>{
          const f=e.target.files?.[0]??null; if(f && f.size>MAX_PORTRAIT_UPLOAD){setError("รูปต้องมีขนาดไม่เกิน 6 MB");e.target.value="";setPhoto(null);}
          else {setPhoto(f);setError("");}
        }} />
        <div className="flex flex-wrap gap-2">
          <button className={subtle} type="button" onClick={()=>picker.current?.click()}>{photo?"เปลี่ยนรูป":"เลือกรูป"}</button>
          {photo&&<button className={subtle} type="button" onClick={()=>{setPhoto(null);if(picker.current)picker.current.value="";}}>เอารูปออก</button>}
        </div>
        {photo&&<p className="break-all text-sm text-slate-700">{photo.name}</p>}
      </section>
      <div className="flex flex-wrap gap-2">
        <button className={primary} disabled={busy||(!photo&&!Object.keys(scores).length)}>{busy?"กำลังส่ง…":"ส่งให้ผู้ดูแลตรวจ"}</button>
        <button type="button" className={subtle} disabled={busy} onClick={reset}>เลือกแรงงานใหม่</button>
      </div>
    </form>:<form onSubmit={check} className="space-y-4">
      <p className="text-sm leading-relaxed text-slate-700">กรอกรหัสแรงงานและรหัสเสนอครั้งเดียวที่ผู้ดูแลไซต์ให้มา ระบบไม่เปิดรายชื่อหรือรูปให้ค้นหาจากรหัสพนักงานเพียงอย่างเดียว</p>
      <label className="block text-sm font-medium">ประเภทแรงงาน
        <select ref={start} className={field} value={credential.kind} onChange={e=>setCredential({...credential,kind:e.target.value as AssessCredential["kind"]})}>
          <option value="COMPANY">แรงงานบริษัท</option><option value="CONTRACTOR">แรงงานผู้รับเหมา</option>
        </select>
      </label>
      <label className="block text-sm font-medium">รหัสแรงงาน
        <input className={field} value={credential.code} onChange={e=>setCredential({...credential,code:e.target.value})} required maxLength={64} autoComplete="off" autoCapitalize="characters" spellCheck={false}/>
      </label>
      <label className="block text-sm font-medium">รหัสเสนอครั้งเดียว
        <input className={field} value={credential.accessCode} onChange={e=>setCredential({...credential,accessCode:e.target.value})} type="password" required maxLength={80} autoComplete="off" spellCheck={false}/>
      </label>
      <button className={primary} disabled={busy}>{busy?"กำลังตรวจสอบ…":"ยืนยันรหัสแรงงาน"}</button>
    </form>}
  </div>;
}
