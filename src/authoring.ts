import { randomUUID } from "node:crypto";
import { link, realpath, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { gzip } from "node:zlib";
import { z } from "zod";
import { drawItem, drawing, escapeXml } from "./drawing.js";
import type { Drawing } from "./drawing.js";
import { readBounded } from "./files.js";
import type { Library } from "./notebooks.js";

const compress = promisify(gzip);
const allowedText = /^[^\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]+$/u;
const printable = z.string().trim().min(1).max(120).regex(allowedText);
const rgb = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const coordinate = z.number().min(0).max(2_400);
const point = z.tuple([coordinate, coordinate]);
const maxFile = 8 * 1024 * 1024;

const authoredItem = z.union([
  drawItem,
  z.strictObject({
    type: z.literal("polygon"), points: z.array(point).min(3).max(256), color: rgb,
    width: z.number().min(0.25).max(24).default(0.5), opacity: z.number().int().min(0).max(255).default(255),
  }),
  z.strictObject({
    type: z.literal("text_block"), at: point,
    text: z.string().min(1).max(3_000).regex(allowedText),
    font: z.string().trim().min(1).max(80).regex(/^[^\x00-\x1f\x7f<>]+$/u).default("Sans"),
    size: z.number().min(6).max(72).default(14), color: rgb.default("#24354A"),
  }),
]);

export const notebookInput = z.strictObject({
  root: z.number().int().positive().default(1),
  filename: z.string().min(6).max(120).regex(/^[^.\s][^\\/:*?"<>|\x00-\x1f]*\.xopp$/iu)
    .refine((value) => !/^(?:con|conin\$|conout\$|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:[ .]|$)/iu.test(value), "Use a portable notebook filename."),
  title: printable,
  pages: z.array(z.strictObject({
    width: z.number().min(72).max(2_400).default(595.28),
    height: z.number().min(72).max(2_400).default(841.89),
    background: rgb.default("#FFFFFF"),
    layers: z.array(z.strictObject({
      name: printable,
      items: z.array(authoredItem).max(180),
    })).min(1).max(8),
  })).min(1).max(12),
});

type NotebookInput = z.output<typeof notebookInput>;

function number(value: number): string {
  return String(Math.round(value * 10_000) / 10_000);
}

function strokeXml(stroke: Drawing["strokes"][number], opacity?: number): string {
  const points = stroke.points.map(([x, y]) => number(x) + " " + number(y)).join(" ");
  const fill = opacity === undefined ? "" : ' fill="' + opacity + '"';
  return '<stroke tool="pen" color="' + stroke.color + 'ff" width="' + number(stroke.width) + '"' + fill + '>' +
    points + "</stroke>";
}

function textXml(label: Drawing["labels"][number], font: string): string {
  return '<text font="' + escapeXml(font) + '" size="' + number(label.size) +
    '" x="' + number(label.at[0]) + '" y="' + number(label.at[1]) + '" color="' + label.color +
    'ff">' + escapeXml(label.text) + "</text>";
}

async function encode(input: NotebookInput): Promise<Buffer> {
  let pointCount = 0;
  let itemCount = 0;
  const pages = input.pages.map((page) => {
    const layers = page.layers.map((layer) => {
      const items = layer.items.map((item) => {
        if (++itemCount > 2_000) throw new Error("The notebook exceeds the total element limit.");
        if (item.type === "text_block") {
          if (item.at[0] >= page.width || item.at[1] >= page.height) {
            throw new Error("A notebook text block starts outside its page.");
          }
          return textXml(item, item.font);
        }
        if (item.type === "polygon") {
          const first = item.points[0];
          if (!first) throw new Error("A polygon needs points.");
          const points = [...item.points, first];
          if (points.some(([x, y]) => x > page.width || y > page.height)) {
            throw new Error("A notebook polygon extends outside its page.");
          }
          pointCount += points.length;
          return strokeXml({ points, width: item.width, color: item.color }, item.opacity);
        }
        const normalized = drawing([item], page.width, page.height);
        pointCount += normalized.strokes.reduce((sum, stroke) => sum + stroke.points.length, 0);
        return normalized.strokes.map((stroke) => strokeXml(stroke))
          .concat(normalized.labels.map((label) => textXml(label, "Sans"))).join("");
      });
      return '<layer name="' + escapeXml(layer.name) + '">' + items.join("\n") + "</layer>";
    });
    return '<page width="' + number(page.width) + '" height="' + number(page.height) +
      '"><background type="solid" color="' + page.background + 'ff" style="plain"/>' +
      layers.join("\n") + "</page>";
  });
  if (pointCount > 100_000) throw new Error("The notebook exceeds the total point limit.");
  const xml = '<?xml version="1.0" encoding="UTF-8"?>\n<xournal creator="Xournal++ MCP" fileversion="4"><title>' +
    escapeXml(input.title) + "</title>\n" + pages.join("\n") + "\n</xournal>\n";
  const file = await compress(xml);
  if (file.length > maxFile) throw new Error("The generated notebook is too large.");
  return file;
}

function hasCode(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}

export async function createNotebook(library: Library, input: NotebookInput, signal?: AbortSignal) {
  const root = library.roots[input.root - 1];
  if (!root) throw new Error("Choose a configured notebook root. Root numbering starts at 1.");
  if (await realpath(root) !== root) throw new Error("The configured notebook folder has changed.");
  const data = await encode(input);
  signal?.throwIfAborted();
  const target = join(root, input.filename);
  const temporary = join(root, ".xournalpp-mcp-" + randomUUID() + ".tmp");
  let status = "created";
  try {
    await writeFile(temporary, data, { flag: "wx", mode: 0o600 });
    signal?.throwIfAborted();
    try { await link(temporary, target); }
    catch (error) {
      if (!hasCode(error, "EEXIST")) throw error;
      const existing = await library.notebook(input.root + ":" + input.filename)
        .then((notebook) => readBounded(notebook.file, maxFile)).catch(() => undefined);
      if (!existing?.equals(data)) {
        throw new Error("A file with this name already exists. Choose a new notebook filename.");
      }
      status = "already_exists";
    }
  } finally {
    await unlink(temporary).catch((error: unknown) => { if (!hasCode(error, "ENOENT")) throw error; });
  }
  return { notebook: input.root + ":" + input.filename, title: input.title, pages: input.pages.length, status };
}
