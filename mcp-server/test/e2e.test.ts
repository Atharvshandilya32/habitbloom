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
      "add_journal_entry", "create_habit", "get_progress", "get_today", "list_habits", "log_habit",
    ]);
    assert.ok(tools.every((t) => t.annotations && typeof t.annotations.readOnlyHint === "boolean"));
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

  await test("bob's token only sees bob (array-shaped habits)", async () => {
    const b = await connect(OTHER);
    const r = await call(b, "list_habits");
    assert.equal(r.json.habits.length, 1);
    assert.equal(r.json.habits[0].name, "Bob's secret habit");
    await b.close();
  });

  await c.close();
  console.log(`\n${passed} tests passed`);
} finally {
  server.close();
}
