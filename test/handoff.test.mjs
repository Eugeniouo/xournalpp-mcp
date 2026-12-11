import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile, readdir, unlink, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { Resvg } from "@resvg/resvg-js";
import { fixture, id, image } from "./support.mjs";

test("manual browser handoff binds bounded JSON and the exported page to a fresh editor capture", async t => {
  const scratch = await fixture(t);
  const bridge = join(scratch, "État privé");
  const cli = (...args) => promisify(execFile)(process.execPath, ["dist/handoff.js", ...args], {
    env: { ...process.env, XOURNALPP_MCP_BRIDGE: bridge },
  });
  await cli("init");
  const marker = join(bridge, "protocol-v2");
  await writeFile(marker, "foreign");
  await assert.rejects(cli("init"), /Conflicting bridge marker protocol-v2/);
  assert.equal(await readFile(marker, "utf8"), "foreign");
  await writeFile(marker, "xournalpp-mcp\n");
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
  const items = [{ type: "text", at: [5, 8], text: "Ohm Ω" }, { type: "line", from: [5, 20], to: [55, 20] }];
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
  const preview = join(folder, "preview.png");
  await writeFile(preview, "keep");
  await assert.rejects(run(), /Draft prepared/);
  assert.equal(await readFile(preview, "utf8"), "keep");
  await unlink(preview);
  await run();
  await run();
  const original = await readFile(draft);
  assert.equal(original.toString(), [
    ["1", id, Buffer.from("Browser chat annotations").toString("hex")],
    ["stroke", "2355A5", "1.8", 5, 20, 55, 20],
    ["text", "2355A5", 14, 5, 8, "4f686d20cea9"],
  ].map(record => record.join("\t")).join("\n") + "\n");
  // Sample inside and outside the requested line, away from the label.
  const png = await readFile(preview);
  const w = png.readUInt32BE(16), h = png.readUInt32BE(20);
  const raster = new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><image width="${w}" height="${h}" href="data:image/png;base64,${png.toString("base64")}"/></svg>`).render();
  const pixels = raster.pixels;
  const pixel = (x, y) => {
    const offset = (Math.floor(y * h / 300) * w + Math.floor(x * w / 200)) * 4;
    return [...pixels.subarray(offset, offset + 4)];
  };
  assert.deepEqual(pixel(50, 20), [35, 85, 165, 255]);
  assert.deepEqual(pixel(70, 20), [255, 255, 255, 255]);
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
