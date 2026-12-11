// Run on a dedicated X11 display with the extracted archive and a synthetic notebook.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { gunzipSync } from "node:zlib";

const [app, root, ...registration] = process.argv.slice(2);
const require = createRequire(join(app, "package.json"));
const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
const { StdioClientTransport } = require("@modelcontextprotocol/sdk/client/stdio.js");
const env = { ...process.env };
const separator = registration.indexOf("--");
assert.ok(separator > 0);
for (let i = 0; i < separator; i++) {
  if (registration[i] === "--env") {
    const setting = registration[++i];
    const equals = setting.indexOf("=");
    env[setting.slice(0, equals)] = setting.slice(equals + 1);
  }
}
const [command, ...args] = registration.slice(separator + 1);
const client = new Client({ name: "flatpak-acceptance", version: "1" });
const call = (name, args = {}) => client.callTool({ name, arguments: args });
const menu = (...items) => execFileSync("/usr/bin/python3", ["test/flatpak-ui.py", ...items], { stdio: "inherit" });
const file = join(root, "A.xopp");
async function saved(labels) {
  menu("File", "Save");
  for (let i = 0; i < 80; i++) {
    const xml = gunzipSync(await readFile(file)).toString();
    const actual = [...xml.matchAll(/<text ([^>]+)>(Flatpak [12])<\/text>/g)];
    if (actual.length === labels.length) {
      for (const [index, match] of actual.entries()) {
        assert.equal(match[2], labels[index]);
        assert.ok(match[1].includes('x="100"') && match[1].includes('y="' + (232 + 22 * index) + '"'));
      }
      return;
    }
    await delay(100);
  }
  assert.fail("Saved XOPP did not contain the expected native elements: " + labels);
}
try {
  await client.connect(new StdioClientTransport({ command, args, env }));
  const notebook = "1:A.xopp";
  const rendered = await call("read_page", { notebook, page: 1 });
  assert.equal(rendered.structuredContent?.imageAvailable, true, JSON.stringify(rendered.structuredContent));
  const grant = await call("request_live_editing", { notebook });
  assert.equal(grant.structuredContent?.file, file);
  menu("Plugin", "Xournal++ MCP: Start live editing", "Start live editing");
  let firstEditImage;
  for (let n = 1; n <= 2; n++) {
    const page = await call("read_live_page");
    assert.equal(page.structuredContent?.notebook, "A.xopp", page.content[0].text);
    if (n === 2) firstEditImage = page.content.find(part => part.type === "image")?.data;
    const applied = await call("apply_live_drawing", {
      captureId: page.structuredContent.captureId, description: "Synthetic GUI acceptance",
      items: [{ type: "text", at: [100, 210 + n * 22], text: "Flatpak " + n }],
    });
    assert.equal(applied.structuredContent?.status, "applied", applied.content[0].text);
  }
  await saved(["Flatpak 1", "Flatpak 2"]);
  menu("Edit", "Undo: Insert elements");
  const afterUndo = await call("read_live_page");
  assert.ok(firstEditImage);
  assert.ok(afterUndo.content.some(part => part.type === "image" && part.data === firstEditImage),
    "Undo must restore the displayed page to the revision after the first label");
  await saved(["Flatpak 1"]);
  menu("Plugin", "Xournal++ MCP: Stop live editing");
  const stopped = await call("read_live_page");
  assert.equal(stopped.isError, true);
  assert.match(stopped.content[0].text, /stopped|expired/i);
  console.log("Two native labels, Undo, editor Stop and a saved-page render passed");
} finally {
  await client.close();
}
