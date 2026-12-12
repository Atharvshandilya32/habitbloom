import express, { type Request, type Response } from "express";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { Db } from "../../lib/mcp/db.js";
import { createRateLimiter, resolveToken } from "../../lib/mcp/auth.js";
import { HabitStore } from "../../lib/mcp/habitStore.js";
import { buildServer } from "../../lib/mcp/tools.js";

export function createApp(db: Db, opts: { defaultTimeZone: string }) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "100kb" }));

  const allow = createRateLimiter(120, 60_000);

  app.get("/", (_req, res) => {
    res.type("text").send("HabitBloom MCP server. Connect Claude to /mcp with your HabitBloom connector token.");
  });
  app.get("/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.post("/mcp", async (req: Request, res: Response) => {
    let owner;
    try {
      owner = await resolveToken(db, req.header("authorization"), opts.defaultTimeZone);
    } catch (err) {
      console.error("token lookup failed", err);
      res.status(503).json({ error: "Database unavailable" });
      return;
    }
    if (!owner) {
      res
        .status(401)
        .set("WWW-Authenticate", 'Bearer realm="habitbloom"')
        .json({ error: "Missing or invalid HabitBloom connector token. Create one in HabitBloom → Settings → Privacy." });
      return;
    }
    if (!allow(owner.uid)) {
      res.status(429).json({ error: "Too many requests, slow down." });
      return;
    }

    // Stateless: a fresh server and transport per request, scoped to this user.
    const server = buildServer(new HabitStore(db, owner.uid, owner.timeZone));
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => {
      transport.close();
      server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      console.error("mcp request failed", err);
      if (!res.headersSent) {
        res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Internal server error" }, id: null });
      }
    }
  });

  const notAllowed = (_req: Request, res: Response) => {
    res.status(405).set("Allow", "POST").json({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed." }, id: null });
  };
  app.get("/mcp", notAllowed);
  app.delete("/mcp", notAllowed);

  return app;
}
