import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { OpsError, type OpsActor } from "../ops-contract";
import { createMemoryOpsStore } from "../ops-db";
import { archiveWorker, createTransfer, createWorker, decideTransfer, getHistory, listRoster, saveAssessment } from "../workforce/service";
import { sanitizePortrait } from "./portrait";
import { decideProposal, issueAccess, listPending, previewGuest, previewManagedCode, proposeAdminPhoto, readApprovedGallery, readPortrait, readProposedPortrait, revokeAccess, searchManagedWorkers, submitByCode, submitGuest } from "./service";

const team=(id:string):OpsActor=>({id,email:id+"@example.invalid",displayName:id,role:"SITE_ADMIN",projectIds:[id]});
const a=team("A"), b=team("B");
const status=(n:number)=>(e:unknown)=>e instanceof OpsError&&e.status===n;
async function fixture(){
  const db=createMemoryOpsStore();
  await db.run(async tx=>{for(const id of ["A","B"])tx.set("projects",id,{id,name:id,active:true});});
  const row={code:"QA-001",name:"นาย ทดสอบ",position:"ช่าง",projectId:"A"};
  const w=await createWorker(a,{...row,kind:"COMPANY"},db);
  const contractor=await createWorker(a,{...row,kind:"CONTRACTOR",contractor:"บริษัททดสอบ"},db);
  const ref={kind:w.kind,workerId:w.id};
  const input={kind:w.kind,code:w.code,accessCode:(await issueAccess(a,ref,db)).accessCode};
  return {db,w,contractor,ref,input};
}
async function picture(colour:string){
  const jpeg=await sharp({create:{width:700,height:600,channels:3,background:colour}}).jpeg().toBuffer();
  return sanitizePortrait(jpeg);
}

test("per-worker capability: no identifier disclosure, rotation, revoke, expiry and independent worker kind",async()=>{
  const {db,contractor,w,ref,input}=await fixture();
  assert.deepEqual(await previewGuest(input,db),{identityHint:"น•••",projectName:"A"});
  await assert.rejects(previewGuest({...input,kind:"CONTRACTOR"},db),status(404));
  await assert.rejects(previewGuest({...input,accessCode:""},db),status(404));
  await assert.rejects(issueAccess(b,ref,db),status(404));
  const issued=await issueAccess(a,ref,db);
  await assert.rejects(previewGuest(input,db),status(404));
  const rotated={...input,accessCode:issued.accessCode};
  assert.ok(await previewGuest(rotated,db));
  await revokeAccess(a,ref,db);
  await assert.rejects(previewGuest(rotated,db),status(404));
  const cRef={kind:contractor.kind,workerId:contractor.id};
  const c={kind:cRef.kind,code:w.code,accessCode:(await issueAccess(a,cRef,db)).accessCode};
  const id=cRef.kind+"-"+cRef.workerId;
  const grant=await db.get<Record<string,unknown>>("workforceAssessmentGrants",id);
  await db.run(async tx=>tx.set("workforceAssessmentGrants",id,{...grant!,expires:Date.now()-1}));
  await assert.rejects(previewGuest(c,db),status(404));
});

test("one submission yields two independent decisions; zero and null remain distinct",async()=>{
  const {db,w,ref,input}=await fixture();
  const img=await picture("#336699");
  assert.deepEqual(await submitGuest(input,{skills:{s01:0,s02:2},photo:img},db),{skills:true,photo:true});
  await assert.rejects(submitGuest(input,{skills:{s01:1}},db),status(404));
  const [score]=await listPending(a,"A","SKILLS",db), [photo]=await listPending(a,"A","PHOTO",db);
  assert.equal(score.beforeSkills?.s01,null);
  assert.equal(score.skills?.s01,0);
  assert.equal(photo.skills,undefined);
  await assert.rejects(readPortrait(a,ref,db),status(404));
  await assert.rejects(readProposedPortrait(b,photo.id,photo.requestId,db),status(404));
  await assert.rejects(listPending(b,"A","PHOTO",db),status(403));
  await assert.rejects(decideProposal(b,{...score,decision:"APPROVE"},db),status(404));
  const before=await db.get<typeof w>("companyWorkforce",w.id);
  assert.equal(before?.skills.s01,null);
  await decideProposal(a,{id:score.id,requestId:score.requestId,decision:"APPROVE",skills:{s01:0,s02:1}},db);
  await assert.rejects(decideProposal(a,{...score,decision:"APPROVE"},db),status(409));
  assert.equal((await listPending(a,"A","PHOTO",db)).length,1);
  await assert.rejects(readPortrait(a,ref,db),status(404));
  assert.deepEqual(await readProposedPortrait(a,photo.id,photo.requestId,db),img);
  await decideProposal(a,{id:photo.id,requestId:photo.requestId,decision:"APPROVE"},db);
  assert.deepEqual(await readPortrait(a,ref,db),img);
  const [now]=await listRoster(a,{projectId:"A",kind:w.kind},db);
  assert.equal(now.skills.s01,0);assert.equal(now.skills.s02,1);assert.equal(now.skills.s03,null);
  assert.equal(now.hasPortrait,true);
  assert.deepEqual(await db.get("workforceAssessmentPendingPhotos",photo.id),{cleared:true});
  const trail=await getHistory(a,ref,db);
  assert.equal(trail.filter(e=>e.action==="ASSESS").length,1);
  assert.equal(trail.filter(e=>e.action==="PHOTO_APPROVE").length,1);
});

test("admin upload stages and reject leaves active portrait and scores untouched",async()=>{
  const {db,w,contractor}=await fixture();
  const ref={kind:contractor.kind,workerId:contractor.id};
  const old=await picture("#998811"), replacement=await picture("#442211");
  await proposeAdminPhoto(a,ref,old,db);
  const [p]=await listPending(a,"A","PHOTO",db);
  assert.equal(p.source,"ADMIN");assert.equal(p.kind,"CONTRACTOR");
  await decideProposal(a,{...p,decision:"APPROVE"},db);
  await proposeAdminPhoto(a,ref,replacement,db);
  const [draft]=await listPending(a,"A","PHOTO",db);
  await assert.rejects(decideProposal(a,{id:draft.id,requestId:p.requestId,decision:"APPROVE"},db),status(409));
  await decideProposal(a,{...draft,decision:"REJECT"},db);
  assert.deepEqual(await readPortrait(a,ref,db),old);
  assert.deepEqual(await db.get("workforceAssessmentPendingPhotos",draft.id),{cleared:true});
  assert.equal((await db.get<typeof w>("contractorWorkforce",w.id))?.skills.s01,null);
  assert.equal((await db.get<typeof w>("companyWorkforce",w.id))?.hasPortrait,undefined);
});

test("concurrent send consumes once; changed score, transfer and archive cannot receive stale approvals",async()=>{
  const {db,w,ref,input}=await fixture();
  const other={...input,accessCode:(await issueAccess(a,ref,db)).accessCode};
  const sends=await Promise.allSettled([1,2].map(()=>submitGuest(other,{skills:{s01:0}},db)));
  assert.equal(sends.filter(s=>s.status==="fulfilled").length,1);
  const [p]=await listPending(a,"A","SKILLS",db);
  await saveAssessment(a,{...ref,skills:{s01:2}},db);
  await assert.rejects(decideProposal(a,{...p,decision:"APPROVE"},db),status(409));
  await decideProposal(a,{...p,decision:"REJECT"},db);
  const accessCode=(await issueAccess(a,ref,db)).accessCode;
  const red=await picture("#553377");
  await submitGuest({...input,accessCode},{skills:{s03:0},photo:red},db);
  const [oldPhoto]=await listPending(a,"A","PHOTO",db), [pendingScore]=await listPending(a,"A","SKILLS",db);
  const launch=()=>createTransfer(a,{...ref,destinationProjectId:"B",reason:"ทดสอบ"},db);
  await assert.rejects(launch(),(e:unknown)=>e instanceof OpsError&&e.status===409&&e.message.includes("คะแนนทักษะและรูปแรงงาน"));
  await decideProposal(a,{...pendingScore,decision:"REJECT"},db);
  await assert.rejects(launch(),(e:unknown)=>e instanceof OpsError&&e.status===409&&e.message.includes("รูปแรงงาน"));
  await decideProposal(a,{...oldPhoto,decision:"APPROVE"},db);
  const unused=(await issueAccess(a,ref,db)).accessCode;
  const t=await launch();
  await assert.rejects(previewGuest({...input,accessCode:unused},db),status(404));
  await decideTransfer(b,{transferId:t.id,decision:"ACCEPT"},db);
  await assert.rejects(readPortrait(a,ref,db),status(404));
  assert.deepEqual(await readPortrait(b,ref,db),red);
  assert.equal((await listPending(b,"B","PHOTO",db)).length,0);
  await assert.rejects(decideProposal(a,{...oldPhoto,decision:"APPROVE"},db),status(409));
  const back=await createTransfer(b,{...ref,destinationProjectId:"A",reason:"ทดสอบ"},db);
  await decideTransfer(a,{transferId:back.id,decision:"ACCEPT"},db);
  await assert.rejects(previewGuest({...input,accessCode:unused},db),status(404));
  const added={...input,accessCode:(await issueAccess(a,ref,db)).accessCode};
  await archiveWorker(a,{...ref,reason:"ทดสอบ"},db);
  await assert.rejects(previewGuest(added,db),status(404));
  assert.equal((await db.get<typeof w>("companyWorkforce",w.id))?.skills.s01,2);
});

test("photo storage is small raster JPEG with no original metadata; unknown and empty files refused",async()=>{
  const source=await sharp({create:{width:900,height:700,channels:3,background:"#123abc"}})
    .withExif({IFD0:{Artist:"Synthetic QA"}}).jpeg().toBuffer();
  assert.ok((await sharp(source).metadata()).exif);
  const sanitized=await sanitizePortrait(source);
  const m=await sharp(sanitized).metadata();
  assert.equal(m.exif,undefined);assert.equal(m.format,"jpeg");assert.equal(m.width,512);
  await assert.rejects(sanitizePortrait(Buffer.from("not an image")),status(422));
  await assert.rejects(sanitizePortrait(Buffer.alloc(0)),status(413));
});

test("register with portrait is atomic, project scoped and cannot overwrite an existing worker",async()=>{
  const {db}=await fixture();
  const image=await picture("#736699");
  const row={code:"ATOMIC",name:"ทดสอบรูปแรงงานใหม่",position:"ช่าง",projectId:"A",kind:"COMPANY" as const};
  await assert.rejects(createWorker(b,row,db,image),status(403));
  await assert.rejects(createWorker(a,row,db,Buffer.from("bad picture")),status(422));
  assert.equal((await listRoster(a,{projectId:"A",kind:"COMPANY"},db)).some(w=>w.code===row.code),false);
  assert.equal((await listPending(a,"A","PHOTO",db)).length,0);
  const w=await createWorker(a,row,db,image);
  const ref={kind:w.kind,workerId:w.id};
  const [pending]=await listPending(a,"A","PHOTO",db);
  assert.equal(pending.workerId,w.id);assert.equal(pending.source,"ADMIN");
  assert.equal(w.hasPortrait,undefined);
  await assert.rejects(readPortrait(a,ref,db),status(404));
  await assert.rejects(createWorker(a,row,db,await picture("#446677")),status(409));
  assert.deepEqual(await readProposedPortrait(a,pending.id,pending.requestId,db),image);
  await decideProposal(a,{...pending,decision:"APPROVE"},db);
  assert.deepEqual(await readPortrait(a,ref,db),image);
});

test("admin-only code lookup stays in site; anonymous intake is blind and never overwrites either queue",async()=>{
  const {db}=await fixture();
  const worker=await createWorker(b,{code:"QA-R6-CT",name:"Synthetic B",position:"QA",kind:"CONTRACTOR",contractor:"QA",projectId:"B"},db);
  const unknown=await submitByCode("MISSING",{proposerEmployeeCode:"EMP-QA",skills:{s01:1}},null,db);
  assert.deepEqual(await submitByCode("QA-001",{proposerEmployeeCode:"EMP-QA",skills:{s01:1}},null,db),unknown); // ambiguous across categories
  assert.equal((await listPending(a,"A","SKILLS",db)).length,0);
  assert.equal(await previewManagedCode(a,worker.code,db),null);
  assert.deepEqual(await previewManagedCode(b,worker.code.toLowerCase(),db),{
    kind:"CONTRACTOR",workerId:worker.id,workerName:worker.name,workerCode:worker.code,projectId:"B",projectName:"B",position:"QA",companyName:"QA",hasPortrait:false,
  });
  const sample=await picture("#782112");
  assert.deepEqual(await submitByCode(worker.code,{proposerEmployeeCode:"EMP-QA",skills:{s01:0},photos:[sample,sample,sample]},a,db),unknown);
  assert.equal((await listPending(b,"B","SKILLS",db)).length,0);
  assert.deepEqual(await submitByCode(worker.code,{proposerEmployeeCode:"EMP-QA",skills:{s01:0},photos:[sample,sample,sample]},null,db),unknown);
  assert.deepEqual(await submitByCode(worker.code,{proposerEmployeeCode:"EMP-QA",skills:{s01:2}},null,db),unknown); // pending conflict
  const [score]=await listPending(b,"B","SKILLS",db), [photo]=await listPending(b,"B","PHOTO",db);
  assert.equal(score.skills?.s01,0);assert.equal(score.unverified,true);assert.equal(score.proposerEmployeeCode,"EMP-QA");assert.equal(score.submittingActorId,undefined);
  assert.equal(photo.photoCount,3);assert.equal(photo.unverified,true);
  await assert.rejects(readProposedPortrait(a,photo.id,photo.requestId,db,2),status(404));
  assert.deepEqual(await readProposedPortrait(b,photo.id,photo.requestId,db,2),sample);
  await assert.rejects(readProposedPortrait(b,photo.id,photo.requestId,db,3),status(404));
  await decideProposal(b,{...photo,decision:"APPROVE"},db);
  assert.equal((await readApprovedGallery(b,{kind:worker.kind,workerId:worker.id},db)).ids.length,3);
  assert.equal((await db.get<typeof worker>("contractorWorkforce",worker.id))?.skills.s01,null);
  assert.equal((await listPending(b,"B","SKILLS",db)).length,1);
  await decideProposal(b,{...score,decision:"REJECT"},db);
  for (let i=0;i<2;i++) {
    await submitByCode(worker.code,{proposerEmployeeCode:"EMP-QA",skills:{s01:1}},null,db);
    const [next]=await listPending(b,"B","SKILLS",db);
    await decideProposal(b,{...next,decision:"REJECT"},db);
  }
  assert.deepEqual(await submitByCode(worker.code,{proposerEmployeeCode:"EMP-QA",skills:{s01:2}},null,db),unknown);
  assert.equal((await listPending(b,"B","SKILLS",db)).length,0);
});

test("operator search only in permitted site; targeted duplicate and guest category remain write-only",async()=>{
  const {db,w}=await fixture();
  await assert.rejects(searchManagedWorkers(a,{projectId:"B",query:"QA"},db),status(403));
  const secret=await createWorker(b,{code:"SECRET-B",name:"Synthetic Hidden",position:"QA",kind:"CONTRACTOR",contractor:"Secret employer",projectId:"B"},db);
  const local=await createWorker(a,{code:"QA-MATCH",name:"Synthetic Alpha",position:"QA",kind:"CONTRACTOR",contractor:"QA Employer",projectId:"A"},db);
  const match=await searchManagedWorkers(a,{projectId:"A",query:"alpha",employer:"qa employ"},db);
  assert.equal(match.workers[0]?.workerId,local.id);
  assert.ok(!JSON.stringify(match).includes(secret.name));
  assert.ok(!match.employers.includes(secret.contractor));
  const duplicate=await searchManagedWorkers(a,{projectId:"A",query:w.code},db);
  assert.equal(duplicate.workers.length,2);
  const byType=await searchManagedWorkers(a,{projectId:"A",query:w.code,kind:"COMPANY"},db);
  assert.deepEqual(byType.workers.map(item=>item.kind),["COMPANY"]);
  assert.ok(!byType.employers.includes("QA Employer"));
  assert.equal((await searchManagedWorkers(a,{projectId:"A",query:"alpha",kind:"CONTRACTOR",employer:"qa employ"},db)).workers[0]?.workerId,local.id);
  const similar=await createWorker(a,{code:"QA-MATCH-2",name:"Synthetic Alpha",position:"QA",kind:"CONTRACTOR",contractor:"QA Employer East",projectId:"A"},db);
  const broad=await searchManagedWorkers(a,{projectId:"A",query:"alpha",employer:"QA Employer"},db);
  assert.deepEqual(new Set(broad.workers.map(item=>item.workerId)),new Set([local.id,similar.id]));
  const exact=await searchManagedWorkers(a,{projectId:"A",query:"alpha",employer:"qa employer",exactEmployer:true},db);
  assert.deepEqual(exact.workers.map(item=>item.workerId),[local.id]);
  assert.ok(exact.employers.includes("QA Employer East"));
  const selected={kind:"COMPANY" as const,workerId:w.id,projectId:"A"};
  const change={proposerEmployeeCode:"EMP-REF",skills:{s01:1}};
  await assert.rejects(submitByCode(w.code,change,null,db,selected),status(401));
  await assert.rejects(submitByCode(w.code,{skills:{s01:1}},null,db),status(400));
  assert.deepEqual(await submitByCode(w.code,change,a,db,selected),{received:true});
  const [first]=await listPending(a,"A","SKILLS",db);
  assert.equal(first.kind,"COMPANY");assert.equal(first.proposerEmployeeCode,"EMP-REF");
  assert.equal(first.unverified,true);assert.equal(first.submittingActorId,a.id);
  assert.deepEqual(await submitByCode(w.code,change,null,db,undefined,"CONTRACTOR"),{received:true});
  assert.ok((await listPending(a,"A","SKILLS",db)).some(p=>p.kind==="CONTRACTOR"));
});

test("name search covers a project with more than 150 workers and refreshes the cache on a write",async()=>{
  const {db}=await fixture();
  for(let i=0;i<151;i++) {
    await createWorker(a,{code:`QA-${200+i}`,name:`Synthetic regular worker ${i}`,position:"QA",kind:"COMPANY",projectId:"A"},db);
  }
  assert.equal((await searchManagedWorkers(a,{projectId:"A",query:"late worker"},db)).workers.length,0);
  const late=await createWorker(a,{code:"QA-ZZ",name:"Synthetic late worker",position:"QA",kind:"COMPANY",projectId:"A"},db);
  assert.equal((await searchManagedWorkers(a,{projectId:"A",query:"late worker"},db)).workers[0]?.workerId,late.id);
  const broad=await searchManagedWorkers(a,{projectId:"A",query:"worker"},db);
  assert.equal(broad.workers.length,30);assert.equal(broad.truncated,true);
  await db.run(async tx=>tx.set("projects","A",{id:"A",name:"A",active:false}));
  await assert.rejects(searchManagedWorkers(a,{projectId:"A",query:"late worker"},db),status(404));
});

test("lazy migration and hard ten-photo limit; explicit admin choice deletes only discarded bytes",async()=>{
  const {db,w,ref}=await fixture();
  const original=await picture("#662211"), fresh=await picture("#125abb");
  // Seed the exact legacy schema, not a pre-migrated album.
  await db.run(async tx=>{
    tx.set("companyWorkforce",w.id,{...w,hasPortrait:true,portraitVersion:"legacy-1"});
    tx.set("workforcePortraits",w.kind+"-"+w.id,{jpeg:original.toString("base64")});
  });
  assert.deepEqual(await readPortrait(a,ref,db),original);
  await assert.rejects(proposeAdminPhoto(a,ref,[fresh,fresh,fresh,fresh],db),status(400));
  for(let batch=0;batch<3;batch++){
    await proposeAdminPhoto(a,ref,[fresh,fresh,fresh],db);
    const [p]=await listPending(a,"A","PHOTO",db);
    await decideProposal(a,{...p,decision:"APPROVE"},db);
  }
  const full=await readApprovedGallery(a,ref,db);
  assert.equal(full.ids.length,10);assert.equal(full.coverId,"legacy-1");
  assert.deepEqual(await readPortrait(a,ref,db),original);
  await proposeAdminPhoto(a,ref,[fresh,fresh,fresh],db);
  const [p]=await listPending(a,"A","PHOTO",db);
  await assert.rejects(decideProposal(a,{...p,decision:"APPROVE"},db),status(409));
  await assert.rejects(decideProposal(a,{...p,decision:"APPROVE",keepPhotoIds:[...full.ids,p.requestId]},db),status(400));
  await assert.rejects(decideProposal(a,{...p,decision:"APPROVE",keepPhotoIds:["unrelated",p.requestId]},db),status(400));
  await assert.rejects(decideProposal(a,{...p,decision:"APPROVE",keepPhotoIds:[p.requestId,p.requestId]},db),status(400));
  await assert.rejects(decideProposal(a,{...p,decision:"APPROVE",keepPhotoIds:[p.requestId],coverPhotoId:"legacy-1"},db),status(400));
  assert.deepEqual(await readApprovedGallery(a,ref,db),full);
  await assert.rejects(readApprovedGallery(b,ref,db),status(404));
  await assert.rejects(decideProposal(b,{...p,decision:"APPROVE",keepPhotoIds:[p.requestId]},db),status(404));
  const kept=[...full.ids.slice(1),p.requestId];
  await decideProposal(a,{...p,decision:"APPROVE",keepPhotoIds:kept,coverPhotoId:p.requestId},db);
  assert.deepEqual(await readApprovedGallery(a,ref,db),{ids:kept,coverId:p.requestId});
  assert.deepEqual(await readPortrait(a,ref,db),fresh);
  await assert.rejects(readPortrait(a,ref,db,"legacy-1"),status(404));
  assert.equal(await db.get("workforcePortraitImages",w.kind+"-"+w.id+"-legacy-1"),null);
  assert.equal(await db.get("workforcePortraitImages",w.kind+"-"+w.id+"-"+p.requestId+"-2"),null);
  assert.deepEqual(await db.get("workforceAssessmentPendingPhotos",p.id),{cleared:true});
  assert.equal((await db.list("workforcePortraitImages")).length,10);
  const t=await createTransfer(a,{...ref,destinationProjectId:"B",reason:"QA"},db);
  await decideTransfer(b,{transferId:t.id,decision:"ACCEPT"},db);
  await assert.rejects(readApprovedGallery(a,ref,db),status(404));
  assert.deepEqual(await readApprovedGallery(b,ref,db),{ids:kept,coverId:p.requestId});
});

test("queue affiliation snapshots avoid new reads and never backfill a legacy row from another site",async()=>{
  const {db,w,contractor,input}=await fixture();
  await submitGuest(input,{skills:{s01:0}},db);
  await proposeAdminPhoto(a,{kind:contractor.kind,workerId:contractor.id},await picture("#334477"),db);
  const tracked = { ...db, get: async <T>(bucket: string, id: string) => {
    assert.fail("unexpected snapshot read: "+bucket+":"+id);
    return db.get<T>(bucket,id);
  }};
  const [score]=await listPending(a,"A","SKILLS",tracked);
  const [photo]=await listPending(a,"A","PHOTO",tracked);
  assert.equal(score.companyName,process.env.SITETALENT_COMPANY_NAME?.trim()||"บริษัท ที.ที.เอส. เอ็นจิเนียริ่ง (2004) จำกัด");
  assert.equal(photo.companyName,"บริษัททดสอบ");
  await assert.rejects(listPending(b,"A","PHOTO",tracked),status(403));
  const {companyName: _omit, ...legacy}=photo;
  await db.run(async tx=>tx.set("workforceAssessmentQueue",legacy.id,legacy));
  const counted={ ...db, get: async <T>(bucket:string,id:string) => {reads++;return db.get<T>(bucket,id);} };
  let reads=0;
  assert.equal((await listPending(a,"A","PHOTO",counted))[0].companyName,"บริษัททดสอบ");
  assert.equal(reads,1);
  assert.equal((await db.get<typeof legacy & {companyName?:string}>("workforceAssessmentQueue",legacy.id))?.companyName,undefined);
  // Simulate historical inconsistent data; the normal transfer flow blocks
  // pending photo proposals and is separately tested above.
  await db.run(async tx=>tx.set("contractorWorkforce",contractor.id,{...contractor,projectId:"B",assignmentGeneration:1}));
  assert.equal((await listPending(a,"A","PHOTO",db))[0].companyName,null);
  assert.equal((await listPending(b,"B","PHOTO",db)).length,0);
  assert.notEqual(w.kind,contractor.kind);
});
