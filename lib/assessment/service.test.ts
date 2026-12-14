import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { OpsError, type OpsActor } from "../ops-contract";
import { createMemoryOpsStore } from "../ops-db";
import { archiveWorker, createTransfer, createWorker, decideTransfer, getHistory, listRoster, saveAssessment } from "../workforce/service";
import { sanitizePortrait } from "./portrait";
import { decideProposal, issueAccess, listPending, previewGuest, proposeAdminPhoto, readPortrait, readProposedPortrait, revokeAccess, submitGuest } from "./service";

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
