import type { App } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { LMS_PROJECT, type LmsIdentitySource } from "./lms-principal";

// Instantiate in a server-only LMS deployment that already has LMS credentials.
// Never supply a credential from the browser or initialize a second identity store.
export function lmsFirebaseIdentitySource(lmsApp: App): LmsIdentitySource {
  if (lmsApp.options.projectId !== LMS_PROJECT) {
    throw new Error("Invalid LMS Firebase project");
  }
  const auth=getAuth(lmsApp);
  const db=getFirestore(lmsApp);
  return {
    verifyIdToken(token,checkRevoked) {
      return auth.verifyIdToken(token,checkRevoked);
    },
    async loadProfile(uid) {
      const snap=await db.collection("users").doc(uid).get();
      const data=snap.data();
      if(!data || data.isActive!==true || typeof data.roleId!=="string" ||
          !Array.isArray(data.projectLocationIds) ||
          data.projectLocationIds.some((id:unknown)=>typeof id!=="string")) return null;
      return {id:snap.id,isActive:true,roleId:data.roleId,projectLocationIds:data.projectLocationIds};
    },
  };
}
