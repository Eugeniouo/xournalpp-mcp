import assert from "node:assert/strict";
import { copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { startSession } from "../experiments/browser/session.mjs";

test("loopback MCP authenticates discovery and exposes only the locally selected grant", { skip: process.platform !== "linux" }, async t => {
  const dir = await mkdtemp(join(tmpdir(), "xopp-http-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const root = join(dir, "notes");
  const bridge = join(dir, "bridge");
  const file = join(root, "Synthetic.xopp");
  await mkdir(root);
  await mkdir(bridge);
  await copyFile(new URL("../examples/circuits.xopp", import.meta.url), file);
  await assert.rejects(startSession({ bridge, root: bridge, file }), /root/);
  const session = await startSession({ bridge, root, file });
  try {
    const headers = { authorization: "Bearer " + session.key };
    assert.equal(session.url.hostname, "127.0.0.1");
    for (const auth of ["", "Bearer " + "a".repeat(session.key.length)]) {
      const response = await fetch(session.url, { method: "POST", headers: { authorization: auth } });
      assert.equal(response.status, 401);
      assert.match(response.headers.get("www-authenticate"), /^Bearer/);
    }
    const wrongHost = await new Promise((resolve, reject) => {
      const req = request(session.url, { method: "POST", headers: { ...headers, host: "example.invalid" } }, res => {
        res.resume();
        resolve(res.statusCode);
      });
      req.on("error", reject);
      req.end();
    });
    assert.equal(wrongHost, 403);
    const post = (options) => fetch(session.url, { method: "POST", ...options });
    assert.equal((await post({ headers: { ...headers, origin: "https://example.invalid" } })).status, 403);
    assert.equal((await post({ headers, body: "x".repeat(16385) })).status, 413);
    assert.equal((await post({ headers, body: "invalid" })).status, 400);
    const client = new Client({ name: "synthetic-connector", version: "1" });
    try {
      await client.connect(new StreamableHTTPClientTransport(session.url, { requestInit: { headers } }));
      const tools = (await client.listTools()).tools;
      assert.deepEqual(tools.map(tool => tool.name).sort(), ["add_label", "read_live_page"]);
      for (const tool of tools) assert.equal(tool.inputSchema.additionalProperties, false);
      const read = await client.callTool({ name: "read_live_page", arguments: {} });
      assert.equal(read.isError, true);
      assert.ok(read.content.every(part => part.type === "text" && !part.text.includes(dir)));
      const changeTarget = await client.callTool({ name: "read_live_page", arguments: { file } });
      assert.equal(changeTarget.isError, true);
      assert.match(changeTarget.content[0].text, /invalid arguments|input validation/i);
      const tooLong = await client.callTool({ name: "add_label", arguments: {
        captureId: "c8f030ee-3887-4c1b-93d7-2e39a815bbcb", x: 4, y: 5, text: "x".repeat(161),
      } });
      assert.equal(tooLong.isError, true);
      assert.match(tooLong.content[0].text, /invalid arguments|input validation/i);
    } finally { await client.close(); }
  } finally { await session.close(); }
  await assert.rejects(fetch(session.url));
  const next = await startSession({ bridge, root, file });
  try {
    assert.notEqual(next.key, session.key);
    const previousKey = await fetch(next.url, { headers: { authorization: "Bearer " + session.key } });
    assert.equal(previousKey.status, 401);
  } finally { await next.close(); }
});
