import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { CATEGORIES, HabitStore, MOODS } from "./habitStore.js";
import { compareYMD, formatYMD, parseDate } from "./dates.js";

const text = (value: unknown) => ({
  content: [{ type: "text" as const, text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }],
});

const fail = (err: unknown) => ({
  isError: true,
  content: [{ type: "text" as const, text: err instanceof Error ? err.message : String(err) }],
});

async function safely<T>(fn: () => Promise<T>) {
  try {
    return text(await fn());
  } catch (err) {
    return fail(err);
  }
}

export function buildServer(store: HabitStore): McpServer {
  const server = new McpServer(
    { name: "habitbloom", title: "HabitBloom", version: "1.2.0" },
    {
      instructions:
        "HabitBloom is the user's habit tracker. Each habit has a monthly goal (target number of completed days per month). " +
        "Use get_today before logging so you know what's pending. Dates are in the user's time zone. " +
        "Never log a habit as done unless the user said they did it. " +
        "Only rename, change, or delete habits and journal entries when the user asks for that specific change; " +
        "delete_habit and delete_journal_entry preview first; show the user what would be lost (all-time, not just this month) " +
        "and only call again with confirm: true after they agree. Deletes can't be undone.",
    },
  );

  server.registerTool(
    "list_habits",
    {
      title: "List habits",
      description:
        "List the user's habits with id, emoji, category, monthly goal, completions this month, current streak, and whether it's done today.",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () =>
      safely(async () => {
        const [habits, logs] = await Promise.all([store.habits(), store.logs()]);
        const t = store.today();
        return {
          today: formatYMD(t),
          habits: habits.map((h) => {
            const s = store.monthStats(h, logs, t.y, t.m);
            return {
              id: h.id,
              name: h.name,
              emoji: h.emoji,
              category: h.category,
              monthlyGoal: h.goal,
              doneThisMonth: s.done,
              currentStreak: store.streak(h, logs),
              totalCheckIns: store.totalCheckIns(h, logs),
              doneToday: s.doneDates.includes(formatYMD(t)),
            };
          }),
        };
      }),
  );

  server.registerTool(
    "get_today",
    {
      title: "Today's habits",
      description: "Show which habits are done and which are still pending today (or another date).",
      inputSchema: {
        date: z.string().optional().describe('YYYY-MM-DD, "today" or "yesterday". Defaults to today.'),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ date }) =>
      safely(async () => {
        const day = parseDate(date, store.timeZone);
        const [habits, logs] = await Promise.all([store.habits(), store.logs()]);
        const key = formatYMD(day);
        type Item = { id: string; name: string; streak: number };
        const done: Item[] = [];
        const pending: Item[] = [];
        for (const h of habits) {
          const s = store.monthStats(h, logs, day.y, day.m);
          const item = { id: h.id, name: `${h.emoji} ${h.name}`, streak: store.streak(h, logs) };
          (s.doneDates.includes(key) ? done : pending).push(item);
        }
        return { date: key, completed: `${done.length}/${habits.length}`, done, pending };
      }),
  );

  server.registerTool(
    "log_habit",
    {
      title: "Log a habit",
      description:
        "Mark a habit as done (or undo it) for a day. Identify the habit by id or name; partial names work if unambiguous. Only use when the user says they did (or didn't do) it.",
      inputSchema: {
        habit: z.string().min(1).describe("Habit id or name, e.g. 'meditation'"),
        date: z.string().optional().describe('YYYY-MM-DD, "today" or "yesterday". Defaults to today. Future dates are rejected.'),
        done: z.boolean().default(true).describe("true to mark done, false to undo"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    ({ habit, date, done }) =>
      safely(async () => {
        const day = parseDate(date, store.timeZone);
        const h = await store.findHabit(habit);
        const { changed } = await store.setDone(h, day, done);
        const logs = await store.logs();
        const s = store.monthStats(h, logs, day.y, day.m);
        return {
          habit: `${h.emoji} ${h.name}`,
          date: formatYMD(day),
          status: done ? "done" : "not done",
          changed,
          note: changed ? undefined : "It was already in that state.",
          monthProgress: `${s.done}/${s.goal} (${s.pct}%)`,
          currentStreak: store.streak(h, logs),
        };
      }),
  );

  server.registerTool(
    "create_habit",
    {
      title: "Create a habit",
      description: "Add a new habit to the user's HabitBloom.",
      inputSchema: {
        name: z.string().min(1).max(80),
        emoji: z.string().max(8).optional().describe("Single emoji, e.g. 🏃"),
        monthly_goal: z.number().int().min(1).max(31).optional().describe("Target completed days per month (default 20)"),
        category: z.enum(CATEGORIES).optional(),
        notes: z.string().max(500).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    ({ name, emoji, monthly_goal, category, notes }) =>
      safely(async () => {
        const h = await store.createHabit({ name, emoji, goal: monthly_goal, category, notes });
        return { created: h };
      }),
  );

  server.registerTool(
    "update_habit",
    {
      title: "Edit a habit",
      description:
        "Change a habit's name, emoji, monthly goal, category, or notes. Only the fields you pass change; past check-ins are kept. " +
        "Identify the habit by id or name; if several habits share a name, use the id from list_habits.",
      inputSchema: {
        habit: z.string().min(1).describe("Habit id or name"),
        name: z.string().min(1).max(80).optional().describe("New name"),
        emoji: z.string().max(8).optional().describe("New single emoji"),
        monthly_goal: z.number().int().min(1).max(31).optional().describe("New target completed days per month"),
        category: z.enum(CATEGORIES).optional(),
        notes: z.string().max(500).optional().describe("New notes; an empty string clears them"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    ({ habit, name, emoji, monthly_goal, category, notes }) =>
      safely(async () => {
        if ([name, emoji, monthly_goal, category, notes].every((v) => v === undefined)) {
          throw new Error("Nothing to change. Pass at least one of name, emoji, monthly_goal, category, notes.");
        }
        const h = await store.findHabit(habit);
        const { before, after } = await store.updateHabit(h, { name, emoji, goal: monthly_goal, category, notes });
        return { updated: after, previously: before };
      }),
  );

  server.registerTool(
    "delete_habit",
    {
      title: "Delete a habit",
      description:
        "Two steps. First call WITHOUT confirm: nothing is deleted; it returns what would be lost (all-time check-ins, " +
        "date range, linked journal entries). Show that to the user and get their yes. Then call again with confirm: true " +
        "to permanently delete the habit and all its check-ins (journal entries are kept). This can't be undone. " +
        "Only use when the user explicitly asks to delete that habit. If several habits share a name, pass the id from list_habits.",
      inputSchema: {
        habit: z.string().min(1).describe("Habit id or exact name"),
        confirm: z
          .boolean()
          .default(false)
          .describe("false (default) = preview only. true = delete, only after the user has seen the preview and agreed."),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    },
    ({ habit, confirm }) =>
      safely(async () => {
        const h = await store.findHabit(habit);
        const impact = await store.deletionImpact(h);
        if (!confirm) {
          return {
            preview: true,
            deleted: false,
            habit: `${h.emoji} ${h.name}`,
            id: h.id,
            wouldRemove: impact,
            next:
              "Nothing was deleted. Tell the user exactly what would be lost (all-time check-ins, not just this month), " +
              "and only if they agree, call delete_habit again with this id and confirm: true.",
          };
        }
        const { removedCheckIns } = await store.deleteHabit(h);
        return {
          deleted: `${h.emoji} ${h.name}`,
          id: h.id,
          removedCheckIns,
          keptJournalEntries: impact.linkedJournalEntries,
        };
      }),
  );

  server.registerTool(
    "get_progress",
    {
      title: "Monthly progress",
      description:
        "Per-habit progress for a month: completed days vs monthly goal, completion %, streaks, plus the strongest and weakest habit.",
      inputSchema: {
        month: z
          .string()
          .regex(/^\d{4}-\d{1,2}$/)
          .optional()
          .describe("YYYY-MM. Defaults to the current month."),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ month }) =>
      safely(async () => {
        const t = store.today();
        const [y, m] = month ? month.split("-").map(Number) : [t.y, t.m];
        if (m < 1 || m > 12) throw new Error("Month must be 01-12.");
        const [habits, logs] = await Promise.all([store.habits(), store.logs()]);
        const rows = habits.map((h) => {
          const s = store.monthStats(h, logs, y, m);
          return {
            name: `${h.emoji} ${h.name}`,
            done: s.done,
            goal: s.goal,
            pct: s.pct,
            currentStreak: store.streak(h, logs),
            daysDone: s.doneDates,
          };
        });
        const sorted = [...rows].sort((a, b) => b.pct - a.pct);
        const totalDone = rows.reduce((n, r) => n + r.done, 0);
        const totalGoal = rows.reduce((n, r) => n + r.goal, 0);
        return {
          month: `${y}-${String(m).padStart(2, "0")}`,
          overall: totalGoal ? `${Math.round((totalDone / totalGoal) * 100)}% of monthly goals` : "no habits",
          strongest: sorted[0]?.name,
          weakest: sorted.length > 1 ? sorted[sorted.length - 1].name : undefined,
          habits: rows,
        };
      }),
  );

  server.registerTool(
    "add_journal_entry",
    {
      title: "Add journal entry",
      description: "Save a reflection to the user's HabitBloom journal, optionally linked to a habit.",
      inputSchema: {
        notes: z.string().min(1).max(4000),
        mood: z.enum(MOODS).optional(),
        energy_level: z.number().int().min(1).max(5).optional(),
        wins: z.string().max(1000).optional(),
        challenges: z.string().max(1000).optional(),
        habit: z.string().optional().describe("Habit id or name to link the entry to"),
        date: z.string().optional().describe('YYYY-MM-DD, "today" or "yesterday". Defaults to today.'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    ({ notes, mood, energy_level, wins, challenges, habit, date }) =>
      safely(async () => {
        const day = parseDate(date, store.timeZone);
        if (compareYMD(day, store.today()) > 0) throw new Error("Can't journal for a future date.");
        const h = habit ? await store.findHabit(habit) : undefined;
        const entry = await store.addJournal({
          date: formatYMD(day),
          notes,
          mood,
          energyLevel: energy_level,
          wins,
          challenges,
          habitId: h?.id,
        });
        return { saved: entry };
      }),
  );

  server.registerTool(
    "list_journal_entries",
    {
      title: "Read journal entries",
      description:
        "Read the user's journal entries, newest first, with mood, energy, wins, challenges and linked habit. " +
        "Filter by date range or habit. Use this to spot patterns (e.g. low energy on gym days) when the user asks.",
      inputSchema: {
        from: z.string().optional().describe('Earliest date, YYYY-MM-DD, "today" or "yesterday"'),
        to: z.string().optional().describe('Latest date, YYYY-MM-DD, "today" or "yesterday"'),
        habit: z.string().optional().describe("Only entries linked to this habit (id or name)"),
        limit: z.number().int().min(1).max(100).default(20).describe("Max entries to return (default 20)"),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ from, to, habit, limit }) =>
      safely(async () => {
        const start = from ? formatYMD(parseDate(from, store.timeZone)) : undefined;
        const end = to ? formatYMD(parseDate(to, store.timeZone)) : undefined;
        const h = habit ? await store.findHabit(habit) : undefined;
        const habits = await store.habits();
        const names = new Map(habits.map((x) => [x.id, `${x.emoji} ${x.name}`]));
        const matching = (await store.journals())
          .filter((j) => (!start || j.date >= start) && (!end || j.date <= end) && (!h || j.habitId === h.id))
          .sort((a, b) => (b.date === a.date ? b.id.localeCompare(a.id) : b.date.localeCompare(a.date)));
        return {
          total: matching.length,
          showing: Math.min(limit, matching.length),
          entries: matching.slice(0, limit).map((j) => ({
            ...j,
            habit: j.habitId ? (names.get(j.habitId) ?? "(deleted habit)") : undefined,
          })),
        };
      }),
  );

  server.registerTool(
    "delete_journal_entry",
    {
      title: "Delete a journal entry",
      description:
        "Two steps. First call WITHOUT confirm: nothing is deleted; it returns the entry so the user can check it's the right one. " +
        "Then call again with confirm: true to permanently delete it. This can't be undone. " +
        "Only use when the user explicitly asks to delete that entry.",
      inputSchema: {
        id: z.string().min(1).describe("Journal entry id, e.g. journal-1784...."),
        confirm: z
          .boolean()
          .default(false)
          .describe("false (default) = preview only. true = delete, only after the user has agreed."),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    },
    ({ id, confirm }) =>
      safely(async () => {
        const entryId = id.trim();
        if (!confirm) {
          const entry = (await store.journals()).find((j) => j.id === entryId);
          if (!entry) throw new Error(`No journal entry with id "${entryId}". Use list_journal_entries to find it.`);
          return {
            preview: true,
            deleted: false,
            entry,
            next: "Nothing was deleted. Show the user this entry and, only if they agree, call again with confirm: true.",
          };
        }
        const entry = await store.deleteJournal(entryId);
        return { deleted: { id: entry.id, date: entry.date, notes: entry.notes.slice(0, 80) } };
      }),
  );

  return server;
}
