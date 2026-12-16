import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { OpsError, type OpsActor, type OpsProject } from "../ops-contract";
import { type OpsTransaction, opsStore } from "../ops-db";
import { localIdentityEnabled } from "./lms-mode";
import { ACTIVITY_MAX_AGE_MS, ACTIVITY_WRITE_MS, SESSION_IDLE_MS, type IdleState } from "./idle-config";

const USERS = "identityUsers";
const SESSIONS = "identitySessions";
const CONFIG = "identityConfig";
const THROTTLE = "identityThrottle";
const PROJECT_ALIASES = "identityProjectAliases";
const CREDENTIAL_WINDOW = 15 * 60_000;
export const SESSION_SECONDS = 12 * 60 * 60;
const LOGIN_ERROR = "อีเมลหรือรหัสผ่านไม่ถูกต้อง หรือบัญชียังไม่พร้อมใช้งาน";
export type AccountStatus = "PENDING" | "ACTIVE" | "DISABLED";
export type AccountSummary = OpsActor & { status: AccountStatus; requestedProjectId: string };
export type Account = AccountSummary & { passwordHash: string; authVersion: number };
type LoginSession = {
  userId: string;
  authVersion: number;
  expiresAt: number;
  activityId: string;
  lastActivityAt: number;
  lastActivityWriteAt: number;
};
type Attempt = { startedAt: number; count: number };
type BootMarker = { userId: string };
type OwnerSetup = { email: string; tokenHash: string; expiresAt: number; consumedAt?: number };
type AuthStore = ReturnType<typeof opsStore>;

const digest = (s: string) => createHash("sha256").update(s).digest("hex");
function opaqueEqual(a: string, b: string) {
  return timingSafeEqual(Buffer.from(digest(a), "hex"), Buffer.from(digest(b), "hex"));
}
export function normalizeEmail(value: string) {
  const clean = value.trim().toLowerCase();
  if (clean.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
    throw new OpsError(400, "กรุณากรอกอีเมลให้ถูกต้อง");
  }
  return clean;
}
function passwordRule(value: string) {
  if (value.length < 12 || Buffer.byteLength(value) > 256) {
    throw new OpsError(400, "ตั้งรหัสผ่านอย่างน้อย 12 ตัวอักษร และไม่เกิน 256 ไบต์");
  }
}
const derive = (password: string, salt: string) => new Promise<Buffer>((resolve, reject) => {
  scrypt(password, Buffer.from(salt, "hex"), 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 },
    (err, key) => err ? reject(err) : resolve(key));
});
export async function hashPassword(password: string) {
  passwordRule(password);
  const salt = randomBytes(16).toString("hex");
  return `s1:${salt}:${(await derive(password, salt)).toString("hex")}`;
}
export async function verifyPassword(password: string, hash?: string) {
  if (Buffer.byteLength(password) > 256) return false;
  const [version, salt, expected] = (hash ?? "").split(":");
  const valid = version === "s1" && /^[a-f0-9]{32}$/.test(salt ?? "") && /^[a-f0-9]{128}$/.test(expected ?? "");
  const calculated = await derive(password, valid ? salt : "0".repeat(32));
  return timingSafeEqual(calculated, Buffer.from(valid ? expected : "0".repeat(128), "hex")) && valid;
}
function actorView({ id, email, displayName, role, projectIds }: Account): OpsActor {
  return { id, email, displayName, role, projectIds };
}
function accountView(a: Account): AccountSummary {
  return { ...actorView(a), status: a.status, requestedProjectId: a.requestedProjectId };
}
function activeOrg(a: Account | null) {
  if (!a || a.status !== "ACTIVE" || a.role !== "ORG_ADMIN") throw new OpsError(403, "สงวนสิทธิ์สำหรับผู้ดูแลระบบส่วนกลาง");
}
function safeId(id: string) {
  return /^[a-z0-9][a-z0-9_-]{0,63}$/.test(id);
}
export async function publicProjects(store: AuthStore = opsStore()) {
  const projects = await store.list<OpsProject>("projects", { active: true }, 500);
  return projects.sort((a, b) => a.name.localeCompare(b.name, "th")).map(({id,name}) => ({ id, name }));
}
export async function register(input: {email:string;displayName:string;password:string;projectId:string}, store: AuthStore = opsStore()) {
  const email = normalizeEmail(input.email);
  const displayName = input.displayName.trim();
  if (!displayName || displayName.length > 120) throw new OpsError(400, "กรุณากรอกชื่อผู้ใช้งาน (ไม่เกิน 120 ตัวอักษร)");
  if (!safeId(input.projectId)) throw new OpsError(400, "กรุณาเลือกโครงการ");
  if (email === process.env.SITETALENT_BOOTSTRAP_EMAIL?.trim().toLowerCase()) return;
  const id = digest(email);
  const passwordHash = await hashPassword(input.password);
  await store.run(async (tx) => {
    const project = await tx.get<OpsProject>("projects", input.projectId);
    const existing = await tx.get<Account>(USERS, id);
    if (!project?.active) throw new OpsError(400, "กรุณาเลือกโครงการที่เปิดใช้งาน");
    if (existing) return;
    const account: Account = { id, email, displayName, role:"SITE_ADMIN", status:"PENDING", projectIds:[], requestedProjectId:input.projectId, passwordHash, authVersion:1 };
    tx.set(USERS, id, account);
  });
}

async function tryBootstrap(email: string, password: string, store: AuthStore) {
  const configuredEmail = process.env.SITETALENT_BOOTSTRAP_EMAIL?.trim().toLowerCase();
  const configuredPassword = process.env.SITETALENT_BOOTSTRAP_PASSWORD;
  if (!configuredEmail || !configuredPassword || !opaqueEqual(email, configuredEmail) ||
     !opaqueEqual(password, configuredPassword) || configuredPassword.length < 12 || Buffer.byteLength(configuredPassword) > 256) return;
  if (await store.get<BootMarker>(CONFIG, "bootstrap")) return;
  const passwordHash = await hashPassword(password);
  const id = digest(email);
  await store.run(async (tx) => {
    const marker = await tx.get<BootMarker>(CONFIG, "bootstrap");
    if (marker) return;
    const old = await tx.get<Account>(USERS, id);
    const admins = await tx.list<Account>(USERS, { role:"ORG_ADMIN" }, 1);
    if (admins.length || (old && old.status !== "PENDING")) return;
    const a: Account = { id, email, displayName:"ผู้ดูแลระบบส่วนกลาง", role:"ORG_ADMIN", status:"ACTIVE", requestedProjectId:"", projectIds:[], passwordHash, authVersion:(old?.authVersion ?? 0) + 1 };
    tx.set(USERS, id, a);
    tx.set(CONFIG, "bootstrap", { userId:id });
  });
}

/** A privately provisioned, single-use claim for the first central administrator. */
export async function claimOwnerSetup(token: string, password: string, store: AuthStore = opsStore(), now = Date.now()) {
  const failure = () => new OpsError(400, "ลิงก์ตั้งบัญชีใช้ไม่ได้ หมดอายุ หรือถูกใช้แล้ว");
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw failure();
  const tokenHash = digest(token);
  const usable = (setup: OwnerSetup | null) => setup && !setup.consumedAt && typeof setup.tokenHash === "string" && setup.expiresAt > now && opaqueEqual(tokenHash, setup.tokenHash);
  const setup = await store.get<OwnerSetup>(CONFIG, "ownerSetup");
  if (!setup || !usable(setup)) throw failure();
  const email = normalizeEmail(setup.email);
  const id = digest(email);
  const passwordHash = await hashPassword(password);
  await store.run(async (tx) => {
    const current = await tx.get<OwnerSetup>(CONFIG, "ownerSetup");
    const marker = await tx.get<BootMarker>(CONFIG, "bootstrap");
    const oldAccount = await tx.get<Account>(USERS, id);
    const admins = await tx.list<Account>(USERS, { role:"ORG_ADMIN" }, 1);
    if (!current || !usable(current) || current.email !== setup.email || marker || admins.length || (oldAccount && oldAccount.status!=="PENDING")) {
      throw failure();
    }
    const account: Account = {id,email,displayName:"ผู้ดูแลระบบส่วนกลาง",role:"ORG_ADMIN",status:"ACTIVE",projectIds:[],requestedProjectId:"",passwordHash,authVersion:(oldAccount?.authVersion??0)+1};
    tx.set(USERS, id, account);
    tx.set(CONFIG, "bootstrap", {userId:id});
    tx.set(CONFIG, "ownerSetup", {email,expiresAt:current.expiresAt,consumedAt:now});
  });
}
export async function takeAttempt(key: string, limit: number, store: AuthStore = opsStore(), now=Date.now()) {
  const id = digest(key);
  await store.run(async (tx) => {
    const stored = await tx.get<Attempt>(THROTTLE, id);
    const previous = stored && now - stored.startedAt < CREDENTIAL_WINDOW ? stored : { startedAt:now, count:0 };
    if (previous.count >= limit) throw new OpsError(429, "ลองหลายครั้งเกินไป กรุณารอ 15 นาทีแล้วลองใหม่");
    tx.set(THROTTLE, id, { startedAt:previous.startedAt, count:previous.count + 1 });
  });
}
export async function login(input:{email:string;password:string}, store: AuthStore = opsStore()) {
  let email: string;
  try { email = normalizeEmail(input.email); } catch { throw new OpsError(401, LOGIN_ERROR); }
  const id = digest(email);
  await takeAttempt(`login:${email}`, 12, store);
  await tryBootstrap(email, input.password, store);
  const original = await store.get<Account>(USERS, id);
  if (!(await verifyPassword(input.password, original?.passwordHash)) || original?.status !== "ACTIVE") {
    throw new OpsError(401, LOGIN_ERROR);
  }
  const token = randomBytes(32).toString("base64url");
  const activityId = randomBytes(16).toString("hex");
  await store.run(async (tx) => {
    const current = await tx.get<Account>(USERS, id);
    if (!current || current.status !== "ACTIVE" || current.authVersion !== original.authVersion) {
      throw new OpsError(401, LOGIN_ERROR);
    }
    writeLoginSession(tx, current, token, activityId);
    tx.set(THROTTLE, digest(`login:${email}`), { startedAt:Date.now(), count:0 });
  });
  return token;
}
export function writeLoginSession(tx: OpsTransaction, account: Account, token: string, activityId: string, now=Date.now()) {
  const session: LoginSession = {
    userId:account.id, authVersion:account.authVersion, expiresAt:now + SESSION_SECONDS * 1000,
    activityId, lastActivityAt:now, lastActivityWriteAt:now,
  };
  tx.set(SESSIONS, digest(token), session);
}
export async function readIdentityAccount(reader: Pick<AuthStore,"get">, userId: string) {
  return reader.get<Account>(USERS, userId);
}
export async function readActiveSessionAccount(reader: Pick<AuthStore,"get">, token: string, now=Date.now()) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const session = await reader.get<LoginSession>(SESSIONS, digest(token));
  if (!session || !sessionIdleState(session, now)) return null;
  const account = await readIdentityAccount(reader, session.userId);
  return sessionAccountIsActive(account, session) ? account : null;
}
function sessionIdleState(s: LoginSession | null, now: number): IdleState | null {
  if (!s || !Number.isSafeInteger(s.expiresAt) || !Number.isSafeInteger(s.lastActivityAt) ||
      !Number.isSafeInteger(s.lastActivityWriteAt) || s.lastActivityAt <= 0 ||
      typeof s.activityId !== "string" || !/^[a-f0-9]{32}$/.test(s.activityId)) {
    // Pre-release sessions have no provable last activity. Reject and require a new login.
    return null;
  }
  const idleExpiresAt = Math.min(s.expiresAt, s.lastActivityAt + SESSION_IDLE_MS);
  return idleExpiresAt > now ? {
    activityId:s.activityId, idleExpiresAt, nextWriteAt:s.lastActivityWriteAt + ACTIVITY_WRITE_MS, checkedAt:now,
  } : null;
}
function sessionAccountIsActive(a: Account | null, s: LoginSession): a is Account {
  return !!a && a.status === "ACTIVE" && a.authVersion === s.authVersion &&
    (a.role === "ORG_ADMIN" || a.role === "SITE_ADMIN");
}
export async function getSessionFromToken(token: string, store: AuthStore = opsStore(), now = Date.now()) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const session = await store.get<LoginSession>(SESSIONS, digest(token));
  const idle = sessionIdleState(session, now);
  if (!session || !idle) return null;
  const a = await store.get<Account>(USERS, session.userId);
  if (!sessionAccountIsActive(a, session)) return null;
  if (a.role === "ORG_ADMIN") return { actor:actorView(a), idle };
  const scoped = await Promise.all(a.projectIds.map((id) => store.get<OpsProject>("projects", id)));
  const actor = { ...actorView(a), projectIds:scoped.filter((p) => p?.active).map((p) => p!.id) };
  return { actor, idle };
}
export async function actorFromToken(token: string, store: AuthStore = opsStore(), now = Date.now()): Promise<OpsActor|null> {
  return (await getSessionFromToken(token, store, now))?.actor ?? null;
}

/** Extend only on a recent user interaction, never on a background read.
 * Browser timers coalesce events; the transaction independently bounds writes across tabs.
 * A reported event age can only shorten the extension, never exceed server receipt time. */
export async function recordSessionActivity(token: string, ageMs: number, store: AuthStore = opsStore(), clock = Date.now): Promise<IdleState | null> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token) || !Number.isSafeInteger(ageMs) || ageMs < 0 || ageMs > ACTIVITY_MAX_AGE_MS) return null;
  const now = clock();
  const id = digest(token);
  const observed = await store.get<LoginSession>(SESSIONS, id);
  const idle = sessionIdleState(observed, now);
  if (!observed || !idle) return null;
  const a = await store.get<Account>(USERS, observed.userId);
  if (!sessionAccountIsActive(a, observed)) return null;
  const activityAt = now - ageMs;
  if (now < idle.nextWriteAt || activityAt <= observed.lastActivityAt) return idle;
  return store.run(async (tx) => {
    const current = await tx.get<LoginSession>(SESSIONS, id);
    const txNow = clock();
    const state = sessionIdleState(current, txNow);
    if (!current || !state) return null;
    const account = await tx.get<Account>(USERS, current.userId);
    if (!sessionAccountIsActive(account, current)) return null;
    if (txNow < state.nextWriteAt || activityAt <= current.lastActivityAt) return state;
    const next = { ...current, lastActivityAt:activityAt, lastActivityWriteAt:txNow };
    tx.set(SESSIONS, id, next);
    return sessionIdleState(next, txNow);
  });
}
export async function revokeToken(token: string, store: AuthStore = opsStore()) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return;
  const id = digest(token);
  await store.run(async (tx) => {
    const session = await tx.get<LoginSession>(SESSIONS, id);
    if (session?.expiresAt && session.expiresAt > Date.now()) tx.set(SESSIONS, id, { ...session, expiresAt:0 });
  });
}
export async function changePassword(actor: OpsActor, oldPassword: string, newPassword: string, store: AuthStore = opsStore()) {
  await takeAttempt(`password:${actor.id}`, 8, store);
  const a = await store.get<Account>(USERS, actor.id);
  if (!(await verifyPassword(oldPassword,a?.passwordHash)) || a?.status !== "ACTIVE") throw new OpsError(400, "รหัสผ่านเดิมไม่ถูกต้อง");
  if (opaqueEqual(oldPassword,newPassword)) throw new OpsError(400, "รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสเดิม");
  const passwordHash = await hashPassword(newPassword);
  await store.run(async (tx) => {
    const current=await tx.get<Account>(USERS,actor.id);
    if (!current || current.status !== "ACTIVE" || current.authVersion !== a.authVersion) throw new OpsError(409, "บัญชีมีการเปลี่ยนแปลง กรุณาเข้าสู่ระบบใหม่");
    tx.set(USERS, current.id, { ...current, passwordHash, authVersion:current.authVersion + 1 });
    tx.set(THROTTLE, digest(`password:${actor.id}`), {startedAt:Date.now(),count:0});
  });
}
export async function adminOverview(actor: OpsActor, store: AuthStore = opsStore()) {
  if (actor.projectScope==="LMS_MAPPED") {
    if (actor.role!=="ORG_ADMIN") throw new OpsError(403,"สงวนสิทธิ์สำหรับผู้ดูแลระบบส่วนกลาง");
    const projects=(await Promise.all(actor.projectIds.map(id=>store.get<OpsProject>("projects",id)))).filter((p):p is OpsProject=>!!p?.active);
    return {accounts:[] as AccountSummary[],projects};
  }
  if (!localIdentityEnabled()) {
    if (actor.role!=="ORG_ADMIN") throw new OpsError(403,"สงวนสิทธิ์สำหรับผู้ดูแลระบบส่วนกลาง");
    return {accounts:[] as AccountSummary[],projects:await store.list<OpsProject>("projects",undefined,500)};
  }
  activeOrg(await store.get<Account>(USERS, actor.id));
  const [accounts,projects] = await Promise.all([store.list<Account>(USERS, undefined, 500),store.list<OpsProject>("projects", undefined, 500)]);
  return { accounts:accounts.map(accountView).sort((a,b) => Number(b.status==="PENDING")-Number(a.status==="PENDING") || a.displayName.localeCompare(b.displayName,"th")), projects:projects.sort((a,b)=>a.name.localeCompare(b.name,"th")) };
}
export async function saveProject(actor: OpsActor, input:OpsProject, store: AuthStore = opsStore()) {
  const id=input.id.trim().toLowerCase(),name=input.name.trim(),legacySiteName=(input.legacySiteName??"").trim();
  if (!safeId(id) || !name || name.length>120 || legacySiteName.length>160) throw new OpsError(400,"ข้อมูลโครงการไม่ถูกต้อง ใช้รหัสภาษาอังกฤษ ตัวเลข ขีดหรือขีดล่าง (ไม่เกิน 64 ตัว)");
  await store.run(async (tx) => {
    if (localIdentityEnabled()) activeOrg(await tx.get<Account>(USERS, actor.id));
    else if (actor.role!=="ORG_ADMIN") throw new OpsError(403,"สงวนสิทธิ์สำหรับผู้ดูแลระบบส่วนกลาง");
    const old=await tx.get<OpsProject>("projects",id);
    const previous=old?.legacySiteName ?? "";
    const nextAlias=legacySiteName ? await tx.get<{projectId:string}>(PROJECT_ALIASES,digest(legacySiteName)) : null;
    const oldAlias=previous && previous!==legacySiteName ? await tx.get<{projectId:string}>(PROJECT_ALIASES,digest(previous)) : null;
    const matches=legacySiteName ? await tx.list<OpsProject>("projects",{legacySiteName}, 500) : [];
    if ((nextAlias?.projectId && nextAlias.projectId!==id) || matches.some((p)=>p.id!==id)) {
      throw new OpsError(409,"ชื่ออ้างอิงสรุปเดิมถูกใช้กับโครงการอื่นแล้ว");
    }
    if (previous && previous!==legacySiteName && oldAlias?.projectId===id) tx.set(PROJECT_ALIASES,digest(previous),{projectId:""});
    if (legacySiteName) tx.set(PROJECT_ALIASES,digest(legacySiteName),{projectId:id});
    tx.set("projects",id,{id,name,active:input.active,legacySiteName});
  });
}
export async function saveAccount(actor: OpsActor, input:{userId:string;status:AccountStatus;projectIds:string[]}, store: AuthStore=opsStore()) {
  const ids=[...new Set(input.projectIds)];
  if (!/^[a-f0-9]{64}$/.test(input.userId) || !["PENDING","ACTIVE","DISABLED"].includes(input.status) ||
      ids.length>40 || ids.some((id)=>!safeId(id))) throw new OpsError(400,"ข้อมูลบัญชีหรือโครงการไม่ถูกต้อง");
  if (input.status==="ACTIVE" && !ids.length) throw new OpsError(400,"กรุณาเลือกอย่างน้อยหนึ่งโครงการก่อนเปิดใช้งาน");
  await store.run(async (tx) => {
    activeOrg(await tx.get<Account>(USERS, actor.id));
    const a=await tx.get<Account>(USERS,input.userId);
    if (!a || a.role!=="SITE_ADMIN") throw new OpsError(404,"ไม่พบบัญชีผู้ดูแลรายไซต์");
    const projects=await Promise.all(ids.map((id)=>tx.get<OpsProject>("projects",id)));
    if (projects.some((p)=>!p?.active)) throw new OpsError(400,"เลือกได้เฉพาะโครงการที่เปิดใช้งาน");
    tx.set(USERS,a.id,{...a,status:input.status,projectIds:ids,authVersion:a.authVersion+1});
  });
}
