// Single-user loopback experiment, launched only by the synthetic acceptance tests.
import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { captureId } from "../../dist/bridge.js";
import { drawItem } from "../../dist/drawing.js";
import { LiveEditing } from "../../dist/live.js";

function toolsFor(live) {
  const server = new McpServer({ name: "xournalpp-single-page-experiment", version: "0.1.0" });
  // Filesystem/editor diagnostics may contain paths. Keep them on the local side.
  const run = async (operation) => {
    try { return await live.exclusive(operation); }
    catch {
      return { isError: true, content: [{ type: "text", text: "Editor request declined or unacknowledged. Inspect the page and grant before retrying." }] };
    }
  };
  server.registerTool("read_live_page", {
    description: "Read the displayed page of the authorized notebook.",
    inputSchema: z.strictObject({}),
  }, () => run(async () => {
    const { data: { captureId, page, width, height }, image } = await live.read();
    const info = { captureId, page, width, height };
    return { structuredContent: info, content: [
      { type: "text", text: JSON.stringify(info) },
      { type: "image", mimeType: "image/png", data: image.toString("base64") },
    ] };
  }));
  server.registerTool("add_label", {
    description: "Insert one editable label at page coordinates using the latest capture.",
    inputSchema: z.strictObject({ captureId, x: z.number().finite().nonnegative(), y: z.number().finite().nonnegative(),
      text: z.string().min(1).max(160).regex(/^[^\x00-\x1f\x7f<>]+$/u) }),
  }, ({ captureId, x, y, text }) => run(async () => {
    const label = drawItem.parse({ type: "text", at: [x, y], text });
    const { status } = await live.apply(captureId, "Browser connector label", [label]);
    if (status !== "applied") throw new Error("Unconfirmed insert");
    return { content: [{ type: "text", text: "applied" }] };
  }));
  return server;
}

export async function startSession({ bridge, root, file }) {
  const live = new LiveEditing(bridge, [root]);
  const key = randomBytes(32).toString("base64url");
  const credential = Buffer.from("Bearer " + key);
  let authority;
  let revoked = false;
  const http = createServer({ requestTimeout: 10000 }, async (req, res) => {
    const reject = (code, headers = {}) => res.writeHead(code, headers).end();
    if (req.headers.host !== authority || req.headers.origin !== undefined) return reject(403);
    if (req.url !== "/mcp") return reject(404);
    const presented = Buffer.from(req.headers.authorization ?? "");
    if (revoked || presented.length !== credential.length || !timingSafeEqual(presented, credential)) {
      return reject(401, { "WWW-Authenticate": 'Bearer realm="xournalpp-loopback"' });
    }
    if (req.method !== "POST") return reject(405, { Allow: "POST" });
    let server;
    try {
      const parts = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 16384) return reject(413);
        parts.push(chunk);
      }
      let body;
      try { body = JSON.parse(Buffer.concat(parts).toString("utf8")); }
      catch { return reject(400); }
      if (!body || typeof body !== "object" || Array.isArray(body)) return reject(400);
      server = toolsFor(live);
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch {
      if (!res.headersSent) reject(500);
    } finally {
      await server?.close();
    }
  });
  let expiry;
  async function close() {
    revoked = true;
    clearTimeout(expiry);
    http.close();
    http.closeAllConnections();
    await live.stop();
  }
  try {
    await new Promise((resolve, reject) => {
      http.once("error", reject);
      http.listen(0, "127.0.0.1", resolve);
    });
    authority = "127.0.0.1:" + http.address().port;
    const { expires } = await live.request(file);
    expiry = setTimeout(close, Math.max(0, expires * 1000 - Date.now()));
    return { url: new URL("http://" + authority + "/mcp"), key, close };
  } catch (error) {
    await close();
    throw error;
  }
}
