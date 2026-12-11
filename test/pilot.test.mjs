import { strict as assert } from "node:assert";
import { appendFile, mkdir, readFile, symlink, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { Library, decodeNotebook } from "../dist/notebooks.js";
import { Bridge } from "../dist/bridge.js";
import { stagePreview } from "../dist/preview-input.js";
import { drawItem, drawing } from "../dist/drawing.js";
import { importPage } from "../dist/insert-page.js";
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
  await assert.rejects(lib.backgroundFiles(await lib.notebook("1:notes.xopp")), /outside/);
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
  await assert.rejects(lib.backgroundFiles(parsed), /missing/);
  await writeFile(join(root, "notes.xopp.bg.pdf"), "%PDF-1.4");
  await lib.backgroundFiles(parsed);
  await writeFile(file, gzipSync(document([{ text: "example" }]).replace("<xournal ", "<!DOCTYPE xournal><xournal ")));
  await assert.rejects(decodeNotebook(file, "1:notes.xopp"), /DTD/);
});

test("preview stages the same notebook revision and copies only resolved backgrounds", async (t) => {
  const root = await fixture(t);
  const previewRoot = await fixture(t);
  const lib = new Library([root]);
  await mkdir(join(root, "PDFs"));
  await writeFile(join(root, "PDFs", "Lecture & notes.pdf"), "%PDF-1.4 preview fixture");
  const file = join(root, "Notes.xopp");
  const background = '<background type="pdf" domain="absolute" filename="PDFs/Lecture &amp; notes.pdf" pageno="1"/>';
  await notebook(file, [{ text: "Version &amp; one", background }]);
  const version = await lib.notebook("1:Notes.xopp");
  await notebook(file, [{ text: "Version two" }]);

  const stagedFile = await stagePreview(lib, version, previewRoot);
  const staged = await decodeNotebook(stagedFile, "preview");
  assert.equal(staged.pages[0].text, "Version & one");
  assert.deepEqual(staged.assets, [{ kind: "pdf", domain: "absolute", filename: "background-0.pdf" }]);
  assert.equal(await readFile(join(previewRoot, "background-0.pdf"), "utf8"), "%PDF-1.4 preview fixture");
  assert.equal((await lib.notebook("1:Notes.xopp")).pages[0].text, "Version two");
});

test("a draft status follows the live capture and preserves a completed outcome", async (t) => {
  const root = await fixture(t);
  const bridge = new Bridge(root);
  const next = "b4d32240-451c-4227-8924-a1fde3ae80db";
  const capture = join(root, id + ".capture");
  const journal = join(root, "snapshot.ready");
  await writeFile(journal, id + "\n");
  await writeFile(capture, "metadata");
  await writeFile(join(root, id + ".draft"), "draft");

  assert.equal(await bridge.status(id), "pending");
  await appendFile(journal, next + "\n");
  assert.equal(await bridge.status(id), "superseded");
  assert.equal(await bridge.status(next), "expired");
  const expired = new Date(Date.now() - 16 * 60 * 1000);
  await utimes(capture, expired, expired);
  assert.equal(await bridge.status(id), "expired");
  await writeFile(join(root, id + ".outcome"), "applied\n");
  assert.equal(await bridge.status(id), "applied");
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
  for (const name of ["prepare_drawing", "create_notebook", "prepare_insert_page"]) {
    assert.equal(list.tools.find((entry) => entry.name === name)?.annotations?.readOnlyHint, false);
  }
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

test("a fresh capture after Save As accepts one of two competing edits", async (t) => {
  const root = await fixture(t);
  const bridge = new Bridge(root);
  const items = [drawItem.parse({ type: "text", at: [10, 10], text: "Label" })];
  async function share(capture, name, saved) {
    await writeFile(join(root, capture + ".png"), image);
    await writeFile(join(root, capture + ".capture"),
      ["2", capture, 1, 200, 300, Number(saved), Buffer.from(name).toString("hex")].join("\t") + "\n");
    await appendFile(join(root, "snapshot.ready"), capture + "\n");
  }
  await share(id, "Untitled", false);
  assert.equal((await bridge.prepare(id, "Preview", items)).data.saved, false);
  const next = "b4d32240-451c-4227-8924-a1fde3ae80db";
  await share(next, "Saved.xopp", true);
  await assert.rejects(bridge.prepare(id, "Preview", items), /different page/);
  const results = await Promise.allSettled(["First", "Second"].map(description =>
    bridge.prepare(next, description, items)));
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
  assert.match(results.find(result => result.status === "rejected").reason.message, /another draft/);
  assert.equal(await bridge.status(id), "superseded");
  assert.equal(await bridge.status(next), "pending");
});

test("insertion stages a dense native page and preserves its fill and layers", async (t) => {
  const root = await fixture(t);
  const bridge = new Bridge(root);
  const source = await decodeNotebook(fileURLToPath(new URL("../examples/energy.xopp", import.meta.url)), "1:energy.xopp");
  const page = importPage(source.xml, 1);
  assert.equal(page.layers.length, 5);
  assert.ok(page.layers.flatMap((layer) => layer.groups.flat()).some((item) => item.fill === 255));
  await writeFile(join(root, "snapshot.ready"), id + "\n");
  const capture = (version) => [version, id, "2", "200", "300", "0", "556e7469746c6564"].join("\t") + "\n";
  await writeFile(join(root, id + ".capture"), capture("1"));
  await writeFile(join(root, id + ".png"), image);
  await assert.rejects(bridge.prepareInsertion(id, "Energy", page, async () => image), /Update the Xournal/);
  await writeFile(join(root, id + ".capture"), capture("2"));
  await assert.rejects(bridge.prepareInsertion(id, "Energy", page, async () => {
    throw new Error("Preview failed");
  }), /Preview failed/);
  assert.equal(await bridge.status(id), "not_prepared");
  const { data, strokes, rendition } = await bridge.prepareInsertion(id, "Energy", page, async () => image);
  assert.equal(data.saved, false);
  assert.equal(data.page, 2);
  assert.equal(strokes, 1_230);
  assert.equal(rendition, image);
  const draft = await readFile(join(root, id + ".draft"), "utf8");
  assert.equal(draft.split("\n").filter((line) => line.startsWith("ink\t")).length, 1_230);
  assert.equal(draft.split("\n").filter((line) => line.startsWith("layer\t")).length, 5);
  assert.equal(await bridge.status(id), "pending");
  await bridge.prepareInsertion(id, "Energy", page, async () => image);
  await assert.rejects(bridge.prepareInsertion(id, "Different", page, async () => image), /another/);
  assert.equal(await readFile(join(root, id + ".draft"), "utf8"), draft);
});

test("page imports check the selected page and preserve interleaved native elements", () => {
  const fixture = '<page width="200" height="300"><background type="solid" color="#ffffffff" style="plain"/>' +
    '<layer name="Ink"><stroke tool="pen" color="#111111ff" width="0.2" fill="200">4 5 6 7</stroke>' +
    '<text font="Sans" size="12" x="20" y="30" color="#111111ff">Fixed &amp; layered\nПример</text>' +
    '<stroke tool="pen" color="#111111ff" width="0.2 0.1 0.4">4 5 8 9 10 8</stroke></layer></page>';
  const xml = '<xournal><page><background type="pdf"/></page>' + fixture + '</xournal>';
  const selected = importPage(xml, 2);
  const items = selected.layers[0].groups.flat();
  assert.deepEqual(items.map((item) => item.type), ["stroke", "text", "stroke"]);
  assert.equal(items[1].text, "Fixed & layered\nПример");
  assert.equal(items[0].fill, 200);
  assert.deepEqual(items[2].pressure, [0.1, 0.4]);
  assert.throws(() => importPage(xml, 1), /unsupported size|solid background/);
  assert.throws(() => importPage(xml.replace('fill="200"', 'fill="3.5"'), 2), /fill opacity/);
  assert.throws(() => importPage(xml.replace("</layer>", "<image/></layer>"), 2), /unsupported source page element/i);
  assert.throws(() => importPage(xml.replace("4 5 6 7", "4 5 6 701"), 2), /coordinate/);
});

test("MCP authors an editable notebook and safely retries without overwriting", async (t) => {
  const root = await fixture(t);
  const client = new Client({ name: "authoring-test", version: "1.0.0" });
  t.after(() => client.close());
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: ["dist/cli.js", "--root", root, "--bridge-dir", join(root, "exchange")],
    stderr: "pipe",
  }));
  const call = (name, args) => client.callTool({ name, arguments: args });
  const input = {
    filename: "Векторный пример.xopp",
    title: "Рисунок и текст",
    pages: [
      { width: 420, height: 320, layers: [
        { name: "Figure", items: [
          { type: "polygon", points: [[32, 48], [90, 48], [71, 120]], color: "#B4DBCA" },
          { type: "arrow", from: [121, 60], to: [245, 60], color: "#18776D" },
        ] },
        { name: "Notes", items: [
          { type: "text_block", at: [24, 155], text: "Типы слоёв\nA & B", font: "Sans", size: 16 },
        ] },
      ] },
      { layers: [{ name: "Second page", items: [{ type: "text", at: [40, 40], text: "Selected example" }] }] },
    ],
  };

  const concurrent = await Promise.all([call("create_notebook", input), call("create_notebook", input)]);
  assert.deepEqual(concurrent.map((value) => output(value).status).sort(), ["already_exists", "created"]);
  const reference = output(concurrent[0]).notebook;
  assert.equal(output(concurrent[0]).pages, 2);
  const first = await call("read_page", { notebook: reference, page: 1, image: false });
  assert.equal(output(first).text, "Типы слоёв\nA & B");
  const saved = await readFile(join(root, input.filename));
  const parsed = await new Library([root]).notebook(reference);
  assert.match(parsed.xml, /<layer name="Figure">/);
  assert.match(parsed.xml, /fill="255"/);

  assert.equal((await call("create_notebook", { ...input, title: "Do not overwrite" })).isError, true);
  assert.deepEqual(await readFile(join(root, input.filename)), saved);
  assert.equal((await call("create_notebook", { ...input, filename: "../escape.xopp" })).isError, true);
  assert.equal((await call("create_notebook", { ...input, filename: "CON.xopp" })).isError, true);
  const outside = { ...input, filename: "Outside.xopp",
    pages: [{ width: 120, height: 120, layers: [{ name: "Outside", items: [
      { type: "text_block", at: [140, 15], text: "Outside the page" },
    ] }] }],
  };
  assert.equal((await call("create_notebook", outside)).isError, true);
  await assert.rejects(readFile(join(root, outside.filename)), { code: "ENOENT" });
});
function singlePagePdf() {
  const stream = "0.8 0.9 1 rg 0 0 595 842 re f";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources <<>> /Contents 4 0 R >>",
    "<< /Length " + stream.length + " >>\nstream\n" + stream + "\nendstream",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [];
  for (const [index, object] of objects.entries()) {
    offsets.push(pdf.length);
    pdf += (index + 1) + " 0 obj\n" + object + "\nendobj\n";
  }
  const start = pdf.length;
  return pdf + "xref\n0 5\n0000000000 65535 f \n" +
    offsets.map((offset) => String(offset).padStart(10, "0") + " 00000 n \n").join("") +
    "trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n" + start + "\n%%EOF\n";
}

test("official Xournal++ renders a notebook with a staged linked PDF", {
  skip: !process.env.XOURNALPP_TEST_EXECUTABLE, timeout: 45_000,
}, async (t) => {
  const packageRoot = await fixture(t);
  const root = join(packageRoot, "notes");
  await mkdir(root);
  await writeFile(join(root, "Схема & детали.pdf"), singlePagePdf());
  const background = '<background type="pdf" domain="absolute" filename="Схема &amp; детали.pdf" pageno="1"/>';
  await notebook(join(root, "Электрические цепи.xopp"), [{ text: "Wire" }, { text: "Резистор", background }]);
  const client = new Client({ name: "native-render-test", version: "1.0.0" });
  t.after(() => client.close());
  await client.connect(new StdioClientTransport({ command: process.execPath, stderr: "pipe", args: [
    "dist/cli.js", "--root", root, "--xournal", process.env.XOURNALPP_TEST_EXECUTABLE, "--bridge-dir", join(packageRoot, "bridge"),
  ] }));
  const result = await client.callTool({ name: "read_page", arguments: { notebook: "1:Электрические цепи.xopp", page: 2 } });
  assert.equal(output(result).text, "Резистор");
  assert.equal(output(result).pdfPage, 1);
  assert.equal(output(result).imageAvailable, true, JSON.stringify(result.structuredContent));
  assert.equal(result.content[1].mimeType, "image/png");
});

test("MCP renders an authored page natively before it publishes the insertion draft", {
  skip: !process.env.XOURNALPP_TEST_EXECUTABLE, timeout: 45_000,
}, async (t) => {
  const root = await fixture(t);
  const bridge = join(root, "bridge");
  await mkdir(bridge);
  await writeFile(join(bridge, "snapshot.ready"), id + "\n");
  await writeFile(join(bridge, id + ".capture"), ["2", id, "3", "200", "300", "1", "546172676574"].join("\t") + "\n");
  await writeFile(join(bridge, id + ".png"), image);
  const client = new Client({ name: "insert-render-test", version: "1.0.0" });
  t.after(() => client.close());
  await client.connect(new StdioClientTransport({ command: process.execPath, stderr: "pipe", args: [
    "dist/cli.js", "--root", root, "--xournal", process.env.XOURNALPP_TEST_EXECUTABLE, "--bridge-dir", bridge,
  ] }));
  const result = await client.callTool({ name: "prepare_insert_page", arguments: {
    captureId: id, description: "Test page", source: { type: "authored", page: {
      width: 350, height: 450, background: "#fdf9ed",
      layers: [{ name: "Notes", items: [{ type: "text_block", at: [50, 50], text: "Native\ntext" }] }],
    } },
  } });
  assert.equal(output(result).status, "pending");
  assert.equal(output(result).destinationPage, 4);
  assert.equal(result.content[1].mimeType, "image/png");
  assert.match(await readFile(join(bridge, id + ".draft"), "utf8"), /\nlayer\t.+\nlabel\t/);
});
