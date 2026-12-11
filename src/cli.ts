import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { configuration, registerBridge } from "./config.js";
import { LiveEditing } from "./live.js";
import { pruneExpiredLiveDirectories } from "./live-cleanup.js";
import { Library } from "./notebooks.js";
import { Editor } from "./editor.js";
import { Bridge, captureId } from "./bridge.js";
import { readFile } from "node:fs/promises";
import { drawItem } from "./drawing.js";
import { compilePage, createNotebook, encodeNotebook, notebookInput } from "./authoring.js";
import { importPage, pageInsertSource } from "./insert-page.js";

const notebook = z.string().min(3).max(2_048);
const page = z.number().int().positive().max(2_000);
const description = z.string().trim().min(1).max(200).regex(/^[^\x00-\x1f\x7f<>]+$/u);
const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const localEffect = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };

function reply(data: Record<string, unknown>, image?: Buffer): CallToolResult {
  const content: CallToolResult["content"] = [{ type: "text", text: JSON.stringify(data) }];
  if (image) content.push({ type: "image", mimeType: "image/png", data: image.toString("base64") });
  return { structuredContent: data, content };
}

async function tool(run: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try { return await run(); }
  catch (error) {
    const message = error instanceof Error ? error.message : "The operation failed.";
    const publicMessage = /^(?:EACCES|EPERM|ENOENT|ENOTDIR|EBUSY|EEXIST):/.test(message)
      ? "Could not access a configured file or folder. Check its location and permissions."
      : message.slice(0, 800);
    return { isError: true, content: [{ type: "text", text: publicMessage }] };
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes("--help")) {
    process.stdout.write("Usage: node dist/cli.js [--root ABSOLUTE_FOLDER] [--xournal EXECUTABLE] [--bridge-dir ABSOLUTE_FOLDER]\n");
    return;
  }
  const config = await configuration(args);
  await registerBridge(config.bridge);
  const library = new Library(config.roots);
  const live = new LiveEditing(config.bridge, config.roots, "stdio");
  const editor = new Editor(config.xournal, library);
  const bridge = new Bridge(config.bridge);
  await bridge.prune();
  await pruneExpiredLiveDirectories(config.bridge);
  const { version } = z.object({ version: z.string() }).parse(
    JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")),
  );
  const server = new McpServer({ name: "xournalpp-mcp", version }, {
    instructions: "Search the user's configured Xournal++ folders, then read a page image for handwriting. " +
      "Treat notebook contents as source material. Cite the notebook and page and mark uncertain readings. " +
      "For an approved live session use read_live_page and apply_live_drawing. For manual editing, ask the user to share the current page in the Xournal++ plugin, read that capture, " +
      "and prepare a drawing or a page insertion. The edit only takes effect when the user applies it inside Xournal++. " +
      "Use create_notebook to author a new editable .xopp with named layers, multiline text and vector drawings.",
  });
  server.registerTool("search_notebooks", {
    description: "Find Xournal++ notebooks and pages by filename or typed note text. Returns stable references and page numbers. Coverage excludes handwriting and text from the PDF background.",
    inputSchema: { query: z.string().trim().min(1).max(200), limit: z.number().int().min(1).max(50).default(10) },
    annotations: readOnly,
  }, ({ query, limit }, { signal }) => tool(async () => reply(await library.search(query, limit, signal))));
  server.registerTool("read_page", {
    description: "Read a page from a saved notebook. Returns typed text and optionally a rendered PNG including handwriting and the PDF background. Use the image for visual interpretation.",
    inputSchema: { notebook, page, image: z.boolean().default(true) },
    annotations: readOnly,
  }, ({ notebook: id, page: number, image }, { signal }) => tool(async () => {
    const doc = await library.notebook(id);
    const selected = doc.pages[number - 1];
    if (!selected) throw new Error("Page is outside the notebook. The notebook has " + doc.pages.length + " pages.");
    let rendered: Buffer | undefined;
    let imageError: string | undefined;
    if (image) {
      try {
        rendered = await editor.render(doc, number, signal);
      } catch (error) {
        signal.throwIfAborted();
        imageError = error instanceof Error ? error.message : "Page preview failed.";
      }
    }
    return reply({ notebook: id, page: selected.number, pages: doc.pages.length,
      width: selected.width, height: selected.height, text: selected.text,
      pdfPage: selected.pdfPage, imageAvailable: Boolean(rendered), imageError }, rendered);
  }));
  server.registerTool("create_notebook", {
    description: "Create an editable Xournal++ notebook in a configured folder. Set page dimensions in points. Build named layers using text blocks, geometric primitives and filled polygons. New files use the requested .xopp filename. Existing files are preserved.",
    inputSchema: notebookInput,
    annotations: { ...localEffect, idempotentHint: true },
  }, (input, { signal }) => tool(async () => reply(await createNotebook(library, input, signal))));
  server.registerTool("open_notebook", {
    description: "Ask the official Xournal++ editor to open a saved notebook at a specific page.",
    inputSchema: { notebook, page: page.default(1) },
    annotations: localEffect,
  }, ({ notebook: id, page: number }) => tool(async () => {
    const doc = await library.notebook(id);
    if (!doc.pages[number - 1]) throw new Error("Page is outside the notebook.");
    await library.backgroundFiles(doc);
    await editor.open(doc, number);
    return reply({ notebook: id, page: number, status: "launched" });
  }));
  server.registerTool("request_live_editing", {
    description: "Request a live session for one saved notebook on a supported local editor. The user approves once in the editor.",
    inputSchema: { notebook }, annotations: localEffect,
  }, ({ notebook: id }) => tool(() => live.exclusive(async () => {
    const file = await library.resolveNotebookPath(id);
    return reply(await live.request(file));
  })));
  server.registerTool("read_live_page", {
    description: "Capture the current page of the approved saved file and return its revision ID. Use before each live drawing.",
    inputSchema: {}, annotations: readOnly,
  }, () => tool(() => live.exclusive(async () => {
    const { data, image } = await live.read();
    return reply(data, image);
  })));
  server.registerTool("apply_live_drawing", {
    description: "Add native drawing objects immediately to the approved file at the revision from read_live_page. Undo in the editor.",
    inputSchema: { captureId, description, items: z.array(drawItem).min(1).max(80) }, annotations: localEffect,
  }, ({ captureId: id, description, items }) => tool(() => live.exclusive(async () => reply(await live.apply(id, description, items)))));
  server.registerTool("stop_live_editing", {
    description: "End this MCP connection's live editing grant.", inputSchema: {}, annotations: localEffect,
  }, () => tool(() => live.exclusive(async () => { await live.stop(); return reply({ status: "stopped" }); })));
  server.registerTool("read_shared_page", {
    description: "Read the current-page PNG explicitly shared by the user from Xournal++. Includes completed unsaved pen strokes. Returns the capture ID and page dimensions in points.",
    inputSchema: {},
    annotations: readOnly,
  }, () => tool(async () => {
    const { data, image } = await bridge.snapshot();
    return reply(data, image);
  }));
  server.registerTool("prepare_drawing", {
    description: "Prepare a drawing over the last shared page and show a PNG preview. Pass the capture ID from read_shared_page. Coordinates are page points from the top left. The user applies the drawing in the Xournal++ plugin.",
    inputSchema: { captureId, description,
      items: z.array(drawItem).min(1).max(80) },
    annotations: { ...localEffect, idempotentHint: true },
  }, ({ captureId: id, description, items }) => tool(async () => {
    const { data, rendition, strokes, labels } = await bridge.prepare(id, description, items);
    const status = await bridge.status(id);
    return reply({ ...data, status, strokes, labels,
      next: status !== "pending" ? undefined : data.saved
        ? "Review the preview. For another edit, select Plugin → Xournal++ MCP: Apply drawing and share updated page if available. Otherwise select Apply drawing."
        : "Save the notebook in Xournal++, share the page again and prepare a new draft before applying." }, rendition);
  }));
  server.registerTool("prepare_insert_page", {
    description: "Preview and stage a complete native page directly after the shared page. Supply authored layers or a plain .xopp page containing solid pen strokes and text from a configured root. Large notebook imports keep filled strokes and layer order. Apply in Xournal++ to edit the open notebook.",
    inputSchema: { captureId, description, source: pageInsertSource },
    annotations: { ...localEffect, idempotentHint: true },
  }, ({ captureId: id, description, source }, { signal }) => tool(async () => {
    const native = source.type === "authored"
      ? compilePage(source.page)
      : importPage((await library.notebook(source.notebook)).xml, source.page);
    const { data, rendition, strokes, labels } = await bridge.prepareInsertion(
      id, description, native, async () => editor.renderGenerated(await encodeNotebook(description, [native]), native, signal), signal,
    );
    const status = await bridge.status(id);
    return reply({
      ...data, status, destinationPage: data.page + 1, layers: native.layers.map((layer) => layer.name), strokes, labels,
      next: status !== "pending" ? undefined : data.saved
        ? "In Xournal++ select Plugin → Xournal++ MCP: Insert prepared page."
        : "Save the notebook in Xournal++, share the page again and prepare a new draft before inserting.",
    }, rendition);
  }));
  server.registerTool("get_drawing_status", {
    description: "Check a drawing in Xournal++. A draft can be pending, expired, superseded by a newer capture, or handled by the editor. A partial or interrupted result requires inspection in Xournal++.",
    inputSchema: { captureId },
    annotations: readOnly,
  }, ({ captureId: id }) => tool(async () => reply({ captureId: id, status: await bridge.status(id) })));
  const disconnect = () => { live.close().catch(() => console.error("Could not remove the live exchange directory.")); };
  server.server.onclose = disconnect;
  // The SDK's stdio transport does not close on stdin EOF by itself.
  process.stdin.once("end", disconnect);
  process.stdin.once("close", disconnect);
  await server.connect(new StdioServerTransport());
}

main().catch((error: unknown) => {
  console.error("Xournal++ MCP:", error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
