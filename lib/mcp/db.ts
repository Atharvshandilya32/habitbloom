// Minimal database interface so the tools work against Firebase in production
// and an in-memory store in tests.

export interface Db {
  get(path: string): Promise<unknown>;
  set(path: string, value: unknown): Promise<void>;
  remove(path: string): Promise<void>;
  /** Atomic multi-path write under `path`: each key is a relative path, null deletes it. */
  update(path: string, values: Record<string, unknown>): Promise<void>;
}

/** Firebase Realtime Database via the Admin SDK (bypasses security rules, so every path is scoped to the token's uid). */
export async function createFirebaseDb(): Promise<Db> {
  const { initializeApp, cert, getApps } = await import("firebase-admin/app");
  const { getDatabase } = await import("firebase-admin/database");

  const databaseURL = process.env.FIREBASE_DATABASE_URL;
  const rawKey = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!databaseURL) throw new Error("FIREBASE_DATABASE_URL is not set");
  if (!rawKey) throw new Error("FIREBASE_SERVICE_ACCOUNT is not set (paste the service-account JSON, or its base64)");

  const json = rawKey.trim().startsWith("{") ? rawKey : Buffer.from(rawKey, "base64").toString("utf8");
  const app = getApps()[0] ?? initializeApp({ credential: cert(JSON.parse(json)), databaseURL });
  const rtdb = getDatabase(app);

  return {
    async get(path) {
      const snap = await rtdb.ref(path).get();
      return snap.exists() ? snap.val() : null;
    },
    async set(path, value) {
      await rtdb.ref(path).set(value);
    },
    async remove(path) {
      await rtdb.ref(path).remove();
    },
    async update(path, values) {
      if (Object.keys(values).length) await rtdb.ref(path).update(values);
    },
  };
}

/** In-memory database with the same path semantics, for tests and local demos. */
export function createMemoryDb(initial: Record<string, unknown> = {}): Db & { dump(): unknown } {
  const root: Record<string, unknown> = structuredClone(initial);
  const parts = (p: string) => p.split("/").filter(Boolean);

  const db: Db & { dump(): unknown } = {
    dump: () => root,
    async get(path) {
      let node: unknown = root;
      for (const k of parts(path)) {
        if (node == null || typeof node !== "object") return null;
        node = (node as Record<string, unknown>)[k];
      }
      return node === undefined ? null : structuredClone(node);
    },
    async set(path, value) {
      const ks = parts(path);
      let node = root as Record<string, unknown>;
      for (const k of ks.slice(0, -1)) {
        if (typeof node[k] !== "object" || node[k] === null) node[k] = {};
        node = node[k] as Record<string, unknown>;
      }
      node[ks[ks.length - 1]] = structuredClone(value);
    },
    async remove(path) {
      const ks = parts(path);
      let node = root as Record<string, unknown>;
      for (const k of ks.slice(0, -1)) {
        if (typeof node[k] !== "object" || node[k] === null) return;
        node = node[k] as Record<string, unknown>;
      }
      delete node[ks[ks.length - 1]];
    },
    async update(path, values) {
      // Validate everything first so a bad key changes nothing, like RTDB.
      const entries = Object.entries(values).map(([k, v]) => [`${path}/${k}`, v] as const);
      for (const [p] of entries) if (!parts(p).length) throw new Error("Invalid update path");
      for (const [p, v] of entries) {
        if (v === null) await db.remove(p);
        else await db.set(p, v);
      }
    },
  };
  return db;
}
