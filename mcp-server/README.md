# HabitBloom MCP server

Lets Claude read and update a user's HabitBloom data. It reads and writes the same Firebase Realtime Database paths as the web app, so anything Claude logs shows up in the app straight away.

## Tools

| Tool | What it does |
|---|---|
| `list_habits` | Habits with monthly goal, completions this month, all-time check-ins, streak, done today |
| `get_today` | Done vs pending for today (or another date) |
| `log_habit` | Mark a habit done or undo it, by id or (partial) name |
| `create_habit` | Add a habit |
| `get_progress` | Month summary: per-habit %, strongest, weakest |
| `add_journal_entry` | Save a reflection, optionally linked to a habit |
| `list_journal_entries` | Read journal entries, newest first, filtered by date range or habit |
| `update_habit` | Rename a habit or change its emoji, monthly goal, category or notes (check-ins kept) |
| `delete_habit` | Two steps: preview what would be lost (all-time check-ins, date range, linked journals), then delete with `confirm: true` |
| `delete_journal_entry` | Two steps: preview the entry, then delete with `confirm: true` |

Both delete tools only preview unless called with `confirm: true`, so Claude has to show the user the full impact (across all months, not just the current one) before anything is removed. They're also marked `destructiveHint: true`, and the server instructions tell Claude to delete only on the user's explicit request. If several habits share a name, the tools refuse and list the ids so the right one can be picked.

## How auth works

1. In HabitBloom, go to **Settings → Privacy → Connect to Claude → Create token**. The browser makes a random `hb_…` token and stores only its SHA-256 at `mcpTokens/{hash}` with your uid and time zone.
2. Claude sends `Authorization: Bearer hb_…` on each request. The server looks up the hash and only ever touches `users/{thatUid}/…`.
3. **Disconnect** or **Replace token** deletes the record, and the old token stops working immediately.

The server uses the Firebase Admin SDK, which bypasses security rules. Every path is built from the uid that the token resolves to.

## Run locally

```bash
cd mcp-server
npm install
npm test                       # end-to-end tests against an in-memory database
cp .env.example .env           # fill in the service account, then:
node --env-file=.env --import tsx src/index.ts
```

## Deploy (Render, free plan)

1. Firebase Console → Project settings → **Service accounts** → **Generate new private key**. Keep the file out of git.
2. Check your database URL under Realtime Database (for example `https://habitbloom-6dd57-default-rtdb.firebaseio.com` or a regional `…firebasedatabase.app` URL).
3. Deploy the rules: `firebase deploy --only database` (this adds the `mcpTokens` rule).
4. On render.com: **New → Blueprint**, pick this repo (it uses `render.yaml` at the repo root), then set `FIREBASE_SERVICE_ACCOUNT` (the JSON, or its base64) and `FIREBASE_DATABASE_URL`.
5. Add `NEXT_PUBLIC_HABITBLOOM_MCP_URL=https://<your-render-app>.onrender.com/mcp` to the web app's environment (`.env.local` and Vercel), then redeploy the site.

Note: the free Render plan sleeps when idle, so the first request after a while takes about 30 seconds.

## Connect Claude

In Claude, open **Customize → Connectors → Add custom connector**:
- URL: `https://<your-render-app>.onrender.com/mcp`
- Request headers: `Authorization` = `Bearer hb_…` (copied from HabitBloom settings)

Then try: *"What habits do I still need to do today?"* or *"I meditated and drank water, log it."*

## Before submitting to the Connectors Directory

A personal token is fine for you and friends, but a public listing needs OAuth 2.1 so users can sign in with their HabitBloom (Firebase) account instead of pasting tokens. You'll also need a privacy policy that covers the connector, and a test account for reviewers. Submit at claude.ai/directory/manage.
