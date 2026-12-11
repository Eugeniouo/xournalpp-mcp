import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile, readdir, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { fixture, id, image } from "./support.mjs";

test("manual browser handoff binds bounded JSON and the exported page to a fresh editor capture", async t => {
  const scratch = await fixture(t);
  const bridge = join(scratch, "État privé");
  const cli = (...args) => promisify(execFile)(process.execPath, ["dist/handoff.js", ...args], {
    env: { ...process.env, XOURNALPP_MCP_BRIDGE: bridge },
  });
  await cli("init");
  await cli("init");
  const capture = join(bridge, id + ".capture");
  const current = join(bridge, "snapshot.ready");
  await writeFile(current, id + "\n");
  await writeFile(capture, ["2", id, 1, 200, 300, 1, Buffer.from("private.xopp").toString("hex")].join("\t"));
  await writeFile(join(bridge, id + ".png"), image);
  const folder = join(scratch, id);
  assert.equal((await cli("export", scratch)).stdout.trim(), folder);
  assert.deepEqual((await readdir(folder)).sort(), ["page.png", "prompt.txt"]);
  assert.doesNotMatch(await readFile(join(folder, "prompt.txt"), "utf8"), /private\.xopp/);
  await assert.rejects(cli("export", scratch));
  const reply = join(scratch, "réponse 1.json");
  const run = () => cli("import", folder, reply);
  const items = [{ type: "text", at: [5, 5], text: "Ohm" }, { type: "line", from: [5, 20], to: [55, 20] }];
  const value = { version: 1, captureId: id, items };
  for (const invalid of ["{}", "{", " ".repeat(32769), JSON.stringify({ ...value, captureId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa" }),
    JSON.stringify({ ...value, command: "unexpected" }), JSON.stringify({ ...value, items: [{ ...items[0], url: "https://example.org" }] }),
    JSON.stringify({ ...value, items: [{ ...items[0], text: "<xml/>" }] }), JSON.stringify({ ...value, items: [{ ...items[0], at: [600, 2] }] })]) {
    await writeFile(reply, invalid);
    await assert.rejects(run());
  }
  const draft = join(bridge, id + ".draft");
  await assert.rejects(readFile(draft), { code: "ENOENT" });
  await writeFile(reply, JSON.stringify(value));
  await writeFile(join(folder, "page.png"), "altered");
  await assert.rejects(run(), /differs/);
  await writeFile(join(folder, "page.png"), image);
  await run();
  await run();
  const original = await readFile(draft);
  assert.match(original.toString(), /\nstroke\t/);
  assert.match(original.toString(), /\ntext\t/);
  assert.notDeepEqual(await readFile(join(folder, "preview.png")), image);
  await writeFile(reply, JSON.stringify({ ...value, items: items.slice(1) }));
  await assert.rejects(run(), /another draft/);
  assert.deepEqual(await readFile(draft), original);
  await writeFile(reply, JSON.stringify(value));
  for (const state of ["rejected", "applied"]) {
    await writeFile(join(bridge, id + ".outcome"), state);
    await assert.rejects(run(), /no longer available/);
  }
  await utimes(capture, new Date(0), new Date(0));
  await assert.rejects(run(), /expired/);
  await writeFile(current, "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa\n");
  await assert.rejects(run(), /different page/);
});
