// HabitBloom data access for one user. Mirrors the shapes the web app writes in
// src/app/page.tsx: users/{uid}/habits/{id}, logs/{habitId_Y_M_D}: true,
// habitLogsArray/{habitId}: number[], journals/{id}.

import type { Db } from "./db.js";
import {
  YMD,
  addDays,
  compareYMD,
  daysInMonth,
  formatYMD,
  localMidnightMs,
  makeLogKey,
  todayIn,
} from "./dates.js";

export interface Habit {
  id: string;
  name: string;
  emoji: string;
  goal: number; // target completions per month
  category?: string;
  color?: string;
  notes?: string;
  createdAt?: string;
}

export interface JournalEntry {
  id: string;
  habitId?: string;
  date: string;
  notes: string;
  mood?: string;
  energyLevel?: number;
  wins?: string;
  challenges?: string;
}

export const CATEGORIES = [
  "🏃 Fitness",
  "📚 Learning",
  "💰 Finance",
  "🧠 Mental Health",
  "💼 Career",
  "❤️ Relationships",
  "🎯 Personal Growth",
] as const;

export const MOODS = ["😁 Excellent", "😊 Good", "😐 Okay", "😔 Bad", "😴 Tired"] as const;

/** RTDB returns arrays for sequential integer keys and objects otherwise; the app handles both. */
function asList<T extends { id?: string }>(value: unknown): T[] {
  if (!value || typeof value !== "object") return [];
  const items = (Array.isArray(value) ? value : Object.values(value)).filter(
    (v): v is T => !!v && typeof v === "object",
  );
  const seen = new Set<string>();
  return items.filter((i) => {
    if (!i.id || seen.has(i.id)) return false;
    seen.add(i.id);
    return true;
  });
}

export class HabitStore {
  constructor(
    private db: Db,
    private uid: string,
    readonly timeZone: string,
  ) {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(uid)) throw new Error("Invalid user id");
  }

  private path(sub: string) {
    return `users/${this.uid}/${sub}`;
  }

  today(): YMD {
    return todayIn(this.timeZone);
  }

  async habits(): Promise<Habit[]> {
    return asList<Habit>(await this.db.get(this.path("habits")));
  }

  async logs(): Promise<Record<string, boolean>> {
    const v = await this.db.get(this.path("logs"));
    return v && typeof v === "object" ? (v as Record<string, boolean>) : {};
  }

  /** Finds a habit by id, exact name, or a unique partial name match (case-insensitive). */
  async findHabit(query: string): Promise<Habit> {
    const habits = await this.habits();
    const q = query.trim().toLowerCase();
    const byId = habits.find((h) => h.id === query.trim());
    if (byId) return byId;
    const exact = habits.filter((h) => h.name.toLowerCase() === q);
    if (exact.length === 1) return exact[0];
    const partial = habits.filter((h) => h.name.toLowerCase().includes(q));
    if (partial.length === 1) return partial[0];
    const names = habits.map((h) => `${h.emoji} ${h.name}`).join(", ") || "(none yet)";
    if (partial.length > 1) {
      throw new Error(`"${query}" matches several habits: ${partial.map((h) => h.name).join(", ")}. Be more specific.`);
    }
    throw new Error(`No habit matches "${query}". The user's habits are: ${names}`);
  }

  async setDone(habit: Habit, date: YMD, done: boolean): Promise<{ changed: boolean }> {
    if (compareYMD(date, this.today()) > 0) throw new Error("Can't log a habit for a future date.");
    const key = makeLogKey(habit.id, date);
    const logs = await this.logs();
    const wasDone = !!logs[key];
    if (wasDone === done) return { changed: false };

    if (done) await this.db.set(this.path(`logs/${key}`), true);
    else await this.db.remove(this.path(`logs/${key}`));

    // Keep the timestamp index the analytics views read in step.
    const ts = localMidnightMs(date, this.timeZone);
    const raw = await this.db.get(this.path(`habitLogsArray/${habit.id}`));
    const current = (Array.isArray(raw) ? raw : raw && typeof raw === "object" ? Object.values(raw) : []).filter(
      (n): n is number => typeof n === "number",
    );
    const next = done
      ? Array.from(new Set([...current, ts])).sort((a, b) => a - b)
      : current.filter((t) => t !== ts);
    await this.db.set(this.path(`habitLogsArray/${habit.id}`), next);
    return { changed: true };
  }

  async createHabit(input: { name: string; emoji?: string; goal?: number; category?: string; notes?: string }): Promise<Habit> {
    const habits = await this.habits();
    if (habits.some((h) => h.name.trim().toLowerCase() === input.name.trim().toLowerCase())) {
      throw new Error(`A habit called "${input.name}" already exists.`);
    }
    const habit: Habit = {
      id: `habit-${Date.now()}`,
      name: input.name.trim(),
      emoji: input.emoji?.trim() || "⭐",
      goal: input.goal ?? 20,
      category: input.category ?? "🎯 Personal Growth",
      createdAt: new Date().toISOString(),
      ...(input.notes ? { notes: input.notes } : {}),
    };
    await this.db.set(this.path(`habits/${habit.id}`), habit);
    return habit;
  }

  async addJournal(input: Omit<JournalEntry, "id">): Promise<JournalEntry> {
    const entry: JournalEntry = { id: `journal-${Date.now()}`, ...input };
    // RTDB rejects undefined values.
    const clean = Object.fromEntries(Object.entries(entry).filter(([, v]) => v !== undefined)) as unknown as JournalEntry;
    await this.db.set(this.path(`journals/${clean.id}`), clean);
    return clean;
  }

  /** Same rule as getCurrentStreak in lib/habitUtils.ts, counted back from today. */
  streak(habit: Habit, logs: Record<string, boolean>): number {
    const today = this.today();
    let allowedGap = Math.max(1, Math.floor(daysInMonth(today.y, today.m) / Math.max(1, habit.goal)));
    if (allowedGap === 1) allowedGap = 2; // the app's 1-day "Streak Shield"
    let streak = 0;
    let gap = 0;
    for (let i = 0; i < 365; i++) {
      const day = addDays(today, -i);
      if (logs[makeLogKey(habit.id, day)]) {
        streak += 1;
        gap = 0;
      } else {
        if (gap >= allowedGap && i > 0) break;
        gap += 1;
      }
    }
    return streak;
  }

  monthStats(habit: Habit, logs: Record<string, boolean>, y: number, m: number) {
    const total = daysInMonth(y, m);
    let done = 0;
    const doneDates: string[] = [];
    for (let d = 1; d <= total; d++) {
      if (logs[makeLogKey(habit.id, { y, m, d })]) {
        done++;
        doneDates.push(formatYMD({ y, m, d }));
      }
    }
    const goal = Math.max(1, habit.goal);
    return { done, goal, pct: Math.min(100, Math.round((done / goal) * 100)), doneDates };
  }
}
