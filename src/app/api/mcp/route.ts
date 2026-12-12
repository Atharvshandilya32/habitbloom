import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createRateLimiter, resolveToken } from "../../../../lib/mcp/auth.js";
import { createFirebaseDb, type Db } from "../../../../lib/mcp/db.js";
import { HabitStore } from "../../../../lib/mcp/habitStore.js";
import { buildServer } from "../../../../lib/mcp/tools.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DEFAULT_TIMEZONE = process.env.DEFAULT_TIMEZONE ?? "Asia/Kolkata";
const allow = createRateLimiter(120, 60_000);

let dbPromise: Promise<Db> | null = null;
function getDb(): Promise<Db> {
  if (!dbPromise) {
    dbPromise = createFirebaseDb().catch((err) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

export async function POST(request: Request): Promise<Response> {
  let db: Db;
  let owner;
  try {
    db = await getDb();
    owner = await resolveToken(
      db,
      request.headers.get("authorization") ?? undefined,
      DEFAULT_TIMEZONE,
    );
  } catch (err) {
    console.error("token lookup failed", err);
    return Response.json({ error: "Database unavailable" }, { status: 503 });
  }

  if (!owner) {
    return Response.json(
      {
        error:
          "Missing or invalid HabitBloom connector token. Create one in HabitBloom → Settings → Privacy.",
      },
      {
        status: 401,
        headers: { "WWW-Authenticate": 'Bearer realm="habitbloom"' },
      },
    );
  }

  if (!allow(owner.uid)) {
    return Response.json(
      { error: "Too many requests, slow down." },
      { status: 429 },
    );
  }

  // Stateless: a fresh server and transport per request, scoped to this user.
  const server = buildServer(new HabitStore(db, owner.uid, owner.timeZone));
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
    maxRequestBodySize: 100 * 1024,
  });

  try {
    await server.connect(transport);
    return await transport.handleRequest(request);
  } catch (err) {
    console.error("mcp request failed", err);
    return Response.json(
      {
        jsonrpc: "2.0",
        error: { code: -32603, message: "Internal server error" },
        id: null,
      },
      { status: 500 },
    );
  } finally {
    await transport.close().catch(() => {});
    await server.close().catch(() => {});
  }
}

function methodNotAllowed(): Response {
  return Response.json(
    {
      jsonrpc: "2.0",
      error: { code: -32000, message: "Method not allowed." },
      id: null,
    },
    { status: 405, headers: { Allow: "POST" } },
  );
}

export async function GET(): Promise<Response> {
  return methodNotAllowed();
}

export async function DELETE(): Promise<Response> {
  return methodNotAllowed();
}
