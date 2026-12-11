// Real stock Xournal++ on a CI desktop, generated registration, disposable PDF notebooks.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { gunzipSync } from "node:zlib";

const [app, root, ...registration] = process.argv.slice(2);
const require = createRequire(join(app, "package.json"));
const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
const { StdioClientTransport } = require("@modelcontextprotocol/sdk/client/stdio.js");
const env = { ...process.env };
const separator = registration.indexOf("--");
assert.ok(separator >= 0);
for (let i = 0; i < separator; i++) {
  if (registration[i] === "--env") {
    const setting = registration[++i];
    const equals = setting.indexOf("=");
    env[setting.slice(0, equals)] = setting.slice(equals + 1);
  }
}
const [command, ...args] = registration.slice(separator + 1);
const client = new Client({ name: "pdf-live-acceptance", version: "1" });
const call = (name, args = {}) => client.callTool({ name, arguments: args });
const windows = process.platform === "win32";
const ui = (...args) => execFileSync(windows ? "python" : "/usr/bin/python3", [windows ? "test/windows-live/ui.py" : "test/flatpak-ui.py", ...args], { encoding: "utf8" }).trim();
const owner = ui("identify", "A.xopp");
const other = ui("identify", "B.xopp");
assert.match(owner, /^\d+$/);
assert.match(other, /^\d+$/);
assert.notEqual(owner, other);
const menu = (...labels) => ui(owner, ...labels);
const images = response => response.content.find(part => part.type === "image")?.data;
const a = join(root, "A.xopp"), b = join(root, "B.xopp"), pdf = join(root, "paper.pdf");
const outside = join(dirname(root), "outside.pdf");
const original = await Promise.all([a, b, pdf, outside].map(file => readFile(file)));
const switched = join(root, "other", "A.xopp");
const originalSwitched = windows ? await readFile(switched) : undefined;
await mkdir("pdf-live-evidence", { recursive: true });
const evidence = (name, bytes) => writeFile(join("pdf-live-evidence", name), bytes);
const apply = (capture, text) => call("apply_live_drawing", {
  captureId: capture.structuredContent.captureId, description: "Synthetic PDF annotation",
  items: [{ type: "text", at: [175, 250], text }],
});
async function readPage(expected) {
  const page = await call("read_live_page");
  assert.equal(page.structuredContent?.page, expected, page.content[0].text);
  assert.equal(page.structuredContent.notebook, "A.xopp");
  assert.equal(page.structuredContent.width, 400);
  assert.equal(page.structuredContent.height, 500);
  assert.ok(images(page));
  return page;
}
// Check exact native page association and text position after explicit editor Save.
async function saved(labels) {
  menu("File", "Save");
  for (let attempt = 0; attempt < 80; attempt++) {
    const xml = gunzipSync(await readFile(a)).toString();
    const pages = [...xml.matchAll(/<page\b[^>]*>([\s\S]*?)<\/page>/g)].map(match => match[1]);
    assert.equal(pages.length, 2);
    for (let n = 0; n < 2; n++) {
      const background = pages[n].match(/<background\b[^>]*>/)?.[0];
      assert.match(background, /type="pdf"/);
      assert.match(background, new RegExp('pageno="' + (n + 1) + '"'));
      assert.equal([...pages[n].matchAll(/<layer\b/g)].length, 1);
      assert.match(pages[n], /<layer\b[^>]*name="Annotations"/);
    }
    assert.match(pages[0], /filename="[^"]*paper\.pdf"/);
    const result = pages.map(page => [...page.matchAll(/<text\b([^>]*)>([^<]+)<\/text>/g)]);
    if (JSON.stringify(result.map(matches => matches.map(m => m[2]))) === JSON.stringify(labels)) {
      for (const match of result.flat()) {
        assert.match(match[1], /x="175"/);
        assert.match(match[1], /y="250"/);
      }
      return;
    }
    await delay(100);
  }
  assert.fail("Native PDF annotation save did not match expected page associations");
}
try {
  await client.connect(new StdioClientTransport({ command, args, env }));
  const invalid = await call("request_live_editing", { notebook: "1:B.xopp" });
  assert.equal(invalid.structuredContent?.file, b);
  ui(other, "Plugin", "Xournal++ MCP: Start live editing", "OK");
  const refused = await call("read_live_page");
  assert.equal(refused.isError, true);
  assert.equal(images(refused), undefined);
  assert.match(refused.content[0].text, /Approve Start live editing/);
  await call("stop_live_editing");

  const grant = await call("request_live_editing", { notebook: "1:A.xopp" });
  assert.equal(grant.structuredContent?.file, a);
  assert.equal(grant.structuredContent.expires, undefined);
  menu("Plugin", "Xournal++ MCP: Start live editing", "Start live editing");
  const first = await readPage(1);
  menu("Navigation", "Next Page");
  const stale = await apply(first, "Must not appear");
  assert.equal(stale.isError, true);
  assert.match(stale.content[0].text, /editor rejected the edit/i);
  const second = await readPage(2);
  assert.notEqual(images(first), images(second), "Two PDF background pages must look different");
  const edit = await apply(second, "Blue page label");
  assert.equal(edit.structuredContent?.status, "applied", edit.content[0].text);
  const annotated = await readPage(2);
  assert.notEqual(images(annotated), images(second));
  menu("Navigation", "Previous Page");
  const firstAgain = await readPage(1);
  assert.equal(images(firstAgain), images(first));
  const secondEdit = await apply(firstAgain, "Red page label");
  assert.equal(secondEdit.structuredContent?.status, "applied", secondEdit.content[0].text);
  assert.deepEqual(await readFile(a), original[0], "No automatic save");
  await saved([["Red page label"], ["Blue page label"]]);
  await evidence("annotated.xopp", await readFile(a));
  await evidence("first-background.png", Buffer.from(images(first), "base64"));
  await evidence("second-background.png", Buffer.from(images(second), "base64"));
  await evidence("second-annotation.png", Buffer.from(images(annotated), "base64"));
  menu("Edit", "Undo: Insert elements");
  assert.equal(images(await readPage(1)), images(first));
  await saved([[], ["Blue page label"]]);
  menu("Navigation", "Next Page");
  assert.equal(images(await readPage(2)), images(annotated));
  menu("Edit", "Undo: Insert elements");
  const afterUndo = await readPage(2);
  assert.equal(images(afterUndo), images(second));
  await saved([[], []]);
  const restored = await readFile(a);
  await evidence("restored.xopp", restored);
  await evidence("second-after-undo.png", Buffer.from(images(afterUndo), "base64"));
  await evidence("paper.pdf", original[2]);
  menu("File", "New");
  const paused = await call("read_live_page");
  assert.equal(paused.isError, true);
  assert.match(paused.content[0].text, /paused/i);
  const wrongTarget = await apply(afterUndo, "Must not appear");
  assert.equal(wrongTarget.isError, true);
  assert.match(wrongTarget.content[0].text, /paused/i);
  menu("Plugin", "Xournal++ MCP: Stop live editing");
  assert.equal((await call("read_live_page")).isError, true);
  assert.deepEqual(await readFile(a), restored);
  assert.deepEqual(await readFile(b), original[1]);
  assert.deepEqual(await readFile(pdf), original[2]);
  assert.deepEqual(await readFile(outside), original[3]);
  if (windows) assert.deepEqual(await readFile(switched), originalSwitched);
  console.log("Two distinct PDF backgrounds, native annotations and positions, stale page rejection, Undo images, manual Save, out-of-root PDF refusal, Pause/Stop and original PDF verified.");
} finally {
  await client.close();
}
