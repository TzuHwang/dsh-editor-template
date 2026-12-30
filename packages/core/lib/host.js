// src/host.ts
import z from "@deepseek-ai/schemastery";

// src/write-route.ts
var WRITE_ROUTE = "/dsh-editor/write";
var MAX_WRITE_BYTES = 32 * 1024 * 1024;

// src/host.ts
var name = "dsh-editor-core";
var inject = ["webServer", "fs", "sessions", "sandboxPolicy"];
var Config = z.object({
  enabled: z.boolean().default(false).description("Editor mode: the document in the center, the AI chat on the right. Off: DSH is unchanged. Takes effect after a reload.").volatile(),
  scope: z.string().default("workspace").description("Which sessions share open files and cursor positions: workspace (all sessions in a workspace; the open files stay when the conversation changes) or session (each separately). Takes effect after a reload.").volatile(),
  keepTabs: z.boolean().default(false).description("Keep open tabs' editors running in the background: switching tabs is instant and keeps undo history, at the cost of memory. Takes effect after a reload.").volatile()
});
var HttpError = class extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
  status;
};
function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json");
  res.setHeader("cache-control", "no-store");
  res.end(JSON.stringify(body));
}
async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_WRITE_BYTES) throw new HttpError(413, "too-large");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "bad-json");
  }
}
function parseRequest(value) {
  const v = value;
  if (typeof v !== "object" || v === null || typeof v.sessionId !== "string" || typeof v.path !== "string" || typeof v.content !== "string" || v.version !== void 0 && v.version !== null && typeof v.version !== "string") {
    throw new HttpError(400, "bad-request");
  }
  return { sessionId: v.sessionId, path: v.path, content: v.content, ...typeof v.version === "string" ? { version: v.version } : {} };
}
async function workspaceRootOf(ctx, sessionId) {
  const live = ctx.sessions.get(sessionId)?.header;
  const stored = live === void 0 ? await ctx.get("sessionPersistence")?.stat(sessionId) : void 0;
  const header = live ?? stored?.header;
  if (header === void 0) throw new HttpError(404, "session-not-found");
  return header.cwd ?? ctx.sandboxPolicy.workspaceRoot;
}
function apply(ctx) {
  ctx.effect(() => ctx.webServer.register({
    kind: "exact",
    auth: "required",
    path: WRITE_ROUTE,
    handler: async (req, res, peer) => {
      if (peer?.principal.kind !== "owner") {
        res.statusCode = 403;
        res.end();
        return;
      }
      if (req.method !== "POST") {
        res.setHeader("allow", "POST");
        send(res, 405, { error: "method-not-allowed" });
        return;
      }
      try {
        const request = parseRequest(await readJson(req));
        const workspaceRoot = await workspaceRootOf(ctx, request.sessionId);
        const root = await ctx.fs.resolve(workspaceRoot);
        const target = await ctx.fs.resolve(request.path, { cwd: workspaceRoot });
        if (!ctx.fs.contains(root, target)) throw new HttpError(403, "outside-workspace");
        const outcome = await ctx.fs.writeText(
          target,
          request.content,
          request.version === void 0 ? void 0 : { kind: "replaceIfVersion", version: request.version },
          void 0,
          { mode: "workspace-write", workspaceRoot, sessionId: request.sessionId }
        );
        send(res, 200, { version: outcome.version });
      } catch (error) {
        if (error instanceof HttpError) {
          send(res, error.status, { error: error.message });
          return;
        }
        const code = error?.code;
        if (code === "FS_STALE_VERSION") send(res, 409, { error: "stale" });
        else send(res, 500, { error: typeof code === "string" ? code : "write-failed" });
      }
    }
  }), `dsh-editor: POST ${WRITE_ROUTE}`);
}
export {
  Config,
  apply,
  inject,
  name
};
//# sourceMappingURL=host.js.map
