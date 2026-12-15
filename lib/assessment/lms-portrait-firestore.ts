import type { App } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { LMS_PROJECT } from "../identity/lms-principal";
import type { SharedPortraitStore } from "./shared-lms-portraits";

const ALLOWED_BUCKETS=new Set(["sharedPortraitState","sharedPortraitQueue","sharedPortraitAudit",
  "workforcePortraits","workforcePortraitImages"]);

// Separate collections inside the existing LMS Firestore database. Do not change
// LMS screens or broadly reroute its operational reads/writes to this adapter.
export function lmsPortraitFirestore(lmsApp: App): SharedPortraitStore {
  if (lmsApp.options.projectId!==LMS_PROJECT) throw new Error("Wrong Firestore project for shared portraits");
  const db=getFirestore(lmsApp);
  const ref=(bucket:string,id:string)=>{
    if(!ALLOWED_BUCKETS.has(bucket) || !/^[A-Za-z0-9_-]{1,500}$/.test(id)) throw new Error("Portrait path denied");
    return db.collection("siteTalentWorkforcePortraits").doc("v1").collection(bucket).doc(id);
  };
  return {run:fn=>db.runTransaction(tx=>fn({
    async get<T>(bucket:string,id:string){return ((await tx.get(ref(bucket,id))).data() as T|undefined)??null;},
    async list(){throw new Error("Portrait store does not allow directory queries");},
    set:(bucket,id,value)=>{tx.set(ref(bucket,id),value);},
    delete:(bucket,id)=>{tx.delete(ref(bucket,id));},
  }))};
}
