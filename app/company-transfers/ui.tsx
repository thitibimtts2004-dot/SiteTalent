"use client";
import {useEffect,useRef,useState} from "react";

type Project={id:string;name:string};
type Worker={id:string;code:string;name:string;position:string};
type Order={id:string;source:string;destination:string;reason:string;codes:string[]};
type Queue={outgoing:Order[];incoming:Order[]};
type Scope={managed:Project[];destinations:Project[];pilotProjects:string[]};
const button="min-h-11 rounded-lg border border-slate-400 bg-white px-3 py-1 disabled:opacity-50";
const field="min-h-11 w-full rounded-lg border border-slate-400 bg-white px-3 py-1";
const failText="เชื่อม LMS ไม่ได้ หากยืนยันไปแล้วให้ลองตรวจสอบใบเดิม ไม่ต้องสร้างใบใหม่";
async function call<T>(body:object,signal?:AbortSignal):Promise<T>{
  const res=await fetch("/api/company-transfers",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),cache:"no-store",signal});
  const data=await res.json();
  if(!res.ok)throw new Error(data?.error??failText);
  return data as T;
}
const errorText=(e:unknown)=>e instanceof Error?e.message:failText;

export default function CompanyTransfers(){
  const [scope,setScope]=useState<Scope>(),[source,setSource]=useState(""),[destination,setDestination]=useState(""),[reason,setReason]=useState("");
  const [workers,setWorkers]=useState<Worker[]>([]),[queue,setQueue]=useState<Queue>(),[selected,setSelected]=useState<string[]>([]);
  const [q,setQ]=useState(""),[busy,setBusy]=useState(false),[loading,setLoading]=useState(false);
  const [error,setError]=useState(""),[notice,setNotice]=useState(""),[version,refresh]=useState(0);
  const [confirm,setConfirm]=useState<{order:Order;decision:"ACCEPT"|"REJECT"|"CANCEL"}>();
  const [retryCreate,setRetryCreate]=useState(false);
  const requestId=useRef<string|null>(null),inFlight=useRef(false);
  useEffect(()=>{
    const abort=new AbortController();
    call<Scope>({action:"scope"},abort.signal).then(v=>{
      setScope(v);
      const preferred=new URLSearchParams(window.location.search).get("project");
      const candidate=v.managed.find(p=>p.id===preferred)?.id ?? (v.managed.length===1?v.managed[0].id:"");
      setSource(candidate);
    },e=>{if(!abort.signal.aborted)setError(errorText(e));});
    return ()=>abort.abort();
  },[]);
  useEffect(()=>{
    if(!source)return;
    const abort=new AbortController();
    setLoading(true);
    Promise.all([call<{workers:Worker[]}>({action:"roster",projectId:source},abort.signal),call<Queue>({action:"queue",projectId:source},abort.signal)])
      .then(([data,orders])=>{if(!abort.signal.aborted){setWorkers(data.workers);setQueue(orders);}},e=>{
        if(!abort.signal.aborted){setWorkers([]);setQueue(undefined);setError(errorText(e));}
      }).finally(()=>{if(!abort.signal.aborted)setLoading(false);});
    return ()=>abort.abort();
  },[source,version]);
  async function create(){
    if(inFlight.current||!source||!destination||!reason.trim()||!selected.length)return;
    inFlight.current=true;setBusy(true);setError("");setNotice("");
    requestId.current??=crypto.randomUUID();
    try{
      await call({action:"request",source,destination,reason,workerIds:selected,orderId:requestId.current});
      setNotice("ส่งใบโอนแล้ว แรงงานยังอยู่ที่ต้นทาง");setRetryCreate(false);requestId.current=null;
      setSelected([]);setReason("");refresh(n=>n+1);
    }catch(e){setRetryCreate(true);setError(errorText(e));}
    finally{inFlight.current=false;setBusy(false);}
  }
  async function decide(){
    if(!confirm||inFlight.current)return;
    inFlight.current=true;setBusy(true);setError("");setNotice("");
    try{
      const v=await call<{status:string}>({action:"decide",projectId:confirm.decision==="CANCEL"?confirm.order.source:confirm.order.destination,orderId:confirm.order.id,decision:confirm.decision});
      if(v.status==="ACCEPTED"&&typeof BroadcastChannel!=="undefined"){
        try{const c=new BroadcastChannel("sitetalent-company-transfer-v1");
          c.postMessage({kind:"company-transfer-accepted",source:confirm.order.source,destination:confirm.order.destination});c.close();
        }catch{/* acceptance is already confirmed; reopening the roster still reads authoritative data */}
      }
      setNotice(v.status==="ACCEPTED"?"รับโอนและอัปเดตทะเบียน LMS แล้ว":v.status==="CANCELLED"?"ยกเลิกใบโอนแล้ว แรงงานยังอยู่ที่ต้นทาง":"ไม่รับโอน แรงงานยังอยู่ที่ต้นทาง");
      setConfirm(undefined);refresh(n=>n+1);
    }catch(e){setError(errorText(e));}
    finally{inFlight.current=false;setBusy(false);}
  }
  const name=(id:string)=>scope?.destinations.find(p=>p.id===id)?.name??id;
  const filtered=workers.filter(w=>[w.name,w.code,w.position].some(s=>s.toLowerCase().includes(q.trim().toLowerCase())));
  return <div className="space-y-4">
    {error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-red-900">{error}</p>}
    {notice&&<p role="status" className="rounded-lg bg-green-50 p-3 text-green-900">{notice}</p>}
    {scope?.managed.length===0&&<p>ไม่พบโครงการที่คุณมีสิทธิ์จัดการ</p>}
    {scope&&scope.managed.length>0&&<label className="block">โครงการของคุณ
      <select className={field} value={source} disabled={busy||retryCreate||Boolean(confirm)} onChange={e=>{
        setSource(e.target.value);setDestination("");setSelected([]);setWorkers([]);setQueue(undefined);setError("");setNotice("");setQ("");
      }}>
        <option value="">เลือกโครงการ</option>
        {scope.managed.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
    </label>}
    {loading&&<p role="status">กำลังอ่านทะเบียนและใบโอน</p>}
    {source&&queue&&<section className="space-y-3 rounded-xl border p-4" aria-label="สร้างใบโอน">
      <h2 className="text-lg font-semibold">สร้างใบโอน</h2>
      <label className="block">ค้นหาชื่อหรือรหัส
        <input className={field} value={q} onChange={e=>setQ(e.target.value)} />
      </label>
      <div className="max-h-52 overflow-auto rounded border p-2">
      {filtered.length===0&&<p>ไม่พบรายชื่อที่เลือกได้</p>}
      {filtered.map(w=><label key={w.id} className="flex min-h-11 items-center gap-2">
        <input type="checkbox" checked={selected.includes(w.id)} disabled={busy||retryCreate||Boolean(confirm)||(!selected.includes(w.id)&&selected.length>=30)}
          onChange={e=>setSelected(v=>e.target.checked?[...v,w.id]:v.filter(id=>id!==w.id))}/>
        {w.name} · {w.code}{w.position&&` · ${w.position}`}
      </label>)}
      </div>
      <label className="block">โครงการปลายทาง
        <select className={field} value={destination} disabled={busy||retryCreate} onChange={e=>setDestination(e.target.value)}>
          <option value="">เลือกปลายทาง</option>
          {scope?.destinations.filter(p=>p.id!==source&&(scope.pilotProjects.includes(source)||scope.pilotProjects.includes(p.id))).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      <label className="block">เหตุผลการโอน
        <textarea className={field} value={reason} maxLength={400} disabled={busy||retryCreate} onChange={e=>setReason(e.target.value)}/>
      </label>
      <button type="button" className={button} disabled={busy||loading||Boolean(confirm)||!destination||!reason.trim()||selected.length===0} onClick={()=>void create()}>
      {retryCreate?"ตรวจสอบหรือส่งใบเดิมอีกครั้ง":`ส่งใบโอน ${selected.length} คน`}</button>
      {retryCreate&&<button type="button" className={button} disabled={busy} onClick={()=>{setRetryCreate(false);requestId.current=null;setSelected([]);setError("");refresh(n=>n+1);}}>กลับไปเช็กคิวโดยไม่ส่ง</button>}
    </section>}
    {source&&queue&&<section className="space-y-3 rounded-xl border p-4" aria-label="ใบโอนรอดำเนินการ">
      <h2 className="text-lg font-semibold">ใบโอนรอดำเนินการ</h2>
      <button type="button" className={button} disabled={busy||loading} onClick={()=>refresh(n=>n+1)}>รีเฟรชใบโอน</button>
      {!queue.incoming.length&&!queue.outgoing.length&&<p>ไม่มีใบโอนที่รอดำเนินการ</p>}
      {[...queue.incoming,...queue.outgoing].map(o=><article className="rounded-lg border p-3" key={o.id}>
        <div>{name(o.source)} → {name(o.destination)}</div>
        <div>รหัสแรงงาน: {o.codes.join(", ")}</div><div>เหตุผล: {o.reason}</div>
        {o.destination===source&&<div className="flex flex-wrap gap-2 pt-2">
          <button type="button" className={button} disabled={busy||retryCreate||Boolean(confirm)} onClick={()=>setConfirm({order:o,decision:"ACCEPT"})}>รับโอน</button>
          <button type="button" className={button} disabled={busy||retryCreate||Boolean(confirm)} onClick={()=>setConfirm({order:o,decision:"REJECT"})}>ไม่รับโอน</button>
        </div>}
        {o.source===source&&<button type="button" className={button} disabled={busy||retryCreate||Boolean(confirm)} onClick={()=>setConfirm({order:o,decision:"CANCEL"})}>ยกเลิกใบโอน</button>}
      </article>)}
      {confirm&&<div className="space-y-2 rounded-lg border border-blue-600 p-3">
        <p>{confirm.decision==="ACCEPT"?"ยืนยันรับโอน":confirm.decision==="CANCEL"?"ยืนยันยกเลิกใบโอน":"ยืนยันไม่รับโอน"} {confirm.order.codes.length} คน จาก {name(confirm.order.source)}</p>
        <button type="button" className={button} disabled={busy} onClick={()=>void decide()}>ยืนยัน / ตรวจสถานะใบเดิม</button>
        <button type="button" className={button} disabled={busy} onClick={()=>setConfirm(undefined)}>ปิด</button>
      </div>}
    </section>}
  </div>;
}
