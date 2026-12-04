import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { createRequire } from "node:module";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const root = resolve(process.argv[2]);
const version = JSON.parse(await readFile(join(root, "package.json"), "utf8")).version;
const plugin = await readFile(join(root, "plugin/XournalppMcp/plugin.ini"), "utf8");
assert.ok(plugin.includes("version=" + version));
assert.ok((await readFile(join(root, "plugin/XournalppMcp/main.lua"), "utf8")).includes("Insert prepared page"));
const require = createRequire(join(root, "package.json"));
const { Resvg } = require("@resvg/resvg-js");
assert.ok(new Resvg('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>').render().asPng().length);
const bridge = await mkdtemp(join(tmpdir(), "xournalpp-release-"));
const client = new Client({ name: "release-check", version: "1.0.0" });
try {
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [join(root, "dist/cli.js"), "--root", join(root, "examples"), "--bridge-dir", bridge],
  }));
  assert.equal(client.getServerVersion().version, version);
  const { tools } = await client.listTools();
  for (const name of ["search_notebooks", "read_page", "create_notebook", "prepare_drawing", "prepare_insert_page"]) {
    assert.ok(tools.some(tool => tool.name === name), name);
  }
  const result = await client.callTool({ name: "search_notebooks", arguments: { query: "energy" } });
  assert.notEqual(result.isError, true);
  assert.ok(result.structuredContent.matches.length);
} finally {
  await client.close();
  await rm(bridge, { recursive: true, force: true });
}
