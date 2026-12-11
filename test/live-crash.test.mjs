import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fixture, id, image, notebook } from "./support.mjs";

test("hard exit of both peers requires new consent and cleans expired captures on startup",
  { skip: process.platform !== "linux", timeout: 15000 }, async t => {
    const root = await fixture(t);
    const bridge = join(root, "exchange");
    await mkdir(bridge);
    const file = join(root, "A.xopp");
    await notebook(file, [{ text: "Lecture" }]);
    const original = await readFile(file);
    async function connect(extra = []) {
      const client = new Client({ name: "crash-recovery", version: "1" });
      const transport = new StdioClientTransport({ command: process.execPath,
        args: [...extra, "dist/cli.js", "--root", root, "--bridge-dir", bridge], stderr: "pipe" });
      await client.connect(transport);
      t.after(() => client.close());
      return { client, transport };
    }
    const first = await connect();
    const offer = await first.client.callTool({ name: "request_live_editing", arguments: { notebook: "1:A.xopp" } });
    assert.equal(offer.structuredContent.expires, undefined);
    const token = await readFile(join(bridge, "live-invite"), "utf8");
    const directory = join(bridge, "live-" + token);
    // Disposable peer models the editor's claimed mailbox at the moment it dies.
    const peerScript = join(root, "peer.cjs");
    await writeFile(peerScript, `
      const fs = require("node:fs");
      process.chdir(process.argv[2]);
      fs.renameSync("offer", "claimed");
      fs.writeFileSync("state", "active");
      fs.writeFileSync(process.argv[3] + ".png", Buffer.from(process.argv[4], "base64"));
      process.send("ready");
      setInterval(() => {}, 60000);
    `);
    const peer = fork(peerScript, [directory, id, image.toString("base64")], { silent: true });
    t.after(() => peer.kill());
    assert.deepEqual((await once(peer, "message")).slice(0, 1), ["ready"]);
    const peerExit = once(peer, "exit");
    const disconnected = new Promise(resolve => { first.client.onclose = resolve; });
    const deadline = Number(await readFile(join(directory, "heartbeat"), "utf8"));
    peer.kill("SIGKILL");
    process.kill(first.transport.pid, "SIGKILL");
    assert.deepEqual(await peerExit, [null, "SIGKILL"]);
    await disconnected;
    assert.deepEqual(await readFile(join(directory, id + ".png")), image);
    // Start a fresh MCP with the clock beyond the expired grant’s final acknowledgement window.
    const clock = join(root, "expired.cjs");
    await writeFile(clock, "Date.now = () => " + (deadline * 1000 + 120000) + ";");
    const next = await connect(["--require", clock]);
    const read = await next.client.callTool({ name: "read_live_page", arguments: {} });
    assert.equal(read.isError, true);
    assert.equal(read.content[0].text, "Live editing stopped or expired. Request a new grant.");
    await assert.rejects(readdir(directory), { code: "ENOENT" });
    assert.deepEqual(await readFile(file), original);
  });
