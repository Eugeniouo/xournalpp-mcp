import assert from "node:assert/strict";
import { watch } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fixture, id, image, notebook } from "./support.mjs";

for (const recorded of ["applied", "partial", "applying", undefined]) {
  test("live apply with a lost reply and outcome " + recorded, { skip: process.platform !== "linux", timeout: 15000 }, async t => {
    const root = await fixture(t);
    const bridge = join(root, "exchange");
    await mkdir(bridge);
    await notebook(join(root, "A.xopp"), [{ text: "Class notes" }]);
    const client = new Client({ name: "live-recovery-test", version: "1" });
    await client.connect(new StdioClientTransport({ command: process.execPath,
      args: ["dist/cli.js", "--root", root, "--bridge-dir", bridge], stderr: "pipe" }));
    t.after(() => client.close());
    const call = (name, args) => client.callTool({ name, arguments: args });
    assert.ok(!(await call("request_live_editing", { notebook: "1:A.xopp" })).isError);
    const token = await readFile(join(bridge, "live-invite"), "utf8");
    const dir = join(bridge, "live-" + token);
    await writeFile(join(dir, "state"), "active");
    await writeFile(join(dir, id + ".capture"), ["1", id, 1, 200, 300, 1, "412e786f7070"].join("\t"));
    await writeFile(join(dir, id + ".png"), image);
    await writeFile(join(dir, "snapshot.ready"), id + "\n");

    const watcher = watch(dir);
    t.after(() => watcher.close());
    const published = new Promise(resolve => watcher.on("change", (_, name) => {
      if (name === "command") resolve();
    }));
    const args = { captureId: id, description: "Label", items: [{ type: "text", at: [10, 10], text: "A", size: 12, color: "#000000" }] };
    const response = call("apply_live_drawing", args);
    await published;
    const command = await readFile(join(dir, "command"), "utf8");
    assert.equal(command.split("\t")[2], "apply:" + id);
    async function publish(name, value) {
      await writeFile(join(dir, name + ".tmp"), value);
      await rename(join(dir, name + ".tmp"), join(dir, name));
    }
    if (recorded === "applying") {
      await publish(id + ".status", "applying\n");
      await publish("reply", command.split("\t")[0] + "\tCould not publish the MCP exchange file.");
    } else if (recorded) {
      await publish(id + ".outcome", recorded + "\n");
    }
    if (recorded !== "applying") await publish("state", "stopped");
    const result = await response;
    if (recorded === "applied") {
      assert.deepEqual(result.structuredContent, { captureId: id, status: "applied" });
    } else {
      assert.equal(result.isError, true);
      assert.equal(result.content[0].text, recorded === "partial"
        ? "The edit was interrupted. Inspect the page and use Undo for any unwanted changes."
        : "Live edit outcome unknown. Inspect the page and read it again before preparing another edit." +
          (recorded === "applying" ? " Editor: Could not publish the MCP exchange file." : ""));
    }
    // Even if a late response arrives while the same grant still looks active,
    // the consumed revision must never be submitted again.
    await writeFile(join(dir, "state"), "active");
    const retry = await call("apply_live_drawing", args);
    assert.equal(retry.isError, true);
    assert.equal(retry.content[0].text, "This capture already had a live edit submitted. Inspect the page and read it again.");
    assert.equal(await readFile(join(dir, "command"), "utf8"), command);
  });
}
