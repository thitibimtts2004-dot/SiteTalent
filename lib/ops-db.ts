/** Storage boundary for operational records. No backfills or writes on startup. */
import { getAdminDb } from "./firebaseAdmin";
import { FieldPath } from "firebase-admin/firestore";
import { OpsError } from "./ops-contract";

type Eq = Record<string, string | boolean>;
export interface OpsReader {
  get<T>(bucket: string, id: string): Promise<T | null>;
  list<T>(bucket: string, eq?: Eq, limit?: number): Promise<T[]>;
}
export interface OpsTransaction extends OpsReader {
  delete(bucket: string, id: string): void;
  set<T extends object>(bucket: string, id: string, value: T): void;
}
export interface OpsStore extends OpsReader {
  /** Explicitly bounded, ascending document-ID window; cursor does not incur offset reads. */
  listWindow<T>(bucket: string, eq: Eq, limit: number, after?: string): Promise<{id:string;value:T}[]>;
  run<T>(fn: (tx: OpsTransaction) => Promise<T>): Promise<T>;
}
type Buckets = Map<string, Map<string, object>>;

function valid(bucket: string, id?: string) {
  if (!/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(bucket) ||
      (id !== undefined && (!id || id.length > 500 || id.includes("/") || id === "." || id === ".."))) {
    throw new OpsError(400, "รหัสรายการไม่ถูกต้อง");
  }
}

function validWindow(bucket: string, limit: number, after?: string) {
  valid(bucket,after);
  if (!Number.isSafeInteger(limit) || limit<1 || limit>101) throw new OpsError(400,"ขนาดหน้ารายการไม่ถูกต้อง");
}

function memoryReader(snapshot: Buckets): OpsReader {
  return {
    async get<T>(bucket: string, id: string) {
      valid(bucket, id);
      const v = snapshot.get(bucket)?.get(id);
      return v ? structuredClone(v) as T : null;
    },
    async list<T>(bucket: string, eq?: Eq, limit?: number) {
      valid(bucket);
      const values = [...(snapshot.get(bucket)?.values() ?? [])]
        .filter((v) => Object.entries(eq ?? {}).every(([k, expected]) => (v as Record<string,unknown>)[k] === expected));
      return structuredClone(limit ? values.slice(0, limit) : values) as T[];
    },
  };
}

/** Used only by synthetic QA. Serial committed views and rollback on thrown transactions. */
export function createMemoryOpsStore(): OpsStore {
  let records: Buckets = new Map();
  let tail = Promise.resolve();
  return {
    get: (b, id) => memoryReader(records).get(b, id),
    list: (b, eq, limit) => memoryReader(records).list(b, eq, limit),
    async listWindow<T>(b:string,eq:Eq,limit:number,after?:string) {
      validWindow(b,limit,after);
      return structuredClone([...records.get(b)?.entries()??[]]
        .filter(([id,v])=>(after===undefined||id>after)&&Object.entries(eq).every(([k,expected])=>(v as Record<string,unknown>)[k]===expected))
        .sort(([a],[b])=>a<b?-1:a>b?1:0).slice(0,limit)
        .map(([id,value])=>({id,value:value as T})));
    },
    async run<T>(fn: (tx: OpsTransaction) => Promise<T>) {
      const prev = tail;
      let release!: () => void;
      tail = new Promise<void>((done) => { release = done; });
      await prev;
      try {
        const draft = structuredClone(records);
        const reader = memoryReader(draft);
        let wrote = false;
        const checkRead = () => { if (wrote) throw new Error("All transaction reads must precede writes"); };
        const tx: OpsTransaction = {
          get: (b, id) => { checkRead(); return reader.get(b, id); },
          list: (b, eq, limit) => { checkRead(); return reader.list(b, eq, limit); },
          delete(bucket, id) {
            valid(bucket, id);
            wrote = true;
            draft.get(bucket)?.delete(id);
          },
          set(bucket, id, value) {
            valid(bucket, id);
            wrote = true;
            if (!draft.has(bucket)) draft.set(bucket, new Map());
            draft.get(bucket)!.set(id, structuredClone(value));
          },
        };
        const result = await fn(tx);
        records = draft;
        return result;
      } finally {
        release();
      }
    },
  };
}

export function isOpsMemoryMode(): boolean {
  return process.env.SITETALENT_OPS_TEST_MODE === "memory";
}

const singleton = globalThis as typeof globalThis & { __siteTalentSyntheticOps?: OpsStore };

export function opsStore(): OpsStore {
  if (isOpsMemoryMode()) {
    if (process.env.FIREBASE_SERVICE_ACCOUNT_PATH || process.env.GOOGLE_APPLICATION_CREDENTIALS ||
        process.env.FIREBASE_CONFIG || process.env.K_SERVICE) {
      throw new OpsError(503, "ห้ามเปิดโหมดทดสอบในสภาพแวดล้อมที่เชื่อมฐานข้อมูลจริง");
    }
    return (singleton.__siteTalentSyntheticOps ??= createMemoryOpsStore());
  }
  const db = getAdminDb();
  if (!db) throw new OpsError(503, "ยังไม่ได้ตั้งค่าฐานข้อมูลสำหรับการจัดการแรงงาน");
  const col = (bucket: string) => {
    valid(bucket);
    return db.collection("sitetalentOperationsV1").doc("records").collection(bucket);
  };
  const doc = (b: string, id: string) => { valid(b, id); return col(b).doc(id); };
  const query = (b: string, eq?: Eq, limit?: number) => {
    let q: FirebaseFirestore.Query = col(b);
    for (const [field, v] of Object.entries(eq ?? {})) q = q.where(field, "==", v);
    return limit ? q.limit(limit) : q;
  };
  return {
    async get<T>(b: string, id: string) {
      const s = await doc(b, id).get();
      return s.exists ? s.data() as T : null;
    },
    async list<T>(b: string, eq?: Eq, limit?: number) {
      return (await query(b, eq, limit).get()).docs.map((d) => d.data() as T);
    },
    async listWindow<T>(b:string,eq:Eq,limit:number,after?:string) {
      validWindow(b,limit,after);
      let q=query(b,eq).orderBy(FieldPath.documentId());
      if(after!==undefined)q=q.startAfter(after);
      return (await q.limit(limit).get()).docs.map(d=>({id:d.id,value:d.data() as T}));
    },
    run<T>(fn: (tx: OpsTransaction) => Promise<T>) {
      return db.runTransaction((tx) => fn({
        async get<U>(b: string, id: string) {
          const s = await tx.get(doc(b, id));
          return s.exists ? s.data() as U : null;
        },
        async list<U>(b: string, eq?: Eq, limit?: number) {
          return (await tx.get(query(b, eq, limit))).docs.map((d) => d.data() as U);
        },
        delete(b, id) { tx.delete(doc(b, id)); },
        set(b, id, value) { tx.set(doc(b, id), value); },
      }));
    },
  };
}
