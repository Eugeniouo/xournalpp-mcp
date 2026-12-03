import assert from "node:assert/strict";
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { biology } from "../examples/source/biology.mjs";
import { mathematics } from "../examples/source/mathematics.mjs";

const { values } = parseArgs({ options: { xournal: { type: "string" } } });
const executable = values.xournal ?? process.env.XOURNALPP_EXECUTABLE ?? "xournalpp";
const temporary = await mkdtemp(join(tmpdir(), "xournalpp-mcp-gallery-"));
const root = fileURLToPath(new URL("../", import.meta.url));
const client = new Client({ name: "notebook-gallery", version: "1.0.0" });

function result(response) {
  assert.notEqual(response.isError, true, response.content[0]?.text);
  assert.ok(response.structuredContent, "Expected a structured MCP response");
  return response.structuredContent;
}

try {
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [join(root, "dist", "cli.js"), "--root", temporary, "--xournal", executable,
      "--bridge-dir", join(temporary, "exchange")],
    stderr: "inherit",
  }));
  const artifacts = [];
  await copyFile(join(root, "examples", "energy.xopp"), join(temporary, "energy.xopp"));
  for (const input of [mathematics, biology]) {
    const created = result(await client.callTool({ name: "create_notebook", arguments: input }));
    assert.equal(created.status, "created");
    assert.equal(created.pages, input.pages.length);
    artifacts.push([join(temporary, input.filename), join(root, "examples", input.filename)]);
    for (let page = 1; page <= created.pages; page++) {
      const response = await client.callTool({ name: "read_page", arguments: { notebook: created.notebook, page } });
      const data = result(response);
      assert.equal(data.page, page);
      assert.ok(data.text.length > 100, "Expected editable notes on the generated page");
      const image = response.content.find((entry) => entry.type === "image");
      assert.ok(image, data.imageError ?? "Xournal++ did not render the page");
    }
    process.stdout.write(created.title + " · " + created.pages + " editable pages\n");
  }
  const energy = await client.callTool({ name: "read_page", arguments: { notebook: "1:energy.xopp", page: 1 } });
  const energyData = result(energy);
  const energyImage = energy.content.find((entry) => entry.type === "image");
  assert.ok(energyImage, energyData.imageError ?? "Xournal++ did not render Energy");
  const preview = join(temporary, "energy.png");
  await writeFile(preview, Buffer.from(energyImage.data, "base64"));
  artifacts.push([preview, join(root, "docs", "images", "energy.png")]);
  await mkdir(join(root, "docs", "images"), { recursive: true });
  for (const [source, destination] of artifacts) await copyFile(source, destination);
} finally {
  try { await client.close(); }
  finally { await rm(temporary, { recursive: true, force: true }); }
}
