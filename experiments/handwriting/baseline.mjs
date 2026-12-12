// Invoke the actual compiled stdio MCP server against the experiment's disposable root.
import assert from "node:assert/strict";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const [root, queriesFile] = process.argv.slice(2);
const queries = JSON.parse(await readFile(queriesFile, "utf8"));
assert.ok(Array.isArray(queries) && queries.every(q => typeof q === "string"));
const bridge = await mkdtemp(join(tmpdir(), "htr-search-"));
const client = new Client({ name: "mixed-handwriting-evaluation", version: "1" });
const server = fileURLToPath(new URL("../../dist/cli.js", import.meta.url));
const start = performance.now();
try {
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [server, "--root", resolve(root), "--bridge-dir", bridge],
  }));
  const startup_ms = performance.now() - start;
  const version = client.getServerVersion();
  const results = {};
  for (const query of queries) {
    const before = performance.now();
    const response = await client.callTool({ name: "search_notebooks", arguments: { query, limit: 50 } });
    assert.notEqual(response.isError, true, JSON.stringify(response.content));
    assert.ok(Array.isArray(response.structuredContent.matches));
    results[query] = { ms: performance.now() - before, matches: response.structuredContent.matches };
  }
  console.log(JSON.stringify({ version, startup_ms, results }, null, 2));
} finally {
  await client.close();
  await rm(bridge, { recursive: true, force: true });
}
