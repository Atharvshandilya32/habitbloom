import { createApp } from "./app.js";
import { createFirebaseDb } from "../../lib/mcp/db.js";

const port = Number(process.env.PORT ?? 8787);
const defaultTimeZone = process.env.DEFAULT_TIMEZONE ?? "Asia/Kolkata";

const db = await createFirebaseDb();
createApp(db, { defaultTimeZone }).listen(port, () => {
  console.log(`HabitBloom MCP server listening on :${port} (POST /mcp)`);
});
