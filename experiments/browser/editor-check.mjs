// Called on the private X11 display with the disposable notebook from check-flatpak.sh.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { gunzipSync } from "node:zlib";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { startSession } from "./session.mjs";

export async function checkEditor({ root, bridge, file, menu }) {
  const session = await startSession({ root, bridge, file });
  const client = new Client({ name: "loopback-editor-acceptance", version: "1" });
  const call = (name, args = {}) => client.callTool({ name, arguments: args });
  const read = () => call("read_live_page");
  const add = (page, n) => call("add_label", { captureId: page.structuredContent.captureId,
    x: 65, y: 330 + 24 * n, text: "HTTP label " + n });
  const pixels = page => {
    assert.equal(page.isError, undefined, JSON.stringify(page.content[0]));
    assert.deepEqual(Object.keys(page.structuredContent).sort(), ["captureId", "height", "page", "width"]);
    const image = page.content.find(p => p.type === "image");
    assert.equal(image.mimeType, "image/png");
    return image.data;
  };
  async function savedLabels(expected) {
    menu("File", "Save");
    for (let i = 0; i < 80; i++) {
      const xml = gunzipSync(await readFile(file)).toString();
      const labels = [...xml.matchAll(/<text\b[^>]*>(HTTP label [12])<\/text>/g)].map(match => match[1]);
      if (JSON.stringify(labels) === JSON.stringify(expected)) return;
      await delay(100);
    }
    assert.fail("Saved native labels differ from " + expected.join(", "));
  }
  try {
    await client.connect(new StreamableHTTPClientTransport(session.url, {
      requestInit: { headers: { Authorization: "Bearer " + session.key } },
    }));
    assert.equal((await read()).isError, true);
    menu("Plugin", "Xournal++ MCP: Start live editing", "Start live editing");
    const first = await read();
    const originalImage = pixels(first);
    assert.equal((await add(first, 1)).content[0].text, "applied");
    const second = await read();
    const firstImage = pixels(second);
    assert.notEqual(firstImage, originalImage);
    assert.equal((await add(first, 2)).isError, true, "Old capture must be rejected");
    assert.equal((await add(second, 2)).content[0].text, "applied");
    await savedLabels(["HTTP label 1", "HTTP label 2"]);
    menu("Edit", "Undo: Insert elements");
    assert.equal(pixels(await read()), firstImage);
    await savedLabels(["HTTP label 1"]);
    const last = await read();
    menu("Plugin", "Xournal++ MCP: Stop live editing");
    assert.equal((await read()).isError, true);
    assert.equal((await add(last, 2)).isError, true);
    console.log("Authenticated loopback MCP: two native labels, stale capture rejected, Undo restored PNG, Stop denied read and write");
  } finally {
    await client.close();
    await session.close();
  }
}
