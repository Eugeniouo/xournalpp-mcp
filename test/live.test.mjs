import assert from "node:assert/strict";
import { watch } from "node:fs";
import { mkdir, readFile, rename, symlink, unlink, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { LiveEditing } from "../dist/live.js";
import { setTimeout as delay } from "node:timers/promises";
import { fixture, id, image, notebook } from "./support.mjs";

test("a live offer belongs to one connection, root, and canonical file", { skip: process.platform !== "linux" }, async t => {
  const home = await fixture(t);
  const root = join(home, "Notes été");
  const bridge = join(home, "exchange");
  await mkdir(root);
  await mkdir(bridge);
  const file = join(root, "A.xopp");
  const outside = join(home, "B.xopp");
  await writeFile(file, "");
  await writeFile(outside, "");
  const alias = join(root, "alias.xopp");
  await symlink(outside, alias);
  const client = new LiveEditing(bridge, [root]);
  await assert.rejects(client.request(outside));
  await assert.rejects(client.request(alias));
  await assert.rejects(new LiveEditing(bridge, [root, home]).request(file));
  await client.request(file);
  const token = await readFile(join(bridge, "live-invite"), "utf8");
  const offer = join(bridge, "live-" + token, "offer");
  assert.deepEqual((await readFile(offer, "utf8")).split("\n").slice(1), [root, file]);
  await assert.rejects(client.read(), /Approve/);
  await assert.rejects(new LiveEditing(bridge, [root]).read(), /stopped or expired/);
  await client.exclusive(() => assert.rejects(client.exclusive(() => client.read()), /in progress/));
  await client.stop();
  await assert.rejects(readFile(offer), { code: "ENOENT" });
  await assert.rejects(client.read(), /stopped or expired/);
});

test("live commands exchange the captured image and native draft, and recheck consent after a read", { skip: process.platform !== "linux" }, async t => {
  const root = await fixture(t);
  const file = join(root, "A.xopp");
  await writeFile(file, "");
  const client = new LiveEditing(root, [root]);
  await client.request(file);
  const token = await readFile(join(root, "live-invite"), "utf8");
  const directory = join(root, "live-" + token);
  const state = join(directory, "state");
  await writeFile(state, "active");

  // Model the editor's on-disk mailbox. The real editor and its Undo stack are checked separately.
  const requests = new Set();
  async function replyTo(operation, prepare) {
    const command = join(directory, "command");
    for (let attempt = 0; attempt < 200; attempt++) {
      const value = await readFile(command, "utf8").catch(error => {
        if (error.code !== "ENOENT") throw error;
      });
      if (!value) { await delay(20); continue; }
      const [request, expires, actual] = value.split("\t");
      assert.match(request, /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/);
      assert.ok(!requests.has(request), "each command needs a fresh request ID");
      requests.add(request);
      assert.equal(actual, operation);
      assert.ok(Number(expires) * 1000 > Date.now());
      await unlink(command);
      await prepare();
      await writeFile(join(directory, "reply.tmp"), request + "\tok");
      await rename(join(directory, "reply.tmp"), join(directory, "reply"));
      return;
    }
    assert.fail("The live command never arrived");
  }

  const [snapshot] = await Promise.all([client.read(), replyTo("read", async () => {
    await writeFile(join(directory, id + ".capture"), ["1", id, 1, 200, 300, 1, "412e786f7070"].join("\t"));
    await writeFile(join(directory, id + ".png"), image);
    await writeFile(join(directory, "snapshot.ready"), id + "\n");
  })]);
  assert.deepEqual(snapshot, { data: {
    captureId: id, notebook: "A.xopp", page: 1, width: 200, height: 300, saved: true, insertPageAvailable: false,
  }, image });

  const [result] = await Promise.all([
    client.apply(id, "Live", [{ type: "text", at: [11, 27], text: "Ω", size: 14, color: "#123456" }]),
    replyTo("apply:" + id, async () => {
      assert.equal(await readFile(join(directory, id + ".draft"), "utf8"),
        "1\t" + id + "\t4c697665\ntext\t123456\t14\t11\t27\tcea9\n");
      await writeFile(join(directory, id + ".outcome"), "applied\n");
    }),
  ]);
  assert.deepEqual(result, { captureId: id, status: "applied" });

  await Promise.all([
    assert.rejects(client.read(), /stopped or expired/),
    replyTo("read", () => writeFile(state, "stopped")),
  ]);
});

test("an expired apply cannot replay after a late editor reply", { skip: process.platform !== "linux" }, async t => {
  const root = await fixture(t);
  const file = join(root, "A.xopp");
  await notebook(file, [{ text: "Lecture" }]);
  const client = new LiveEditing(root, [root]);
  await client.request(file);
  const token = await readFile(join(root, "live-invite"), "utf8");
  const dir = join(root, "live-" + token);
  await writeFile(join(dir, "state"), "active");
  await writeFile(join(dir, id + ".capture"), ["1", id, 1, 200, 300, 1, "412e786f7070"].join("\t"));
  await writeFile(join(dir, id + ".png"), image);
  await writeFile(join(dir, "snapshot.ready"), id + "\n");
  const watcher = watch(dir);
  t.after(() => watcher.close());
  const published = new Promise(resolve => watcher.on("change", (_, name) => {
    if (name === "command") resolve();
  }));
  const items = [{ type: "text", at: [10, 10], text: "A", size: 12, color: "#000000" }];
  const apply = () => client.apply(id, "Label", items);
  const result = assert.rejects(apply(), { message: "Live edit outcome unknown. Inspect the page and read it again before preparing another edit." });
  await published;
  const command = await readFile(join(dir, "command"), "utf8");
  const [request, deadline] = command.split("\t");
  t.mock.method(Date, "now", () => Number(deadline) * 1000 + 1);
  await result;
  await writeFile(join(dir, id + ".outcome"), "applied\n");
  await writeFile(join(dir, "reply"), request + "\tok");
  await assert.rejects(apply(), { message: "This capture already had a live edit submitted. Inspect the page and read it again." });
  assert.equal(await readFile(join(dir, "command"), "utf8"), command);
  assert.equal(await readFile(join(dir, id + ".outcome"), "utf8"), "applied\n");
});

test("Windows grants require a canonical bridge and reject a disconnected client", { skip: process.platform !== "win32" || process.arch !== "x64" }, async t => {
  const root = await fixture(t);
  const bridge = join(root, "bridge");
  const file = join(root, "測試.xopp");
  await mkdir(bridge);
  await notebook(file, [{ text: "Synthetic" }]);
  await assert.rejects(new LiveEditing(bridge, [root]).request(file), /Windows x64 stdio/);
  const alias = join(root, "alias");
  await symlink(root, alias, "junction");
  await assert.rejects(new LiveEditing(bridge, [root], "stdio").request(join(alias, "測試.xopp")));
  const unicodeBridge = join(root, "交換");
  await mkdir(unicodeBridge);
  await assert.rejects(new LiveEditing(unicodeBridge, [root], "stdio").request(file), /ASCII path/);
  const live = new LiveEditing(bridge, [root], "stdio");
  const start = Date.now();
  t.mock.method(Date, "now", () => start);
  const grant = await live.request(file);
  assert.equal(grant.expires, undefined);
  const token = await readFile(join(bridge, "live-invite"), "utf8");
  const directory = join(bridge, "live-" + token);
  await writeFile(join(directory, "state"), "active");
  t.mock.method(Date, "now", () => start + 16000);
  await assert.rejects(live.read(), /expired/);
  await assert.rejects(live.apply(id, "Expired", []), /expired/);
  await assert.rejects(readFile(join(directory, "command")), { code: "ENOENT" });
  await live.stop();
  await assert.rejects(readFile(join(directory, "state")), { code: "ENOENT" });
});

test("stdio session renews past the former limit and cannot renew after a missed heartbeat",
  { skip: !["linux", "win32"].includes(process.platform) || process.arch !== "x64" }, async t => {
    const root = await fixture(t);
    const file = join(root, "A.xopp");
    await notebook(file, [{ text: "Synthetic" }]);
    const live = new LiveEditing(root, [root], "stdio");
    t.after(() => live.stop());
    t.mock.timers.enable({ apis: ["Date", "setInterval"], now: Date.now() });
    const grant = await live.request(file);
    assert.equal(grant.expires, undefined);
    const token = await readFile(join(root, "live-invite"), "utf8");
    const directory = join(root, "live-" + token);
    assert.equal((await readFile(join(directory, "offer"), "utf8")).split("\n")[0], "on");
    await writeFile(join(directory, "state"), "active");
    const initial = Number(await readFile(join(directory, "heartbeat"), "utf8"));
    // Advance in actual renewal increments, not a simulated single clock jump.
    for (let n = 0; n < 400; n++) t.mock.timers.tick(3000);
    const later = Number(await readFile(join(directory, "heartbeat"), "utf8"));
    assert.ok(later - initial >= 1200);
    assert.ok(later * 1000 > Date.now());
    await writeFile(join(directory, id + ".capture"), ["1", id, 1, 200, 300, 1, "412e786f7070"].join("\t"));
    await writeFile(join(directory, id + ".png"), image);
    await writeFile(join(directory, "snapshot.ready"), id + "\n");
    await utimes(join(directory, id + ".capture"), new Date(), new Date());
    const read = live.read();
    let command;
    for (let attempt = 0; attempt < 100 && !command; attempt++) {
      command = await readFile(join(directory, "command"), "utf8").catch(() => "");
      if (!command) await delay(10);
    }
    assert.ok(command);
    await writeFile(join(directory, "reply"), command.split("\t")[0] + "\tok");
    assert.equal((await read).data.captureId, id);
    // A blocked process never resurrects an expired grant.
    t.mock.timers.setTime(Date.now() + 16000);
    t.mock.timers.tick(3000);
    assert.equal(Number(await readFile(join(directory, "heartbeat"), "utf8")), later);
    await assert.rejects(live.read(), /stopped or expired/);
    await live.close();
    await assert.rejects(live.request(file), /stopped or expired/);
    await assert.rejects(readFile(join(directory, "heartbeat")), { code: "ENOENT" });
});
