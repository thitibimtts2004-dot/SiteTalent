import { OpsError } from "../ops-contract";
import type { OpsReader, OpsTransaction } from "../ops-db";
import type { Worker } from "../workforce/types";
import { MAX_PROPOSAL_PHOTOS, MAX_WORKER_PHOTOS, type PortraitGallery } from "./contracts";
import { proposedPhotoId, stagedPhotos, type EncodedPhoto, type StagedPhotoBatch } from "./photo-stage";

const MANIFESTS = "workforcePortraits"; // Legacy record is a single {jpeg}.
const IMAGES = "workforcePortraitImages"; // A document holds at most one normalized JPEG.
export type GalleryOwner = Pick<Worker, "kind" | "id" | "hasPortrait" | "portraitVersion">;
const key = (w: GalleryOwner) => `${w.kind}-${w.id}`;
const imageKey = (w: GalleryOwner, id: string) => `${key(w)}-${id}`;
type Manifest = Partial<PortraitGallery> & EncodedPhoto;

export async function loadGallery(db: OpsReader, w: GalleryOwner) {
  const record = w.hasPortrait ? await db.get<Manifest>(MANIFESTS,key(w)) : null;
  const legacy = record?.jpeg ? {jpeg:record.jpeg} : null;
  const legacyId = w.portraitVersion || "legacy";
  const ids = record?.ids ?? (legacy ? [legacyId] : []);
  return { gallery:{ids,coverId:record?.coverId ?? (legacy ? legacyId : "")}, legacy };
}

export async function galleryImage(db: OpsReader, w: GalleryOwner, id?: string) {
  const { gallery, legacy } = await loadGallery(db,w);
  const selected = id ?? gallery.coverId;
  if (!gallery.ids.includes(selected)) return null;
  return legacy ?? db.get<EncodedPhoto>(IMAGES,imageKey(w,selected));
}

export async function approveGallery(
  tx: OpsTransaction, w: GalleryOwner, requestId: string, batch: StagedPhotoBatch | null,
  requested: unknown, primary: unknown,
) {
  const photos = stagedPhotos(batch);
  if (!photos.length || photos.length > MAX_PROPOSAL_PHOTOS || photos.some(p=>!p.jpeg)) {
    throw new OpsError(409,"ไม่พบรูปที่รอตรวจ กรุณาโหลดคิวใหม่");
  }
  const { gallery, legacy } = await loadGallery(tx,w);
  const candidates = photos.map((_,i)=>proposedPhotoId(requestId,i));
  const all = [...gallery.ids,...candidates];
  if (requested === undefined && all.length > MAX_WORKER_PHOTOS) {
    throw new OpsError(409,"รูปจะเกิน 10 ภาพ กรุณาเลือกภาพที่จะเก็บไว้ก่อนอนุมัติ");
  }
  const chosen = requested === undefined ? all : requested;
  if (!Array.isArray(chosen) || chosen.length > MAX_WORKER_PHOTOS || !chosen.every(id=>typeof id==="string"&&all.includes(id)) ||
      new Set(chosen).size !== chosen.length || !candidates.some(id=>chosen.includes(id))) {
    throw new OpsError(400,"เลือกภาพที่จะเก็บไม่เกิน 10 ภาพ และมีรูปใหม่อย่างน้อย 1 รูป");
  }
  if (all.length <= MAX_WORKER_PHOTOS && gallery.ids.some(id=>!chosen.includes(id))) {
    throw new OpsError(400,"เก็บรูปเดิมทั้งหมดเมื่อคลังยังมีที่พอ");
  }
  if (primary !== undefined && (typeof primary !== "string" || !chosen.includes(primary))) {
    throw new OpsError(400,"รูปหลักต้องอยู่ในชุดที่จะเก็บ");
  }
  const ids = all.filter(id=>chosen.includes(id));
  const coverId = typeof primary === "string" ? primary : ids.includes(gallery.coverId) ? gallery.coverId : ids[0];
  // First approval migrates any retained legacy JPEG; no production backfill required.
  if (legacy && ids.includes(gallery.coverId)) tx.set(IMAGES,imageKey(w,gallery.coverId),legacy);
  for (const id of gallery.ids) if (!legacy && !ids.includes(id)) tx.delete(IMAGES,imageKey(w,id));
  candidates.forEach((id,i)=>{if(ids.includes(id))tx.set(IMAGES,imageKey(w,id),photos[i]);});
  tx.set(MANIFESTS,key(w),{ids,coverId});
  return { ids, coverId, keptNew:candidates.filter(id=>ids.includes(id)).length, removed:gallery.ids.filter(id=>!ids.includes(id)).length };
}
