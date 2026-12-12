import { createHash } from "node:crypto";
import type { Db } from "./db.js";
import { isValidTimeZone } from "./dates.js";

// Personal connector tokens. The web app generates `hb_<random>` in the browser,
// stores only its SHA-256 at mcpTokens/{hash} = { uid, timezone, createdAt },
// and shows the raw token once. Claude sends it as `Authorization: Bearer hb_...`.

export const TOKEN_PATTERN = /^hb_[A-Za-z0-9_-]{32,128}$/;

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
  const record = (await db.get(`mcpTokens/${hashToken(token)}`)) as
    | { uid?: string; timezone?: string; revoked?: boolean }
    | null;
  if (!record?.uid || record.revoked) return null;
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
