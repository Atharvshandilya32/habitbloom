// End-to-end: real HTTP server + MCP client, in-memory database.
// Run: npm test
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createApp } from "../src/app.js";
import { createMemoryDb } from "../../lib/mcp/db.js";
import { hashToken } from "../../lib/mcp/auth.js";
import { formatYMD, localMidnightMs, makeLogKey, todayIn, addDays } from "../../lib/mcp/dates.js";

const TZ = "Asia/Kolkata";
const TOKEN = "hb_" + "A".repeat(43);
const OTHER = "hb_" + "B".repeat(43);
const today = todayIn(TZ);
const yesterday = addDays(today, -1);

const db = createMemoryDb({
  mcpTokens: {
    [hashToken(TOKEN)]: { uid: "alice", timezone: TZ, createdAt: 1 },
    [hashToken(OTHER)]: { uid: "bob", timezone: TZ, createdAt: 1 },
  },
  users: {
    alice: {
      habits: {
        "habit-1": { id: "habit-1", name: "Drink water", emoji: "💧", goal: 30, category: "🏃 Fitness" },
        "habit-2": { id: "habit-2", name: "Morning Meditation", emoji: "🧘", goal: 20 },
      },
      logs: { [makeLogKey("habit-1", yesterday)]: true },
    },
    bob: { habits: [{ id: "habit-9", name: "Bob's secret habit", emoji: "🤫", goal: 5 }] },
  },
});

const server = createApp(db, { defaultTimeZone: TZ }).listen(0);
const url = new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`);

async function connect(token?: string) {
  const client = new Client({ name: "test", version: "1" });
  const transport = new StreamableHTTPClientTransport(url, {
    requestInit: { headers: token ? { Authorization: `Bearer ${token}` } : {} },
  });
  await client.connect(transport);
  return client;
}
const call = async (c: Client, name: string, args: Record<string, unknown> = {}) => {
  const r = (await c.callTool({ name, arguments: args })) as { isError?: boolean; content: { text: string }[] };
  const t = r.content[0].text;
  return { isError: !!r.isError, text: t, json: r.isError ? null : JSON.parse(t) };
};

let passed = 0;
const test = async (name: string, fn: () => Promise<void>) => {
  await fn();
  passed++;
  console.log("✓", name);
};

try {
  await test("rejects missing and wrong tokens", async () => {
    await assert.rejects(connect());
    await assert.rejects(connect("hb_" + "Z".repeat(43)));
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    assert.equal(res.status, 401);
  });

  const c = await connect(TOKEN);

  await test("lists tools with annotations", async () => {
    const { tools } = await c.listTools();
    assert.deepEqual(tools.map((t) => t.name).sort(), [
      "add_journal_entry", "create_habit", "delete_habit", "delete_journal_entry", "get_progress", "get_today",
      "list_habits", "list_journal_entries", "log_habit", "update_habit",
    ]);
    const destructive = tools.filter((t) => t.annotations?.destructiveHint).map((t) => t.name).sort();
    assert.deepEqual(destructive, ["delete_habit", "delete_journal_entry"]);
    assert.ok(tools.every((t) => t.annotations && typeof t.annotations.readOnlyHint === "boolean"));
  });

  await test("records when the token was last used, for the user to see", async () => {
    const d = db.dump() as any;
    const t = d.mcpTokens[hashToken(TOKEN)].lastUsedAt;
    assert.equal(typeof t, "number");
    assert.ok(Date.now() - t < 60_000);
    assert.equal(d.users.alice.mcpTokenLastUsedAt, t, "mirrored under the user");
    await call(c, "get_today");
    assert.equal((db.dump() as any).mcpTokens[hashToken(TOKEN)].lastUsedAt, t, "not rewritten on every request");
  });

  await test("list_habits shows only this user's habits", async () => {
    const r = await call(c, "list_habits");
    assert.equal(r.json.habits.length, 2);
    assert.ok(!r.text.includes("secret"));
    assert.equal(r.json.habits.find((h: any) => h.id === "habit-1").currentStreak, 1);
  });

  await test("log_habit by partial name writes the app's exact keys", async () => {
    const r = await call(c, "log_habit", { habit: "meditation" });
    assert.equal(r.json.changed, true);
    const alice = (db.dump() as any).users.alice;
    assert.equal(alice.logs[makeLogKey("habit-2", today)], true);
    assert.deepEqual(alice.habitLogsArray["habit-2"], [localMidnightMs(today, TZ)]);
    // IST midnight is 18:30 UTC the previous day
    assert.equal(new Date(localMidnightMs(today, TZ)).getUTCHours(), 18);
    const again = await call(c, "log_habit", { habit: "meditation" });
    assert.equal(again.json.changed, false);
  });

  await test("streak counts across today and yesterday", async () => {
    await call(c, "log_habit", { habit: "water" });
    const r = await call(c, "list_habits");
    assert.equal(r.json.habits.find((h: any) => h.id === "habit-1").currentStreak, 2);
  });

  await test("undo removes the log and timestamp", async () => {
    await call(c, "log_habit", { habit: "Morning Meditation", done: false });
    const alice = (db.dump() as any).users.alice;
    assert.equal(alice.logs[makeLogKey("habit-2", today)], undefined);
    assert.deepEqual(alice.habitLogsArray["habit-2"], []);
  });

  await test("get_today splits done and pending", async () => {
    const r = await call(c, "get_today");
    assert.equal(r.json.date, formatYMD(today));
    assert.equal(r.json.completed, "1/2");
    assert.equal(r.json.pending[0].id, "habit-2");
  });

  await test("errors are returned as tool errors, not crashes", async () => {
    assert.ok((await call(c, "log_habit", { habit: "guitar" })).text.includes("No habit matches"));
    assert.ok((await call(c, "log_habit", { habit: "water", date: formatYMD(addDays(today, 3)) })).isError);
    assert.ok((await call(c, "log_habit", { habit: "water", date: "2025-02-30" })).isError);
    assert.ok((await call(c, "log_habit", { habit: "habit-9" })).isError, "can't touch bob's habit by id");
  });

  await test("create_habit then log it", async () => {
    const r = await call(c, "create_habit", { name: "Practice guitar", emoji: "🎸", monthly_goal: 12, category: "📚 Learning" });
    const id = r.json.created.id;
    assert.match(id, /^habit-\d+$/);
    assert.equal((db.dump() as any).users.alice.habits[id].goal, 12);
    assert.ok((await call(c, "create_habit", { name: "practice guitar" })).isError, "duplicate rejected");
    assert.equal((await call(c, "log_habit", { habit: "guitar", date: "yesterday" })).json.changed, true);
  });

  await test("get_progress summarises the month", async () => {
    const r = await call(c, "get_progress");
    assert.equal(r.json.habits.length, 3);
    assert.ok(r.json.strongest);
  });

  await test("add_journal_entry links a habit", async () => {
    const r = await call(c, "add_journal_entry", { notes: "Felt calm", mood: "😊 Good", habit: "water", energy_level: 4 });
    const j = (db.dump() as any).users.alice.journals[r.json.saved.id];
    assert.equal(j.habitId, "habit-1");
    assert.equal(j.energyLevel, 4);
    assert.ok(!("wins" in j), "no undefined fields written");
  });

  await test("update_habit renames and changes goal, keeps check-ins", async () => {
    const r = await call(c, "update_habit", { habit: "guitar", name: "Guitar practice", monthly_goal: 8, emoji: "🎶" });
    assert.equal(r.json.updated.name, "Guitar practice");
    assert.equal(r.json.previously.name, "Practice guitar");
    const id = r.json.updated.id;
    const alice = (db.dump() as any).users.alice;
    assert.equal(alice.habits[id].goal, 8);
    assert.equal(alice.logs[makeLogKey(id, yesterday)], true, "check-ins untouched");
    assert.ok((await call(c, "update_habit", { habit: "guitar" })).isError, "no-op rejected");
    assert.ok((await call(c, "update_habit", { habit: "guitar", name: "drink water" })).isError, "name clash rejected");
    const cleared = await call(c, "update_habit", { habit: "guitar", notes: "" });
    assert.ok(!("notes" in cleared.json.updated));
  });

  await test("ambiguous names list ids, and the id resolves it", async () => {
    await db.set("users/alice/habits/habit-dup1", { id: "habit-dup1", name: "New habit", emoji: "⭐", goal: 5 });
    await db.set("users/alice/habits/habit-dup2", { id: "habit-dup2", name: "New habit", emoji: "⭐", goal: 5 });
    const r = await call(c, "delete_habit", { habit: "New habit" });
    assert.ok(r.isError && r.text.includes("habit-dup1") && r.text.includes("habit-dup2"));
    assert.equal((await call(c, "delete_habit", { habit: "habit-dup1", confirm: true })).json.id, "habit-dup1");
    assert.equal((await call(c, "delete_habit", { habit: "New habit", confirm: true })).json.id, "habit-dup2", "now unique");
  });

  await test("delete_habit without confirm only previews, counting past months", async () => {
    await call(c, "log_habit", { habit: "Drink water", date: "2025-03-04" });
    const before = JSON.stringify((db.dump() as any).users.alice);
    const p = await call(c, "delete_habit", { habit: "Drink water" });
    assert.equal(p.json.preview, true);
    assert.equal(p.json.deleted, false);
    assert.equal(p.json.wouldRemove.totalCheckIns, 3);
    assert.equal(p.json.wouldRemove.firstCheckIn, "2025-03-04");
    assert.equal(p.json.wouldRemove.monthsWithCheckIns >= 2, true);
    assert.equal(p.json.wouldRemove.linkedJournalEntries, 1);
    assert.equal(JSON.stringify((db.dump() as any).users.alice), before, "nothing changed");
    const listed = await call(c, "list_habits");
    assert.equal(listed.json.habits.find((h: any) => h.id === "habit-1").totalCheckIns, 3);
  });

  await test("delete_habit removes habit, logs and timestamps but keeps journals", async () => {
    const r = await call(c, "delete_habit", { habit: "Drink water", confirm: true });
    assert.equal(r.json.removedCheckIns, 3);
    assert.equal(r.json.keptJournalEntries, 1);
    const alice = (db.dump() as any).users.alice;
    assert.equal(alice.habits["habit-1"], undefined);
    assert.ok(!Object.keys(alice.logs).some((k) => k.startsWith("habit-1_")));
    assert.equal(alice.habitLogsArray["habit-1"], undefined);
    assert.equal(Object.keys(alice.journals).length, 1, "journal kept");
    assert.ok((await call(c, "delete_habit", { habit: "habit-9", confirm: true })).isError, "can't delete bob's habit");
  });

  await test("list_journal_entries filters, sorts and names deleted habits", async () => {
    await call(c, "add_journal_entry", { notes: "Tired day", date: "yesterday", energy_level: 2 });
    const all = await call(c, "list_journal_entries");
    assert.equal(all.json.total, 2);
    assert.equal(all.json.entries[0].date, formatYMD(today), "newest first");
    assert.equal(all.json.entries[0].habit, "(deleted habit)");
    const onlyYesterday = await call(c, "list_journal_entries", { from: "yesterday", to: "yesterday" });
    assert.equal(onlyYesterday.json.total, 1);
    assert.equal(onlyYesterday.json.entries[0].energyLevel, 2);
    assert.equal((await call(c, "list_journal_entries", { limit: 1 })).json.showing, 1);
  });

  await test("delete_journal_entry removes one entry", async () => {
    const { json } = await call(c, "list_journal_entries", { from: "yesterday", to: "yesterday" });
    const id = json.entries[0].id;
    const p = await call(c, "delete_journal_entry", { id });
    assert.equal(p.json.preview, true);
    assert.equal(p.json.entry.notes, "Tired day");
    assert.equal((await call(c, "list_journal_entries")).json.total, 2, "preview deletes nothing");
    assert.equal((await call(c, "delete_journal_entry", { id, confirm: true })).json.deleted.id, id);
    assert.equal((await call(c, "list_journal_entries")).json.total, 1);
    assert.ok((await call(c, "delete_journal_entry", { id, confirm: true })).isError, "second delete errors");
  });

  await test("bob's token only sees bob (array-shaped habits)", async () => {
    const b = await connect(OTHER);
    const r = await call(b, "list_habits");
    assert.equal(r.json.habits.length, 1);
    assert.equal(r.json.habits[0].name, "Bob's secret habit");
    const u = await call(b, "update_habit", { habit: "secret", monthly_goal: 7 });
    assert.equal(u.json.updated.goal, 7);
    const bob = (db.dump() as any).users.bob;
    assert.ok(Array.isArray(bob.habits) && bob.habits[0].goal === 7, "array shape kept");
    await call(b, "delete_habit", { habit: "habit-9", confirm: true });
    assert.equal((await call(b, "list_habits")).json.habits.length, 0);
    await b.close();
  });

  await c.close();
  console.log(`\n${passed} tests passed`);
} finally {
  server.close();
}
