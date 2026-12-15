import { randomUUID } from "node:crypto";
import { OpsError } from "../ops-contract";
import type { OpsTransaction } from "../ops-db";
import type { WorkerKind } from "../workforce/types";
import { MAX_PROPOSAL_PHOTOS } from "./contracts";
import { approveGallery, galleryImage, loadGallery } from "./gallery";
import { encodePortrait, type EncodedPhoto } from "./photo-stage";

type Ref = { kind: WorkerKind; id: string };
type Action = "READ" | "PROPOSE" | "REVIEW";
type Scope = { actorId: string; activeSiteId: string; assignmentGeneration: number };
type AssetState = { version: string };
type Proposal = Scope & { version: string; requestId: string; photos: EncodedPhoto[] };
export type SharedPortraitStore = { run<T>(fn: (tx: OpsTransaction) => Promise<T>): Promise<T> };
/** Resolve authenticated permissions and the current worker assignment inside
 * a trusted server boundary. Never use scope, role or project claims from JSON.
 * Company references are authoritative LMS worker IDs; contractor references
 * are stable SiteTalent roster IDs. */
export type ResolvePortraitScope = (tx: OpsTransaction, ref: Ref, action: Action) => Promise<Scope>;
const STATE = "sharedPortraitState", QUEUE = "sharedPortraitQueue", AUDIT = "sharedPortraitAudit";
function key(ref:Ref) {
  if ((ref.kind!=="COMPANY" && ref.kind!=="CONTRACTOR") || !/^[a-zA-Z0-9_-]{1,128}$/.test(ref.id)) {
    throw new OpsError(400,"รหัสผู้ถือรูปไม่ถูกต้อง");
  }
  return ref.kind+"-"+ref.id;
}
const conflict=()=>new OpsError(409,"รูปหรือโครงการเปลี่ยนแล้ว กรุณาตรวจใหม่");
const owner=(ref:Ref,state:AssetState|null)=>({...ref,hasPortrait:!!state,portraitVersion:state?.version});

export function sharedLmsPortraits(db: SharedPortraitStore, resolve: ResolvePortraitScope) {
  return {
    async propose(ref:Ref, jpeg:readonly Buffer[]) {
      const k=key(ref);
      if (!jpeg.length || jpeg.length>MAX_PROPOSAL_PHOTOS) throw new OpsError(400,"แนบได้ 1–3 รูปต่อครั้ง");
      // Callers must supply JPEGs already normalized by the existing SiteTalent sanitizer.
      const photos=jpeg.map(encodePortrait), requestId=randomUUID();
      return db.run(async tx=>{
        const scope=await resolve(tx,ref,"PROPOSE");
        const [pending,state]=await Promise.all([tx.get<Proposal>(QUEUE,k),tx.get<AssetState>(STATE,k)]);
        if (pending) throw conflict();
        tx.set(QUEUE,k,{...scope,version:state?.version??"",requestId,photos});
        return {requestId};
      });
    },
    async decide(ref:Ref, req:{requestId:string; decision:"APPROVE"|"REJECT"; keepPhotoIds?:unknown; coverPhotoId?:unknown}) {
      const k=key(ref);
      if (req.decision!=="APPROVE" && req.decision!=="REJECT") throw new OpsError(400,"คำตัดสินไม่ถูกต้อง");
      return db.run(async tx=>{
        const scope=await resolve(tx,ref,"REVIEW");
        const [p,state]=await Promise.all([tx.get<Proposal>(QUEUE,k),tx.get<AssetState>(STATE,k)]);
        if (!p || p.requestId!==req.requestId ||
          p.activeSiteId!==scope.activeSiteId || p.assignmentGeneration!==scope.assignmentGeneration ||
          p.version!==(state?.version??"")) throw conflict();
        if (req.decision==="APPROVE") {
          const gallery=await approveGallery(tx,owner(ref,state),p.requestId,{images:p.photos},req.keepPhotoIds,req.coverPhotoId);
          tx.set(STATE,k,{version:p.requestId});
          tx.set(AUDIT,k+"-"+p.requestId,{...scope,action:"APPROVE",retained:gallery.ids.length,at:new Date().toISOString()});
        } else tx.set(AUDIT,k+"-"+p.requestId,{...scope,action:"REJECT",at:new Date().toISOString()});
        tx.delete(QUEUE,k);
        return {status:req.decision==="APPROVE"?"APPROVED":"REJECTED"};
      });
    },
    async pendingImage(ref:Ref, requestId:string, index:number) {
      const k=key(ref);
      if(!Number.isSafeInteger(index)||index<0||index>=MAX_PROPOSAL_PHOTOS) throw new OpsError(404,"ไม่พบรูป");
      return db.run(async tx=>{
        const scope=await resolve(tx,ref,"REVIEW");
        const p=await tx.get<Proposal>(QUEUE,k);
        if(!p||p.requestId!==requestId||p.activeSiteId!==scope.activeSiteId||
          p.assignmentGeneration!==scope.assignmentGeneration||!p.photos[index]?.jpeg) throw new OpsError(404,"ไม่พบรูป");
        return Buffer.from(p.photos[index].jpeg!,"base64");
      });
    },
    async gallery(ref:Ref) {
      const k=key(ref);
      return db.run(async tx=>{
        await resolve(tx,ref,"READ");
        return (await loadGallery(tx,owner(ref,await tx.get<AssetState>(STATE,k)))).gallery;
      });
    },
    async image(ref:Ref, photoId?:string) {
      const k=key(ref);
      return db.run(async tx=>{
        await resolve(tx,ref,"READ");
        const image=await galleryImage(tx,owner(ref,await tx.get<AssetState>(STATE,k)),photoId);
        if (!image?.jpeg) throw new OpsError(404,"ไม่พบรูปที่อนุมัติ");
        return Buffer.from(image.jpeg,"base64");
      });
    },
  };
}
