import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("Linux plugin install supports XDG paths, repeat installs and conflicts", {
  skip: process.platform !== "linux",
}, (t) => {
  const home = mkdtempSync(join(tmpdir(), "Linux установка "));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const config = join(home, "конфиг XDG");
  const state = join(home, "state dir");
  const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: config, XDG_STATE_HOME: state };
  const run = (...args) => spawnSync("scripts/install-plugin.sh", args, { env, encoding: "utf8" });
  assert.equal(run("--dry-run").status, 0);
  assert.equal(existsSync(config), false);
  const editor = join(config, "xournalpp");
  mkdirSync(editor, { recursive: true });
  const settings = join(editor, "settings.xml");
  writeFileSync(settings, "existing settings");
  assert.equal(run().status, 0);
  const plugin = join(editor, "plugins", "XournalppMcp");
  for (const file of ["main.lua", "plugin.ini"]) {
    assert.deepEqual(readFileSync(join(plugin, file)), readFileSync(join("plugin/XournalppMcp", file)));
  }
  assert.match(run().stdout, /Already installed/);
  const lua = join(plugin, "main.lua");
  writeFileSync(lua, "local changes");
  assert.equal(run().status, 1);
  assert.equal(readFileSync(lua, "utf8"), "local changes");
  rmSync(lua);
  symlinkSync(settings, lua);
  assert.equal(run().status, 1);
  assert.equal(readFileSync(settings, "utf8"), "existing settings");
  assert.equal(existsSync(state), false);
  env.XDG_CONFIG_HOME = "relative";
  assert.equal(run().status, 2);
  delete env.XDG_CONFIG_HOME;
  assert.equal(run().status, 0);
  assert.ok(existsSync(join(home, ".config/xournalpp/plugins/XournalppMcp/plugin.ini")));
});

test("Linux STDIO server initializes the XDG bridge and uses configured notebook roots", {
  skip: process.platform !== "linux",
}, async (t) => {
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { StdioClientTransport } = await import("@modelcontextprotocol/sdk/client/stdio.js");
  const home = mkdtempSync(join(tmpdir(), "État MCP "));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const state = join(home, "état privé");
  const client = new Client({ name: "linux-install-test", version: "1" });
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: ["dist/cli.js"],
    env: { HOME: home, XDG_STATE_HOME: state, XOURNALPP_MCP_ROOTS: join(process.cwd(), "examples") },
  }));
  try {
    const result = await client.callTool({ name: "read_page", arguments: {
      notebook: "1:circuits.xopp", page: 1, image: false,
    } });
    assert.match(result.content[0].text, /Kirchhoff/);
    assert.ok(existsSync(join(state, "xournalpp-mcp/protocol-v2")));
  } finally {
    await client.close();
  }
});

test("Windows plugin installer preserves a modified plugin and unrelated files", {
  skip: process.platform !== "win32",
}, t => {
  const config = mkdtempSync(join(tmpdir(), "Cours été "));
  t.after(() => rmSync(config, { recursive: true, force: true }));
  const install = () => spawnSync("pwsh", ["-NoProfile", "-File", "scripts/install-plugin.ps1", "-XournalConfig", config], { encoding: "utf8" });
  const first = install();
  assert.equal(first.status, 0, first.stderr);
  assert.match(install().stdout, /Already installed/);
  const dir = join(config, "plugins", "XournalppMcp");
  writeFileSync(join(dir, "main.lua"), "local edits");
  writeFileSync(join(dir, "keep.txt"), "mine");
  const conflict = install();
  assert.notEqual(conflict.status, 0);
  assert.match(conflict.stderr, /Conflict/);
  assert.equal(readFileSync(join(dir, "main.lua"), "utf8"), "local edits");
  assert.equal(readFileSync(join(dir, "keep.txt"), "utf8"), "mine");
});
