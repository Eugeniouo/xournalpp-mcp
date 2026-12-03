import { strict as assert } from "node:assert";
import { mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { Library, decodeNotebook } from "../dist/notebooks.js";
import { drawItem, drawing } from "../dist/drawing.js";
import { document, fixture, id, image, notebook } from "./support.mjs";

function output(result) {
  assert.notEqual(result.isError, true, result.content[0]?.text);
  return result.structuredContent;
}

test("search finds typed text on the correct page and returns canonical references", async (t) => {
  const root = await fixture(t);
  await mkdir(join(root, "notes"));
  const file = join(root, "notes", "Конспект графы.xopp");
  await notebook(file, [{ text: "Lecture 1" }, { text: "Эйлеров цикл &amp; рёбра" }]);
  const lib = new Library([root]);
  const matches = await lib.search("ЭЙЛЕРОВ", 10);
  assert.deepEqual(matches.matches, [
    { notebook: "1:notes/Конспект графы.xopp", page: 2, excerpt: "Эйлеров цикл & рёбра", match: "typed_text" },
  ]);
  const result = await lib.notebook(matches.matches[0].notebook);
  assert.equal(result.pages.length, 2);
  assert.equal(result.pages[1].text, "Эйлеров цикл & рёбра");
});

test("rejects path escape, symlinked roots, and external background paths", async (t) => {
  const outside = await fixture(t);
  const root = await fixture(t);
  const lib = new Library([root]);
  const external = join(outside, "lecture.pdf");
  await writeFile(external, "%PDF-1.4");
  await assert.rejects(lib.notebook("1:../secret.xopp"), /outside/);
  const background = '<background type="pdf" domain="absolute" filename="' + external.replaceAll("\\", "/") + '" pageno="1"/>';
  await notebook(join(root, "notes.xopp"), [{ text: "Ink", background }]);
  await assert.rejects(lib.checkAssets(await lib.notebook("1:notes.xopp")), /outside/);
  const demonstrationPath = join(outside, "outside.xopp");
  await notebook(demonstrationPath, [{ text: "outside" }]);
  try { await symlink(outside, join(root, "junction"), "junction"); }
  catch (error) { if (error.code === "EPERM" || error.code === "ENOTSUP") return; throw error; }
  await assert.rejects(lib.notebook("1:junction/outside.xopp"), /outside/);
  assert.equal((await lib.search("outside", 10)).matches.length, 0);
});

test("a missing PDF preserves typed text and DTD documents are rejected", async (t) => {
  const root = await fixture(t);
  const file = join(root, "notes.xopp");
  const lib = new Library([root]);
  await notebook(file, [{ text: "My annotation", background: '<background type="pdf" domain="attach" filename="bg.pdf" pageno="2"/>' }]);
  const parsed = await lib.notebook("1:notes.xopp");
  assert.equal(parsed.pages[0].text, "My annotation");
  assert.equal(parsed.pages[0].pdfPage, 2);
  await assert.rejects(lib.checkAssets(parsed), /missing/);
  await writeFile(join(root, "notes.xopp.bg.pdf"), "%PDF-1.4");
  await lib.checkAssets(parsed);
  await writeFile(file, gzipSync(document([{ text: "example" }]).replace("<xournal ", "<!DOCTYPE xournal><xournal ")));
  await assert.rejects(decodeNotebook(file, "1:notes.xopp"), /DTD/);
});

test("drawing compiles native geometry and validates the whole batch", () => {
  const items = [
    drawItem.parse({ type: "arrow", from: [10, 20], to: [80, 20] }),
    drawItem.parse({ type: "rectangle", topLeft: [85, 10], bottomRight: [125, 40] }),
    drawItem.parse({ type: "text", at: [90, 18], text: "Пример & x" }),
  ];
  const result = drawing(items, 200, 300);
  assert.equal(result.strokes.length, 3);
  assert.equal(result.strokes[2].points.length, 5);
  assert.equal(result.labels[0].text, "Пример & x");
  assert.throws(() => drawing(items, 110, 300), /outside/);
  assert.throws(() => drawItem.parse({ type: "text", at: [0, 0], text: "<b>bad</b>" }));
});

test("MCP stdio workflow ships page and preview images and refuses conflicting drafts", async (t) => {
  const root = await fixture(t);
  const bridge = join(root, "bridge");
  await mkdir(bridge);
  await notebook(join(root, "demo.xopp"), [{ text: "Kirchhoff notes" }]);
  await writeFile(join(bridge, "snapshot.ready"), id + "\n");
  await writeFile(join(bridge, id + ".capture"), ["1", id, "1", "200", "300", "1", "64656d6f2e786f7070"].join("\t") + "\n");
  await writeFile(join(bridge, id + ".png"), image);
  const client = new Client({ name: "pilot-tests", version: "1.0.0" });
  const transport = new StdioClientTransport({ command: process.execPath,
    args: ["dist/cli.js", "--root", root, "--bridge-dir", bridge], stderr: "pipe" });
  t.after(() => client.close());
  await client.connect(transport);
  const list = await client.listTools();
  assert.ok(list.tools.some((entry) => entry.name === "prepare_drawing"));
  const call = (name, args = {}) => client.callTool({ name, arguments: args });
  assert.equal(output(await call("search_notebooks", { query: "Kirchhoff" })).matches[0].page, 1);
  assert.equal(output(await call("read_page", { notebook: "1:demo.xopp", page: 1, image: false })).text, "Kirchhoff notes");
  const capture = await call("read_shared_page");
  assert.equal(output(capture).captureId, id);
  assert.equal(capture.content[1].mimeType, "image/png");
  const request = { captureId: id, description: "Add a line", items: [{ type: "line", from: [30, 40], to: [80, 90] }] };
  const first = await call("prepare_drawing", request);
  assert.equal(output(first).status, "pending");
  assert.equal(first.content[1].mimeType, "image/png");
  const data = await readFile(join(bridge, id + ".draft"), "utf8");
  assert.match(data, /^1\t.+\nstroke\t/);
  assert.equal(output(await call("prepare_drawing", request)).status, "pending");
  assert.equal((await call("prepare_drawing", { ...request, description: "Different" })).isError, true);
  assert.equal(await readFile(join(bridge, id + ".draft"), "utf8"), data);
  await writeFile(join(bridge, id + ".status"), "applied\n");
  assert.equal(output(await call("get_drawing_status", { captureId: id })).status, "applied");
  assert.equal((await call("prepare_drawing", request)).isError, true);
});

test("official Xournal++ renders a notebook with two pages", {
  skip: !process.env.XOURNALPP_TEST_EXECUTABLE, timeout: 45_000,
}, async (t) => {
  const packageRoot = await fixture(t);
  const root = join(packageRoot, "notes");
  await mkdir(root);
  await notebook(join(root, "Электрические цепи.xopp"), [{ text: "Wire" }, { text: "Резистор" }]);
  const client = new Client({ name: "native-render-test", version: "1.0.0" });
  t.after(() => client.close());
  await client.connect(new StdioClientTransport({ command: process.execPath, stderr: "pipe", args: [
    "dist/cli.js", "--root", root, "--xournal", process.env.XOURNALPP_TEST_EXECUTABLE, "--bridge-dir", join(packageRoot, "bridge"),
  ] }));
  const result = await client.callTool({ name: "read_page", arguments: { notebook: "1:Электрические цепи.xopp", page: 2 } });
  assert.equal(output(result).text, "Резистор");
  assert.equal(output(result).imageAvailable, true, JSON.stringify(result.structuredContent));
  assert.equal(result.content[1].mimeType, "image/png");
});
