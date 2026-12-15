import { createHash, randomBytes } from "node:crypto";
import {
  generateRegistrationOptions, verifyRegistrationResponse, generateAuthenticationOptions,
  verifyAuthenticationResponse, type AuthenticationResponseJSON, type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { opsStore, type OpsStore } from "../ops-db";
import { OpsError } from "../ops-contract";
import { REMEMBERED_BROWSER_SECONDS } from "./passkey-config";
import { readIdentityAccount, readActiveSessionAccount, takeAttempt, verifyPassword, writeLoginSession } from "./service";

const DEVICES = "identityRememberedBrowsers";
const ENROLL = "identityPasskeyEnrollment";
const MAX_BROWSERS = 8;
const CHALLENGE_MS = 3 * 60_000;
const opaque = () => randomBytes(32).toString("base64url");
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const validOpaque = (value?: string): value is string => /^[A-Za-z0-9_-]{43}$/.test(value ?? "");
type Enrollment = { challenge:string; sessionHash:string; version:number; expiresAt:number };
type Device = {
  recordId:string; userId:string; version:number; credentialId:string; publicKey:string; counter:number; expiresAt:number;
  challenge?:string; challengeExpiresAt?:number;
};
const untrusted = () => new OpsError(401,"ใช้ Passkey ไม่ได้ กรุณาเข้าสู่ระบบด้วยรหัสผ่าน");
const invalid = () => new OpsError(400,"ยืนยัน Passkey ไม่สำเร็จ กรุณาเริ่มใหม่");
const rp = (origin:string) => new URL(origin).hostname;

export async function startEnrollment(input:{session:string; password:string; origin:string}, store:OpsStore=opsStore()) {
  const a=await readActiveSessionAccount(store,input.session);
  if (!a) throw untrusted();
  await takeAttempt(`passkey-enroll:${a.id}`,8,store);
  if (!input.password || !(await verifyPassword(input.password,a.passwordHash))) throw new OpsError(401,"รหัสผ่านปัจจุบันไม่ถูกต้อง");
  const options=await generateRegistrationOptions({
    rpName:"SiteTalent", rpID:rp(input.origin), userName:a.email, userDisplayName:a.displayName,
    userID:Buffer.from(a.id,"hex"), attestationType:"none", timeout:120000,
    authenticatorSelection:{authenticatorAttachment:"platform", residentKey:"preferred", userVerification:"required"},
  });
  await store.run(async tx=>{
    const fresh=await readActiveSessionAccount(tx,input.session);
    if (!fresh || fresh.id!==a.id || fresh.authVersion!==a.authVersion) throw untrusted();
    tx.set(ENROLL,a.id,{challenge:options.challenge,sessionHash:hash(input.session),version:a.authVersion,expiresAt:Date.now()+CHALLENGE_MS});
  });
  return options;
}

export async function finishEnrollment(input:{session:string; existing?:string; origin:string; response:RegistrationResponseJSON}, store:OpsStore=opsStore()) {
  if (!validOpaque(input.session)) throw untrusted();
  const sessionId=hash(input.session), browser=opaque();
  return store.run(async tx=>{
    const now=Date.now();
    const a=await readActiveSessionAccount(tx,input.session,now);
    if (!a) throw untrusted();
    const entry=await tx.get<Enrollment>(ENROLL,a.id);
    if (!entry || entry.sessionHash!==sessionId || entry.version!==a.authVersion || entry.expiresAt<=now) throw untrusted();
    const result=await verifyRegistrationResponse({
      response:input.response, expectedChallenge:entry.challenge, expectedOrigin:input.origin,
      expectedRPID:rp(input.origin), requireUserVerification:true,
    }).catch(()=>null);
    if (!result?.verified || !result.registrationInfo) throw invalid();
    const { id, publicKey, counter }=result.registrationInfo.credential;
    const existingId=validOpaque(input.existing)?hash(input.existing):null;
    const devices=await tx.list<Device>(DEVICES,{userId:a.id});
    const obsolete=devices.filter(d=>d.version!==a.authVersion || d.expiresAt<=now);
    const retained=devices.filter(d=>d.version===a.authVersion && d.expiresAt>now && d.recordId!==existingId);
    if (retained.length>=MAX_BROWSERS) throw new OpsError(409,"จำเบราว์เซอร์ครบ 8 ที่แล้ว กรุณาเลิกจำบนเครื่องเดิมก่อน");
    for (const d of obsolete) if (d.recordId!==existingId) tx.delete(DEVICES,d.recordId);
    // Replace the old remembered state only after successful verification.
    if (existingId) tx.delete(DEVICES,existingId);
    tx.delete(ENROLL,a.id);
    tx.set<Device>(DEVICES,hash(browser),{
      recordId:hash(browser),userId:a.id,version:a.authVersion,credentialId:id,publicKey:Buffer.from(publicKey).toString("base64url"),
      counter,expiresAt:now+REMEMBERED_BROWSER_SECONDS*1000,
    });
    return browser;
  });
}

export async function startPasskeyLogin(browser:string, origin:string, store:OpsStore=opsStore()) {
  if (!validOpaque(browser)) throw untrusted();
  const id=hash(browser);
  // Check the opaque handle before creating any writes for this unauthenticated flow.
  const found=await store.get<Device>(DEVICES,id);
  if (!found || found.expiresAt<=Date.now()) throw untrusted();
  await takeAttempt(`passkey-login:${found.userId}`,12,store);
  return store.run(async tx=>{
    const entry=await tx.get<Device>(DEVICES,id);
    if (!entry || entry.expiresAt<=Date.now()) throw untrusted();
    const a=await readIdentityAccount(tx,entry.userId);
    if (!a || a.status!=="ACTIVE" || entry.version!==a.authVersion) throw untrusted();
    const options=await generateAuthenticationOptions({
      rpID:rp(origin), allowCredentials:[{id:entry.credentialId}], userVerification:"required", timeout:120000,
    });
    tx.set(DEVICES,id,{...entry,challenge:options.challenge,challengeExpiresAt:Date.now()+CHALLENGE_MS});
    return options;
  });
}

export async function finishPasskeyLogin(input:{browser:string; origin:string; response:AuthenticationResponseJSON}, store:OpsStore=opsStore()) {
  if (!validOpaque(input.browser)) throw untrusted();
  const id=hash(input.browser), token=opaque(), activityId=randomBytes(16).toString("hex");
  return store.run(async tx=>{
    const now=Date.now();
    const entry=await tx.get<Device>(DEVICES,id);
    if (!entry?.challenge || !entry.challengeExpiresAt || entry.expiresAt<=now ||
      entry.challengeExpiresAt<=now || input.response?.id!==entry.credentialId) throw untrusted();
    const a=await readIdentityAccount(tx,entry.userId);
    if (!a || a.status!=="ACTIVE" || entry.version!==a.authVersion) throw untrusted();
    const result=await verifyAuthenticationResponse({
      response:input.response, expectedChallenge:entry.challenge, expectedOrigin:input.origin,
      expectedRPID:rp(input.origin), requireUserVerification:true, credential:{
        id:entry.credentialId, publicKey:Buffer.from(entry.publicKey,"base64url"), counter:entry.counter,
      },
    }).catch(()=>null);
    const {challenge:_,challengeExpiresAt:__,...base}=entry;
    if (!result?.verified) {
      tx.set(DEVICES,id,base); // Invalid signed attempt consumes its challenge too.
      return null;
    }
    tx.set(DEVICES,id,{...base,counter:result.authenticationInfo.newCounter});
    writeLoginSession(tx,a,token,activityId,now);
    return token;
  });
}

export async function forgetPasskeyBrowser(browser:string|undefined, store:OpsStore=opsStore()) {
  if (validOpaque(browser)) await store.run(async tx=>{tx.delete(DEVICES,hash(browser));});
}

export async function rememberedForAccount(browser:string|undefined, userId:string, store:OpsStore=opsStore()) {
  if (!validOpaque(browser)) return false;
  const d=await store.get<Device>(DEVICES,hash(browser));
  if (!d || d.userId!==userId || d.expiresAt<=Date.now()) return false;
  const a=await readIdentityAccount(store,userId);
  return !!a && a.status==="ACTIVE" && a.authVersion===d.version;
}
