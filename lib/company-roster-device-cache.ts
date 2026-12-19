import type { LmsCompanyWorker } from "./lms-company-roster";

export type RosterDeviceScope = { account: string; projectId: string };
export type RosterCursor = { generation: string; revision: number };
type StableWorker = Pick<LmsCompanyWorker,"id"|"projectId"|"code"|"name"|"position"|"active">;
type StoredRoster = { cursor:RosterCursor; savedAt:number; workers:StableWorker[] };
type PortraitStatus = Pick<LmsCompanyWorker,"id"|"portraitVersion"|"photoPending">;
type Wire =
  | { kind:"live"; scope:RosterDeviceScope; workers:LmsCompanyWorker[] }
  | { kind:"snapshot"; scope:RosterDeviceScope; cursor:RosterCursor; digest:string; workers:StableWorker[]; portraits:PortraitStatus[] }
  | { kind:"delta"; scope:RosterDeviceScope; cursor:RosterCursor; base:RosterCursor; digest:string; upserts:StableWorker[]; removes:string[]; portraits:PortraitStatus[] }
  | { kind:"unchanged"; scope:RosterDeviceScope; cursor:RosterCursor; digest:string; portraits:PortraitStatus[] };

export const ROSTER_DEVICE_PREFIX = "sitetalent:roster-device:v1:";
export const ROSTER_DEVICE_LOGOUT = "sitetalent:roster-device-logout";
export const ROSTER_DEVICE_INVALIDATED = "sitetalent:roster-device-invalidated";
export const ROSTER_SNAPSHOT_TTL = 24 * 60 * 60 * 1000;
const maxRows=1000, maxStorageChars=800_000;
const itemId = /^[A-Za-z0-9_-]{1,128}$/;
const accountId = /^lms_[A-Za-z0-9_-]{1,128}$/;
const digestShape = /^[a-f0-9]{64}$/;
type Store=Pick<Storage,"getItem"|"setItem"|"removeItem"|"key"|"length">;

const object=(v:unknown): v is Record<string,unknown> => !!v && typeof v==="object" && !Array.isArray(v);
export const validRosterProject = (v:unknown):v is string => typeof v==="string" && itemId.test(v) && !/^__.*__$/.test(v);
function deviceScope(v:unknown):v is RosterDeviceScope {
  return object(v) && typeof v.account==="string" && accountId.test(v.account) && validRosterProject(v.projectId);
}
function equalScope(a:RosterDeviceScope,b:RosterDeviceScope){return a.account===b.account&&a.projectId===b.projectId;}
export function parseRosterCursor(v:unknown):RosterCursor|null {
  if(!object(v)||Object.keys(v).length!==2||typeof v.generation!=="string"||!itemId.test(v.generation)||
     typeof v.revision!=="number"||!Number.isSafeInteger(v.revision)||v.revision<0) return null;
  return {generation:v.generation,revision:v.revision};
}
function sameCursor(a:RosterCursor,b:RosterCursor){return a.generation===b.generation&&a.revision===b.revision;}
function text(v:unknown,min:number,max:number):v is string {
  return typeof v==="string" && v.trim().length>=min && v.length<=max;
}
function rows(input:unknown,scope:RosterDeviceScope):StableWorker[]|null {
  if(!Array.isArray(input)||input.length>maxRows)return null;
  const ids=new Set<string>(), parsed:StableWorker[]=[];
  for(const w of input){
    if(!object(w)||typeof w.id!=="string"||!itemId.test(w.id)||ids.has(w.id)||w.projectId!==scope.projectId||
       !text(w.code,1,128)||!text(w.name,1,256)||!text(w.position,0,256)||typeof w.active!=="boolean") return null;
    ids.add(w.id);
    // Explicit projection. No portraits, tokens, payroll or other fields enter storage.
    parsed.push({id:w.id,projectId:scope.projectId,code:w.code,name:w.name,position:w.position,active:w.active});
  }
  return parsed;
}
function portraits(input:unknown):PortraitStatus[]|null {
  if(!Array.isArray(input)||input.length>maxRows)return null;
  const ids=new Set<string>(), parsed:PortraitStatus[]=[];
  for(const p of input){
    if(!object(p)||typeof p.id!=="string"||!itemId.test(p.id)||ids.has(p.id)||
       (p.portraitVersion!==undefined&&(typeof p.portraitVersion!=="string"||!itemId.test(p.portraitVersion)))||
       (p.photoPending!==undefined&&p.photoPending!==true)) return null;
    ids.add(p.id);
    parsed.push({id:p.id,...(typeof p.portraitVersion==="string"?{portraitVersion:p.portraitVersion}:{}),
      ...(p.photoPending===true?{photoPending:true as const}:{})});
  }
  return parsed;
}
function liveRows(input:unknown,scope:RosterDeviceScope):LmsCompanyWorker[]|null {
  // The authoritative live endpoint already validates its existing fields; keep
  // compatibility for unusually long names/codes without persisting them.
  if(!Array.isArray(input)||input.length>maxRows)return null;
  const ids=new Set<string>(), parsed:LmsCompanyWorker[]=[];
  for(const w of input){
    if(!object(w)||typeof w.id!=="string"||!itemId.test(w.id)||ids.has(w.id)||w.projectId!==scope.projectId||
       typeof w.code!=="string"||typeof w.name!=="string"||typeof w.position!=="string"||typeof w.active!=="boolean")return null;
    const meta=portraits([w]); if(!meta)return null;
    ids.add(w.id);
    parsed.push({projectId:scope.projectId,code:w.code,name:w.name,position:w.position,active:w.active,...meta[0]});
  }
  return parsed;
}
function sameOwner(v:unknown,expected:RosterDeviceScope){
  return deviceScope(v)&&equalScope(v,expected);
}
function parseWire(v:unknown,scope:RosterDeviceScope):Wire {
  if(!object(v))throw Error("ข้อมูลทะเบียนแรงงานบริษัทไม่ถูกต้อง");
  if(!sameOwner(v.scope,scope))throw new RosterDeviceError(401,"กรุณาเข้าสู่ระบบใหม่");
  if(v.kind==="live"){
    const parsed=liveRows(v.workers,scope);
    if(parsed)return {kind:"live",scope,workers:parsed};
  } else{
    const cursor=parseRosterCursor(v.cursor), meta=portraits(v.portraits);
    if(cursor&&meta&&typeof v.digest==="string"&&digestShape.test(v.digest)){
      const rest={scope,cursor,digest:v.digest,portraits:meta};
      if(v.kind==="unchanged")return {kind:"unchanged",...rest};
      if(v.kind==="snapshot"){
        const parsed=rows(v.workers,scope);
        if(parsed)return {kind:"snapshot",...rest,workers:parsed};
      }
      if(v.kind==="delta"){
        const base=parseRosterCursor(v.base), upserts=rows(v.upserts,scope), removes=v.removes;
        if(base&&upserts&&Array.isArray(removes)&&removes.length+upserts.length<=maxRows&&
           removes.every(id=>typeof id==="string"&&itemId.test(id))&&new Set(removes).size===removes.length&&
           !upserts.some(w=>removes.includes(w.id)))return {kind:"delta",...rest,base,upserts,removes};
      }
    }
  }
  throw Error("ข้อมูลทะเบียนแรงงานบริษัทไม่ถูกต้อง");
}
/** LMS omits the account; SiteTalent independently binds the result to its
 * checked session and a one-to-one canonical project link. No cross-project
 * row or LMS-provided owner is accepted. */
export function bindLmsRosterWire(raw:unknown,scope:RosterDeviceScope,canonicalId:string) {
  if(!object(raw)||'scope' in raw||!validRosterProject(canonicalId))throw Error("ข้อมูลทะเบียนแรงงานบริษัทไม่ถูกต้อง");
  const linkRows=(values:unknown)=>{
    if(!Array.isArray(values)||values.length>maxRows||
       values.some(value=>!object(value)||value.projectId!==canonicalId))throw Error("ข้อมูลทะเบียนแรงงานบริษัทไม่ถูกต้อง");
    return values.map(value=>({...value,projectId:scope.projectId}));
  };
  const supplied={...raw,scope};
  if(raw.kind==="live"||raw.kind==="snapshot")Object.assign(supplied,{workers:linkRows(raw.workers)});
  else if(raw.kind==="delta")Object.assign(supplied,{upserts:linkRows(raw.upserts)});
  return parseWire(supplied,scope);
}
const scopeKey=(s:RosterDeviceScope)=>ROSTER_DEVICE_PREFIX+"snapshot:"+s.account+":"+s.projectId;
const prefKey=(account:string)=>ROSTER_DEVICE_PREFIX+"trusted:"+account;

export function browserRosterStorage():Store|undefined {
  try{return typeof window==="undefined"?undefined:window.localStorage;} catch{return undefined;}
}
export function rosterDeviceTrusted(storage:Store|undefined,account:string) {
  try{return accountId.test(account)&&storage?.getItem(prefKey(account))==="yes";}catch{return false;}
}
export function setRosterDeviceTrusted(storage:Store|undefined,account:string,value:boolean) {
  if(!accountId.test(account)||!storage)return false;
  try{
    if(value){storage.setItem(prefKey(account),"yes");return true;}
    dropRosterDeviceAccount(storage,account);
  }catch{/* Storage is optional. */}
  return false;
}
export function dropRosterDeviceAccount(storage:Store|undefined,account?:string) {
  if(account!==undefined&&!accountId.test(account))return;
  try{
    if(!storage)return;
    for(let i=storage.length-1;i>=0;i--){
      const k=storage.key(i);
      if(k&&(account===undefined?k.startsWith(ROSTER_DEVICE_PREFIX):
        k===prefKey(account)||k.startsWith(ROSTER_DEVICE_PREFIX+"snapshot:"+account+":")))storage.removeItem(k);
    }
  }catch{/* No storage access means no offline data can be used. */}
}
export function sweepExpiredRosterStorage(storage:Store|undefined,now=Date.now()) {
  try{
    if(!storage)return;
    for(let i=storage.length-1;i>=0;i--){
      const key=storage.key(i);
      if(!key?.startsWith(ROSTER_DEVICE_PREFIX+"snapshot:"))continue;
      const raw=storage.getItem(key);
      let savedAt:unknown;
      try{if(raw&&raw.length<=maxStorageChars)savedAt=JSON.parse(raw)?.savedAt;}catch{/* malformed */}
      if(typeof savedAt!=="number"||!Number.isSafeInteger(savedAt)||savedAt>now||now-savedAt>=ROSTER_SNAPSHOT_TTL)storage.removeItem(key);
    }
  }catch{/* Storage is optional. */}
}
export function clearRosterDeviceOnLogout(activePilot=false) {
  const storage=browserRosterStorage();
  let broadcast=activePilot;
  try{
    if(storage)for(let i=0;i<storage.length&&!broadcast;i++)broadcast=storage.key(i)?.startsWith(ROSTER_DEVICE_PREFIX)===true;
  }catch{/* Optional durable storage. */}
  dropRosterDeviceAccount(storage);
  if(!broadcast)return;
  try{storage?.setItem(ROSTER_DEVICE_LOGOUT,String(Date.now())+":"+String(Math.random()));}catch{/* Cross-tab hint is optional. */}
  if(typeof window!=="undefined")window.dispatchEvent(new Event(ROSTER_DEVICE_LOGOUT));
}
export function clearRosterDeviceScope(storage:Store|undefined,scope:RosterDeviceScope) {
  try{if(deviceScope(scope))storage?.removeItem(scopeKey(scope));}catch{/* unavailable */}
}
function saved(storage:Store|undefined,scope:RosterDeviceScope,now:number):StoredRoster|null {
  if(!deviceScope(scope)||!rosterDeviceTrusted(storage,scope.account))return null;
  try{
    const raw=storage?.getItem(scopeKey(scope));
    if(!raw)return null;
    if(raw.length<=maxStorageChars){
      const data=JSON.parse(raw);
      if(object(data)&&sameOwner(data.scope,scope)&&typeof data.savedAt==="number"&&Number.isSafeInteger(data.savedAt)&&
        data.savedAt<=now&&now-data.savedAt<ROSTER_SNAPSHOT_TTL){
        const cursor=parseRosterCursor(data.cursor), workers=rows(data.workers,scope);
        if(cursor&&workers)return {cursor,workers,savedAt:data.savedAt};
      }
    }
  }catch{/* Invalid or unavailable storage is treated as a miss. */}
  clearRosterDeviceScope(storage,scope);
  return null;
}
function store(storage:Store|undefined,scope:RosterDeviceScope,snapshot:StoredRoster) {
  try{
    if(!storage||!rosterDeviceTrusted(storage,scope.account))return;
    const value=JSON.stringify({scope,...snapshot});
    if(value.length<=maxStorageChars)storage.setItem(scopeKey(scope),value);
    else clearRosterDeviceScope(storage,scope);
  }catch{/* A failed write does not invalidate a fresh server-authorized result. */}
}
/** The server must return this digest from the same checked revision as the
 * authorization and cursor. Never trust same revision alone in mutable storage. */
export async function rosterSnapshotDigest(workers:readonly StableWorker[]):Promise<string> {
  const canonical=[...workers].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0)
    .map(w=>[w.id,w.code,w.name,w.position,w.active]);
  const digest = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(canonical)));
  return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,"0")).join("");
}
export class RosterDeviceError extends Error {
  constructor(readonly status:number,message:string){super(message);}
}

export async function fetchAuthorizedRoster(scope:RosterDeviceScope, options:{
  storage?:Store; signal:AbortSignal; read:(cursor:RosterCursor|null,signal:AbortSignal)=>Promise<unknown>;
  now?:()=>number;
}):Promise<LmsCompanyWorker[]> {
  if(!deviceScope(scope))throw new RosterDeviceError(403,"ไม่มีสิทธิ์ดูทะเบียนแรงงานบริษัทในโครงการนี้");
  const {storage,signal,read,now=Date.now}=options;
  const logoutStamp=()=>{
    try{return storage?.getItem(ROSTER_DEVICE_LOGOUT)??null;}catch{return null;}
  };
  const initialLogout=logoutStamp();
  const assertCurrent=()=>{
    signal.throwIfAborted();
    if(logoutStamp()!==initialLogout)throw new RosterDeviceError(401,"กรุณาเข้าสู่ระบบใหม่");
  };
  let prior=saved(storage,scope,now());
  try{
    for(let attempt=0;attempt<2;attempt++){
      assertCurrent();
      // Storage provides a cursor only. Rows never escape until the HTTP
      // authorization, scope, cursor and server digest all validate.
      const reply=parseWire(await read(prior?.cursor??null,signal),scope);
      assertCurrent();
      if(reply.kind==="live"){clearRosterDeviceScope(storage,scope);return reply.workers;}
      let workers:StableWorker[]|null=null;
      if(reply.kind==="snapshot")workers=reply.workers;
      if(prior&&reply.kind==="unchanged"&&sameCursor(reply.cursor,prior.cursor))workers=prior.workers;
      if(prior&&reply.kind==="delta"&&sameCursor(reply.base,prior.cursor)&&reply.cursor.generation===reply.base.generation&&reply.cursor.revision>reply.base.revision){
        const current=new Map(prior.workers.map(w=>[w.id,w]));
        reply.removes.forEach(id=>current.delete(id));
        reply.upserts.forEach(w=>current.set(w.id,w));
        if(current.size<=maxRows)workers=[...current.values()];
      }
      if(workers&&await rosterSnapshotDigest(workers)===reply.digest){
        assertCurrent();
        const meta=new Map(reply.portraits.map(p=>[p.id,p]));
        if(meta.size&&[...meta.keys()].some(id=>!workers!.some(w=>w.id===id)))throw Error("ข้อมูลรูปทะเบียนแรงงานบริษัทไม่ถูกต้อง");
        // Revalidate without using a cursor after the snapshot lifetime elapses,
        // even if the server keeps returning unchanged or delta.
        if(reply.kind!=="unchanged")store(storage,scope,{cursor:reply.cursor,workers,savedAt:reply.kind==="snapshot"?now():prior!.savedAt});
        return workers.map(w=>({...w,...meta.get(w.id)}));
      }
      clearRosterDeviceScope(storage,scope);
      prior=null;
    }
    throw Error("ข้อมูลทะเบียนแรงงานบริษัทไม่พร้อม กรุณาลองใหม่");
  }catch(err){
    if(!signal.aborted&&err instanceof RosterDeviceError&&err.status===401)dropRosterDeviceAccount(storage,scope.account);
    else if(!signal.aborted&&err instanceof RosterDeviceError&&err.status===403)clearRosterDeviceScope(storage,scope);
    throw err;
  }
}

export function rosterPilotEnabled() {
  return process.env.SITETALENT_DURABLE_COMPANY_ROSTER_PILOT==="true" &&
    process.env.SITETALENT_LMS_EXACT_COMPANY_ROSTER_ENABLED==="true";
}

export function rosterPilotProjects() {
  if(!rosterPilotEnabled())return [];
  const input=(process.env.SITETALENT_DURABLE_COMPANY_ROSTER_PROJECTS??"").split(",").map(value=>value.trim()).filter(Boolean);
  return input.length<=4&&input.every(validRosterProject)?[...new Set(input)]:[];
}
