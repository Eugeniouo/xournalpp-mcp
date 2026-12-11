import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { createRequire } from "node:module";

const root = resolve(process.argv[2]);
const version = JSON.parse(await readFile(join(root, "package.json"), "utf8")).version;
const plugin = await readFile(join(root, "plugin/XournalppMcp/plugin.ini"), "utf8");
assert.ok(plugin.includes("version=" + version));
assert.ok((await readFile(join(root, "plugin/XournalppMcp/main.lua"), "utf8")).includes("Insert prepared page"));
const require = createRequire(join(root, "package.json"));
const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
const { StdioClientTransport } = require("@modelcontextprotocol/sdk/client/stdio.js");
const { Resvg } = require("@resvg/resvg-js");
assert.ok(new Resvg('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>').render().asPng().length);
const bridge = await mkdtemp(join(tmpdir(), "xournalpp-release-"));
const client = new Client({ name: "release-check", version: "1.0.0" });
try {
  execFileSync(process.execPath, [join(root, "dist/handoff.js"), "init"], { env: { ...process.env, XOURNALPP_MCP_BRIDGE: bridge } });
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [join(root, "dist/cli.js"), "--root", join(root, "examples"), "--bridge-dir", bridge, ...(process.argv[3] ? ["--xournal", process.argv[3]] : [])],
  }));
  assert.equal(client.getServerVersion().version, version);
  const { tools } = await client.listTools();
  for (const name of ["search_notebooks", "read_page", "create_notebook", "prepare_drawing", "prepare_insert_page", "request_live_editing", "read_live_page", "apply_live_drawing", "stop_live_editing"]) {
    assert.ok(tools.some(tool => tool.name === name), name);
  }
  const energy = await client.callTool({ name: "search_notebooks", arguments: { query: "energy" } });
  assert.ok(energy.structuredContent.matches.some(hit => hit.notebook === "1:energy.xopp" && hit.match === "filename"));
  const result = await client.callTool({ name: "search_notebooks", arguments: { query: "Kirchhoff" } });
  assert.notEqual(result.isError, true);
  assert.deepEqual(result.structuredContent.matches, [{
    notebook: "1:circuits.xopp", page: 1, match: "typed_text",
    excerpt: "Kirchhoff current law: the current entering a junction equals the current leaving it.",
  }]);
  if (process.argv[3]) {
    const page = await client.callTool({ name: "read_page", arguments: { notebook: "1:circuits.xopp", page: 1 } });
    assert.match(page.structuredContent.text, /Kirchhoff/);
    assert.equal(page.structuredContent.imageAvailable, true, page.structuredContent.imageError);
    assert.ok(page.content.some(item => item.type === "image" && item.mimeType === "image/png"));
  }
} finally {
  await client.close();
  await rm(bridge, { recursive: true, force: true });
}
