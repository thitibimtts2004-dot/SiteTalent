import assert from "node:assert/strict";
import test from "node:test";
import {
  clearRosterDeviceScope, dropRosterDeviceAccount, fetchAuthorizedRoster,
  ROSTER_DEVICE_PREFIX, ROSTER_DEVICE_LOGOUT, ROSTER_SNAPSHOT_TTL, RosterDeviceError, rosterPilotEnabled,
  rosterSnapshotDigest, setRosterDeviceTrusted,
} from "./company-roster-device-cache";

class MemoryStorage implements Storage {
  readonly entries=new Map<string,string>();
  get length(){return this.entries.size;}
  clear(){this.entries.clear();}
  getItem(key:string){return this.entries.get(key)??null;}
  key(i:number){return [...this.entries.keys()][i]??null;}
  removeItem(key:string){this.entries.delete(key);}
  setItem(key:string,value:string){this.entries.set(key,value);}
}
const scope={account:"lms_qa",projectId:"qa-site"};
const other={account:"lms_other",projectId:"qa-site"};
const cursor={generation:"g1",revision:1};
const worker={id:"qa-worker",projectId:scope.projectId,code:"SYN-001",name:"Synthetic worker",position:"Synthetic role",active:true};
const key=ROSTER_DEVICE_PREFIX+"snapshot:"+scope.account+":"+scope.projectId;
const signal=()=>new AbortController().signal;
const snapshot=async(rows=[worker],c=cursor)=>({kind:"snapshot",scope,cursor:c,digest:await rosterSnapshotDigest(rows),workers:rows,portraits:[{id:worker.id,portraitVersion:"portrait-secret",photoPending:true}]});
const prime=async(storage:MemoryStorage)=>{
  setRosterDeviceTrusted(storage,scope.account,true);
  await fetchAuthorizedRoster(scope,{storage,signal:signal(),read:async()=>snapshot()});
};

test("authorized snapshot opt-in, projected storage only, reopen waits for fresh authorization",async()=>{
  const storage=new MemoryStorage();
  await fetchAuthorizedRoster(scope,{storage,signal:signal(),read:async()=>snapshot()});
  assert.equal(storage.length,0);
  await prime(storage);
  assert.deepEqual(JSON.parse(storage.getItem(key)!).workers,[worker]);
  assert(!storage.getItem(key)!.includes("portrait-secret"));
  const digest=await rosterSnapshotDigest([worker]);
  let resolve!:(body:unknown)=>void, shown=false;
  const pending=fetchAuthorizedRoster(scope,{storage,signal:signal(),read:c=>{
    assert.deepEqual(c,cursor);return new Promise(r=>resolve=r);
  }}).then(result=>{shown=true;return result;});
  await new Promise(r=>setImmediate(r));
  assert(!shown);
  resolve({kind:"unchanged",scope,cursor,digest,portraits:[]});
  assert.deepEqual(await pending,[worker]);
});

test("denied, revoked, wrong-account, offline and stale responses never return stored rows",async()=>{
  const storage=new MemoryStorage();
  for(const status of [401,403]){
    await prime(storage);
    await assert.rejects(fetchAuthorizedRoster(scope,{storage,signal:signal(),read:async()=>{throw new RosterDeviceError(status,"blocked");}}),{status});
    assert.equal(storage.getItem(key),null);
  }
  await prime(storage);
  await assert.rejects(fetchAuthorizedRoster(scope,{storage,signal:signal(),read:async()=>({...await snapshot(),scope:other})}),{status:401});
  assert.equal(storage.length,0);
  await prime(storage);
  await assert.rejects(fetchAuthorizedRoster(scope,{storage,signal:signal(),read:async()=>{throw Error("offline");}}),/offline/);
  const abort=new AbortController();
  const pending=fetchAuthorizedRoster(scope,{storage,signal:abort.signal,read:async()=>{abort.abort();return await snapshot();}});
  await assert.rejects(pending,{name:"AbortError"});
  // Logout purges preferences and snapshots and blocked scope removes just itself.
  dropRosterDeviceAccount(storage);
  assert.equal(storage.length,0);
});

test("scope change, invalid joins and unavailable journal fall back without stale projection",async()=>{
  const storage=new MemoryStorage();
  await prime(storage);
  const tampered=JSON.parse(storage.getItem(key)!);
  tampered.workers[0].name="Locally modified";
  storage.setItem(key,JSON.stringify(tampered));
  const digest=await rosterSnapshotDigest([worker]);
  let requests=0;
  const result=await fetchAuthorizedRoster(scope,{storage,signal:signal(),read:async c=>{
    requests++;
    if(requests===1){assert.deepEqual(c,cursor);return {kind:"unchanged",scope,cursor,digest,portraits:[]};}
    assert.equal(c,null);
    return {kind:"live",scope,workers:[worker]};
  }});
  assert.deepEqual(result,[worker]);assert.equal(requests,2);assert.equal(storage.getItem(key),null);
  await prime(storage);
  clearRosterDeviceScope(storage,{...scope,projectId:"another-site"});
  assert(storage.getItem(key));
  clearRosterDeviceScope(storage,scope);
  assert.equal(storage.getItem(key),null);
});

test("delta is bound to prior generation, expiry and exact scope; photos never persist",async()=>{
  const storage=new MemoryStorage();
  setRosterDeviceTrusted(storage,scope.account,true);
  let at=1000;
  await fetchAuthorizedRoster(scope,{storage,signal:signal(),now:()=>at,read:async()=>snapshot()});
  const updated={...worker,position:"New synthetic role"},c={...cursor,revision:2};
  at++;
  const digest=await rosterSnapshotDigest([updated]);
  const result=await fetchAuthorizedRoster(scope,{storage,signal:signal(),now:()=>at,read:async()=>({
    kind:"delta",scope,base:cursor,cursor:c,digest,upserts:[updated],removes:[],portraits:[{id:worker.id,portraitVersion:"unsafe-to-persist"}],
  })});
  assert.equal(result[0].portraitVersion,"unsafe-to-persist");
  assert.equal(result[0].position,updated.position);
  assert(!storage.getItem(key)!.includes("unsafe-to-persist"));
  assert.equal(JSON.parse(storage.getItem(key)!).savedAt,1000);
  let calls=0;
  await fetchAuthorizedRoster(scope,{storage,signal:signal(),now:()=>at,read:async old=>{
    calls++;
    if(calls===1){
      assert.deepEqual(old,c);
      return {kind:"delta",scope,base:c,cursor:{generation:"g2",revision:3},digest,upserts:[],removes:[],portraits:[]};
    }
    assert.equal(old,null);
    return snapshot([updated],{generation:"g2",revision:1});
  }});
  assert.equal(calls,2);
  await fetchAuthorizedRoster(scope,{storage,signal:signal(),now:()=>at+ROSTER_SNAPSHOT_TTL,read:async old=>{
    assert.equal(old,null);
    return {kind:"live",scope,workers:[worker]};
  }});
  assert.equal(storage.getItem(key),null);
});

test("logout racing a successful transport cannot restore private data",async()=>{
  const storage=new MemoryStorage();
  await prime(storage);
  const reply=await snapshot();
  await assert.rejects(fetchAuthorizedRoster(scope,{storage,signal:signal(),read:async()=>{
    storage.setItem(ROSTER_DEVICE_LOGOUT,"logout-during-read");
    return reply;
  }}),{status:401});
  assert.equal(storage.getItem(key),null);
});

test("server bridge fails closed unless both explicit pilot flags are true",()=>{
  const keys=["SITETALENT_DURABLE_COMPANY_ROSTER_PILOT","SITETALENT_LMS_EXACT_COMPANY_ROSTER_ENABLED"] as const;
  const prior=keys.map(k=>process.env[k]);
  try{
    for(const k of keys)delete process.env[k];
    assert.equal(rosterPilotEnabled(),false);
    process.env[keys[0]]="true";
    assert.equal(rosterPilotEnabled(),false);
    process.env[keys[1]]="true";
    assert.equal(rosterPilotEnabled(),true);
  }finally{
    keys.forEach((k,i)=>{if(prior[i]===undefined)delete process.env[k];else process.env[k]=prior[i];});
  }
});
