import { createHash } from "node:crypto";
import type { Db } from "./db.js";
import { isValidTimeZone } from "./dates.js";

// Personal connector tokens. The web app generates `hb_<random>` in the browser,
// stores only its SHA-256 at mcpTokens/{hash} = { uid, timezone, createdAt },
// and shows the raw token once. Claude sends it as `Authorization: Bearer hb_...`.

export const TOKEN_PATTERN = /^hb_[A-Za-z0-9_-]{32,128}$/;

export const LAST_USED_RESOLUTION_MS = 5 * 60_000;

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export interface TokenOwner {
  uid: string;
  timeZone: string;
}

export async function resolveToken(db: Db, header: string | undefined, fallbackTz: string): Promise<TokenOwner | null> {
  const token = header?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!token || !TOKEN_PATTERN.test(token)) return null;
  const hash = hashToken(token);
  const record = (await db.get(`mcpTokens/${hash}`)) as
    | { uid?: string; timezone?: string; revoked?: boolean; lastUsedAt?: number }
    | null;
  if (!record?.uid || record.revoked) return null;
  // Lets the user see in HabitBloom when Claude last connected (mcpTokens isn't readable from the
  // browser, so it's mirrored under the user). Written at most every 5 minutes; a failed write
  // never fails the request.
  const now = Date.now();
  if (typeof record.lastUsedAt !== "number" || now - record.lastUsedAt > LAST_USED_RESOLUTION_MS) {
    await Promise.all([
      db.set(`mcpTokens/${hash}/lastUsedAt`, now),
      db.set(`users/${record.uid}/mcpTokenLastUsedAt`, now),
    ]).catch(() => {});
  }
  const timeZone = record.timezone && isValidTimeZone(record.timezone) ? record.timezone : fallbackTz;
  return { uid: record.uid, timeZone };
}

/** Fixed-window limiter per token, in memory (one instance is plenty for this). */
export function createRateLimiter(limit: number, windowMs: number) {
  const hits = new Map<string, { count: number; reset: number }>();
  return (key: string): boolean => {
    const now = Date.now();
    const entry = hits.get(key);
    if (!entry || entry.reset <= now) {
      hits.set(key, { count: 1, reset: now + windowMs });
      if (hits.size > 10_000) for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
      return true;
    }
    entry.count += 1;
    return entry.count <= limit;
  };
}
