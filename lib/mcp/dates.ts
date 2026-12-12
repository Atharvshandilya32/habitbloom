// Date helpers. HabitBloom stores log keys as `${habitId}_${year}_${month}_${day}`
// (month and day not zero-padded) and habitLogsArray timestamps as local midnight
// in the browser's time zone, so the server works in the user's time zone too.

export interface YMD {
  y: number;
  m: number; // 1-12
  d: number;
}

export function makeLogKey(habitId: string, { y, m, d }: YMD): string {
  return `${habitId}_${y}_${m}_${d}`;
}

/** Today's date in the given IANA time zone. */
export function todayIn(tz: string, now = new Date()): YMD {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return { y: get("year"), m: get("month"), d: get("day") };
}

/** Parses YYYY-MM-DD, "today" or "yesterday". */
export function parseDate(input: string | undefined, tz: string, now = new Date()): YMD {
  const today = todayIn(tz, now);
  if (!input || input.toLowerCase() === "today") return today;
  if (input.toLowerCase() === "yesterday") return addDays(today, -1);
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(input.trim());
  if (!m) throw new Error(`Invalid date "${input}". Use YYYY-MM-DD, "today" or "yesterday".`);
  const ymd = { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
  const check = new Date(Date.UTC(ymd.y, ymd.m - 1, ymd.d));
  if (check.getUTCMonth() !== ymd.m - 1 || check.getUTCDate() !== ymd.d) {
    throw new Error(`"${input}" is not a real date.`);
  }
  return ymd;
}

export function addDays({ y, m, d }: YMD, n: number): YMD {
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

export function formatYMD({ y, m, d }: YMD): string {
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function compareYMD(a: YMD, b: YMD): number {
  return Date.UTC(a.y, a.m - 1, a.d) - Date.UTC(b.y, b.m - 1, b.d);
}

/** Offset of `tz` from UTC at instant `utcMs`, in ms. */
function tzOffsetMs(tz: string, utcMs: number): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  }).formatToParts(new Date(utcMs));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - utcMs;
}

/** Epoch ms of local midnight on `ymd` in `tz` — matches `new Date(y, m-1, d).getTime()` in a browser set to `tz`. */
export function localMidnightMs({ y, m, d }: YMD, tz: string): number {
  const guess = Date.UTC(y, m - 1, d);
  const first = guess - tzOffsetMs(tz, guess);
  return guess - tzOffsetMs(tz, first);
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}
