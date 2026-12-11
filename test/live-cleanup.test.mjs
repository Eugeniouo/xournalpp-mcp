import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, readdir, symlink, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { registerBridge } from "../dist/config.js";
import { pruneExpiredLiveDirectories } from "../dist/live-cleanup.js";
import { LiveEditing } from "../dist/live.js";
import { fixture, id, notebook } from "./support.mjs";

test("a v1 bridge gains v2 without rewriting the existing marker or capture journal", async t => {
  const bridge = await fixture(t);
  const v1 = join(bridge, "protocol-v1");
  const journal = join(bridge, "snapshot.ready");
  await writeFile(v1, "xournalpp-mcp\n");
  await utimes(v1, 42, 42);
  await writeFile(journal, id + "\n");
  await Promise.all(Array.from({ length: 12 }, () => registerBridge(bridge)));
  assert.equal((await lstat(v1)).mtimeMs, 42_000);
  assert.equal(await readFile(join(bridge, "protocol-v2"), "utf8"), "xournalpp-mcp\n");
  assert.equal(await readFile(journal, "utf8"), id + "\n");
  assert.deepEqual((await readdir(bridge)).sort(), ["protocol-v1", "protocol-v2", "snapshot.ready"]);
});

test("initialization rejects unknown bytes and non-regular markers before creating a sibling", async t => {
  const bridge = await fixture(t);
  const marker = join(bridge, "protocol-v2");
  await writeFile(marker, "xournalpp-bad\n");
  await assert.rejects(promisify(execFile)(process.execPath, ["dist/cli.js", "--bridge-dir", bridge]), {
    code: 1, stderr: "Xournal++ MCP: Conflicting bridge marker protocol-v2. Inspect the existing bridge or select a new directory.\n",
  });
  assert.deepEqual(await readdir(bridge), ["protocol-v2"]);
  assert.equal(await readFile(marker, "utf8"), "xournalpp-bad\n");
  await mkdir(join(bridge, "protocol-v1"));
  await assert.rejects(registerBridge(bridge), { message: /Conflicting bridge marker protocol-v1/ });
  assert.deepEqual(await readdir(join(bridge, "protocol-v1")), []);
});

const linux = { skip: process.platform !== "linux" };

test("an existing symlink marker cannot identify a bridge", linux, async t => {
  const home = await fixture(t);
  const bridge = join(home, "bridge");
  await mkdir(bridge);
  const target = join(home, "keep");
  await writeFile(target, "xournalpp-mcp\n");
  await symlink(target, join(bridge, "protocol-v1"));
  await assert.rejects(registerBridge(bridge), { message: /Conflicting bridge marker protocol-v1/ });
  assert.deepEqual(await readdir(bridge), ["protocol-v1"]);
  assert.equal(await readFile(target, "utf8"), "xournalpp-mcp\n");
});

test("pruning requires a complete expired grant and only recognized regular exchange files", linux, async t => {
  const bridge = await fixture(t);
  const now = 2_000_000_000;
  t.mock.timers.enable({ apis: ["Date"], now: now * 1_000 });
  const expired = [now - 61, "/notes", "/notes/A.xopp"].join("\n");
  async function session(files, name = "live-" + randomUUID()) {
    const directory = join(bridge, name);
    await mkdir(directory, { mode: 0o700 });
    for (const [file, value] of Object.entries(files)) await writeFile(join(directory, file), value);
    return directory;
  }
  const active = await session({ claimed: [now + 1, "/notes", "/notes/A.xopp"].join("\n"), state: "active" });
  const mixed = await session({ claimed: expired, "kept.txt": "my file", [id + ".png"]: "unchanged" });
  const keep = [active, mixed];
  keep.push(await session({ claimed: [now - 59, "/notes", "/notes/A.xopp"].join("\n"), state: "active" }));
  keep.push(await session({ offer: "malformed" }));
  keep.push(await session({ offer: expired, claimed: expired }));
  keep.push(await session({ [id + ".png"]: "missing grant" }));
  keep.push(await session({ offer: expired }, "live-unrelated"));
  const nested = await session({ offer: expired });
  await mkdir(join(nested, "state"));
  keep.push(nested);
  const linked = await session({ offer: expired });
  await symlink(join(mixed, "kept.txt"), join(linked, "state"));
  keep.push(linked);
  const alias = join(bridge, "live-" + randomUUID());
  await symlink(mixed, alias);
  const abandoned = await session({ claimed: ["on", "/notes", "/notes/A.xopp"].join("\n"), heartbeat: String(now - 61), state: "active" });
  keep.push(await session({ claimed: ["on", "/notes", "/notes/A.xopp"].join("\n"), heartbeat: String(now + 15), state: "active" }));
  keep.push(await session({ claimed: ["on", "/notes", "/notes/A.xopp"].join("\n"), heartbeat: "unknown" }));
  const former = await session({ offer: expired, invite: "token" });
  const retired = await session({ claimed: expired, [id + ".verify.png"]: "pixels" }, "retired-live-" + randomUUID() + "-aB123C");
  await pruneExpiredLiveDirectories(bridge);
  await pruneExpiredLiveDirectories(bridge);
  for (const path of [former, retired, abandoned]) await assert.rejects(lstat(path), { code: "ENOENT" });
  for (const path of keep) assert.ok((await lstat(path)).isDirectory());
  assert.ok((await lstat(alias)).isSymbolicLink());
  assert.ok((await lstat(join(linked, "state"))).isSymbolicLink());
  assert.equal(await readFile(join(mixed, "kept.txt"), "utf8"), "my file");
  assert.equal(await readFile(join(mixed, id + ".png"), "utf8"), "unchanged");
  assert.equal(await readFile(join(active, "state"), "utf8"), "active");
});

test("explicit stop revokes the original path and preserves unexpected contents in the retired directory", linux, async t => {
  const root = await fixture(t);
  const file = join(root, "A.xopp");
  await notebook(file, [{ text: "Synthetic notebook" }]);
  const bridge = join(root, "bridge");
  await mkdir(bridge);
  const live = new LiveEditing(bridge, [root]);
  await live.request(file);
  const token = await readFile(join(bridge, "live-invite"), "utf8");
  const original = join(bridge, "live-" + token);
  await mkdir(join(original, "my directory"));
  await writeFile(join(original, "my directory", "notes"), "keep");
  await writeFile(join(original, id + ".png"), "private");
  await live.stop();
  await assert.rejects(lstat(original), { code: "ENOENT" });
  const remaining = (await readdir(bridge)).filter(name => name !== "live-invite");
  assert.equal(remaining.length, 1);
  assert.match(remaining[0], new RegExp("^retired-live-" + token + "-[A-Za-z0-9]{6}$"));
  const retired = join(bridge, remaining[0]);
  assert.deepEqual(await readdir(retired), ["my directory"]);
  assert.equal(await readFile(join(retired, "my directory", "notes"), "utf8"), "keep");
});
