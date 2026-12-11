// Run on a dedicated CI display with the extracted archive and a synthetic notebook.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { gunzipSync } from "node:zlib";

const [app, root, ...registration] = process.argv.slice(2);
const require = createRequire(join(app, "package.json"));
const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
const { StdioClientTransport } = require("@modelcontextprotocol/sdk/client/stdio.js");
const env = { ...process.env };
const separator = registration.indexOf("--");
assert.ok(separator >= 0 && registration.length > separator + 1);
for (let i = 0; i < separator; i++) {
  if (registration[i] === "--env") {
    const setting = registration[++i];
    const equals = setting.indexOf("=");
    env[setting.slice(0, equals)] = setting.slice(equals + 1);
  }
}
const [command, ...args] = registration.slice(separator + 1);
const client = new Client({ name: "native-live-acceptance", version: "1" });
const call = (name, args = {}) => client.callTool({ name, arguments: args });
const windows = process.platform === "win32";
const ui = (...args) => execFileSync(windows ? "python" : "/usr/bin/python3", [windows ? "test/windows-live/ui.py" : "test/flatpak-ui.py", ...args], { encoding: "utf8" }).trim();
const owner = ui("identify", "A.xopp");
const other = ui("identify", "B.xopp");
assert.match(owner, /^\d+$/);
assert.match(other, /^\d+$/);
assert.notEqual(owner, other, "A and B must belong to different running editor applications");
const menu = (...items) => ui(owner, ...items);
const file = join(root, "A.xopp");
const otherFile = join(root, "B.xopp");
const switchedFile = join(root, "other", "A.xopp");
const originalA = await readFile(file);
const originalB = await readFile(otherFile);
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
  ui(other, "Plugin", "Xournal++ MCP: Start live editing", "OK");
  const unapproved = await call("read_live_page");
  assert.equal(unapproved.isError, true);
  assert.equal(unapproved.content[0].text, "Approve Start live editing in the editor first.");
  menu("Plugin", "Xournal++ MCP: Start live editing", "Start live editing");
  ui(other, "Plugin", "Xournal++ MCP: Stop live editing");
  let firstEditImage, previousId;
  for (let n = 1; n <= 2; n++) {
    const page = await call("read_live_page");
    assert.equal(page.structuredContent?.notebook, "A.xopp", page.content[0].text);
    assert.notEqual(page.structuredContent.captureId, previousId);
    previousId = page.structuredContent.captureId;
    if (n === 2) firstEditImage = page.content.find(part => part.type === "image")?.data;
    const applied = await call("apply_live_drawing", {
      captureId: page.structuredContent.captureId, description: "Synthetic GUI acceptance",
      items: [{ type: "text", at: [100, 210 + n * 22], text: "Flatpak " + n }],
    });
    assert.equal(applied.structuredContent?.status, "applied", applied.content[0].text);
    if (windows && n === 1) {
      const retry = await call("apply_live_drawing", {
        captureId: previousId, description: "Consumed revision",
        items: [{ type: "text", at: [100, 276], text: "Must not appear" }],
      });
      assert.equal(retry.isError, true);
      assert.match(retry.content[0].text, /already had a live edit submitted/);
    }
  }
  assert.deepEqual(await readFile(file), originalA, "Live edits must remain unsaved until the editor saves");
  await saved(["Flatpak 1", "Flatpak 2"]);
  if (windows) {
    await mkdir("live-evidence", { recursive: true });
    await writeFile("live-evidence/two-labels.xopp", await readFile(file));
  }
  const beforeUndo = windows ? await call("read_live_page") : undefined;
  menu("Edit", "Undo: Insert elements");
  if (beforeUndo) {
    const stale = await call("apply_live_drawing", {
      captureId: beforeUndo.structuredContent.captureId, description: "Capture from before Undo",
      items: [{ type: "text", at: [100, 276], text: "Must not appear" }],
    });
    assert.equal(stale.isError, true);
    assert.match(stale.content[0].text, /editor rejected the edit/i);
  }
  const afterUndo = await call("read_live_page");
  assert.ok(firstEditImage);
  assert.ok(afterUndo.content.some(part => part.type === "image" && part.data === firstEditImage),
    "Undo must restore the displayed page to the revision after the first label");
  await saved(["Flatpak 1"]);
  const savedA = await readFile(file);
  if (windows) {
    await writeFile("live-evidence/after-undo.xopp", savedA);
    await writeFile("live-evidence/first-label.png", Buffer.from(firstEditImage, "base64"));
    await writeFile("live-evidence/after-undo.png", Buffer.from(afterUndo.content.find(part => part.type === "image").data, "base64"));
  }
  // Switch documents inside the approving process. Focusing the other window
  // alone would leave its peer displaying the authorized file.
  menu("File", "New");
  const paused = await call("read_live_page");
  assert.equal(paused.isError, true);
  assert.deepEqual(paused.content, [{ type: "text", text: "Live editing paused. Return to the authorized saved file." }]);
  const wrongTarget = await call("apply_live_drawing", {
    captureId: afterUndo.structuredContent.captureId, description: "Paused target",
    items: [{ type: "text", at: [100, 276], text: "Must not appear" }],
  });
  assert.equal(wrongTarget.isError, true);
  assert.match(wrongTarget.content[0].text, /Live editing paused\. Return to the authorized saved file\./);
  menu("Plugin", "Xournal++ MCP: Stop live editing");
  const stopped = await call("read_live_page");
  assert.equal(stopped.isError, true);
  assert.deepEqual(stopped.content, [{ type: "text", text: "Live editing stopped or expired. Request a new grant." }]);
  if (windows) {
    const afterStop = await call("apply_live_drawing", {
      captureId: afterUndo.structuredContent.captureId, description: "Revoked",
      items: [{ type: "text", at: [100, 276], text: "Must not appear" }],
    });
    assert.equal(afterStop.isError, true);
    assert.match(afterStop.content[0].text, /stopped or expired/);
    const manualStop = await call("stop_live_editing");
    assert.equal(manualStop.structuredContent?.status, "stopped", manualStop.content[0].text);
    menu("Plugin", "Xournal++ MCP: Share current page", "OK");
    const shared = await call("read_shared_page");
    assert.equal(shared.structuredContent?.notebook, "A.xopp", shared.content[0].text);
  }
  assert.deepEqual(await readFile(file), savedA);
  assert.deepEqual(await readFile(otherFile), originalB);
  if (windows) assert.deepEqual(await readFile(switchedFile), originalB);
  console.log("Two distinct editors, file-scoped approval, two native labels, Undo, paused read/apply, Stop and saved notebook bytes verified");
} finally {
  await client.close();
}

// The editor stays open across client exits. A replacement connection must
// obtain a new explicit grant in the owning window.
async function connectPeer() {
  const peer = new Client({ name: "live-lifecycle-acceptance", version: "1" });
  const transport = new StdioClientTransport({ command, args, env });
  await peer.connect(transport);
  return { peer, transport };
}
for (const crash of [false, true]) {
  const { peer, transport } = await connectPeer();
  try {
    const call = (name, args = {}) => peer.callTool({ name, arguments: args });
    assert.equal((await call("read_live_page")).isError, true);
    const offer = await call("request_live_editing", { notebook: "1:B.xopp" });
    assert.equal(offer.structuredContent.expires, undefined);
    ui(other, "Plugin", "Xournal++ MCP: Start live editing", "Start live editing");
    assert.equal((await call("read_live_page")).structuredContent?.notebook, "B.xopp");
    if (crash) {
      const closed = new Promise(resolve => { peer.onclose = resolve; });
      process.kill(transport.pid, "SIGKILL");
      await closed;
    }
  } finally {
    await peer.close();
  }
  // Permit the editor's normal watchdog to observe a dead client.
  await delay(16000);
  const { peer: next } = await connectPeer();
  try {
    assert.equal((await next.callTool({ name: "read_live_page", arguments: {} })).isError, true);
    const offered = await next.callTool({ name: "request_live_editing", arguments: { notebook: "1:B.xopp" } });
    assert.equal(offered.structuredContent.expires, undefined);
    assert.equal((await next.callTool({ name: "read_live_page", arguments: {} })).isError, true);
    // Starting again demonstrates that the editor released its previous grant.
    ui(other, "Plugin", "Xournal++ MCP: Start live editing", "Start live editing");
    assert.equal((await next.callTool({ name: "read_live_page", arguments: {} })).structuredContent?.notebook, "B.xopp");
    ui(other, "Plugin", "Xournal++ MCP: Stop live editing");
  } finally { await next.close(); }
}
assert.deepEqual(await readFile(otherFile), originalB);
console.log("Clean disconnect, hard client exit and fresh explicit consent verified");

if (process.env.GDK_BACKEND === "x11") {
  // The first editor is now untitled. Start an independent grant in the other editor.
  const before = await readFile(file);
  const { checkEditor } = await import("../experiments/browser/editor-check.mjs");
  await checkEditor({ root, bridge: env.XOURNALPP_MCP_BRIDGE, file: otherFile, menu: (...items) => ui(other, ...items) });
  assert.deepEqual(await readFile(file), before, "HTTP edits in B must leave the saved A unchanged");
}
