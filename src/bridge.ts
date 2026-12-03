import { randomUUID } from "node:crypto";
import { link, open, readdir, stat, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { drawing, encodeField, preview } from "./drawing.js";
import type { Item } from "./drawing.js";
import type { NativePage } from "./authoring.js";
import { readPng } from "./editor.js";
import { readBounded } from "./files.js";
import { MAX_PAGE_DRAFT_BYTES, serializeInsertion } from "./insert-page.js";

const idPattern = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
export const captureId = z.string().regex(idPattern);
const CAPTURE_AGE = 15 * 60_000;
const DRAFT_LIMIT = 512 * 1024;
const utf8 = new TextDecoder("utf-8", { fatal: true });
const Snapshot = z.strictObject({
  captureId,
  notebook: z.string().min(1).max(512),
  page: z.number().int().min(1).max(2_000),
  width: z.number().min(8).max(100_000),
  height: z.number().min(8).max(100_000),
  saved: z.boolean(),
  insertPageAvailable: z.boolean(),
});
type Snapshot = z.infer<typeof Snapshot>;

function missing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

async function optionalText(file: string, size: number): Promise<string | undefined> {
  try { return utf8.decode(await readBounded(file, size)); }
  catch (error) { if (!missing(error)) throw error; }
}

export class Bridge {
  constructor(readonly path: string) {}

  private async current(): Promise<string | undefined> {
    const filename = join(this.path, "snapshot.ready");
    try {
      const file = await open(filename, "r");
      try {
        const length = (await file.stat()).size;
        const bytes = Buffer.alloc(Math.min(4_096, length));
        const result = await file.read(bytes, 0, bytes.length, length - bytes.length);
        const matches = [...bytes.subarray(0, result.bytesRead).toString("ascii").matchAll(/([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})\n/g)];
        const latest = matches.at(-1)?.[1];
        if (latest) return latest;
      } finally { await file.close(); }
    } catch (error) {
      if (!missing(error)) throw error;
    }
  }

  private async captureInfo(id: string) {
    try { return await stat(join(this.path, id + ".capture")); }
    catch (error) { if (!missing(error)) throw error; }
  }

  private async requireFreshCapture(id: string): Promise<void> {
    if (await this.current() !== id) {
      throw new Error("A different page was shared. Read the latest capture and prepare again.");
    }
    const info = await this.captureInfo(id);
    if (!info?.isFile() || Date.now() - info.mtimeMs > CAPTURE_AGE) {
      throw new Error("The shared page expired. Share the page again in Xournal++.");
    }
  }

  async snapshot(requested?: string): Promise<{ data: Snapshot; image: Buffer }> {
    const id = await this.current();
    if (!id) throw new Error("In Xournal++ choose Plugins → Xournal++ MCP: Share current page, then retry.");
    if (requested && id !== requested) throw new Error("A different page was shared. Read the latest capture and prepare again.");
    await this.requireFreshCapture(id);
    const filename = join(this.path, id + ".capture");
    const fields = utf8.decode(await readBounded(filename, 8_192)).trimEnd().split("\t");
    const [version, captured, page, width, height, saved, hexName] = fields;
    if ((version !== "1" && version !== "2") || captured !== id || fields.length !== 7 ||
        !hexName || !/^(?:[0-9a-f]{2})+$/.test(hexName) || (saved !== "0" && saved !== "1")) {
      throw new Error("Cannot read the shared page. Update the Xournal++ plugin and share again.");
    }
    const data = Snapshot.parse({
      captureId: id, page: Number(page), width: Number(width), height: Number(height),
      notebook: utf8.decode(Buffer.from(hexName, "hex")), saved: saved === "1",
      insertPageAvailable: version === "2",
    });
    const image = await readPng(join(this.path, id + ".png"));
    await this.requireFreshCapture(id);
    return { data, image };
  }

  async prepare(id: string, description: string, items: Item[]) {
    const { data, image } = await this.snapshot(id);
    await this.requirePending(id);
    const normalized = drawing(items, data.width, data.height);
    const rendition = preview(image, data.width, data.height, normalized);
    const field = (value: number) => String(value);
    const records = [
      ["1", id, encodeField(description)].join("\t"),
      ...normalized.strokes.map((stroke) => [
        "stroke", stroke.color.slice(1), field(stroke.width),
        ...stroke.points.flatMap(([x, y]) => [field(x), field(y)]),
      ].join("\t")),
      ...normalized.labels.map((label) => [
        "text", label.color.slice(1), field(label.size),
        field(label.at[0]), field(label.at[1]), encodeField(label.text),
      ].join("\t")),
    ].join("\n") + "\n";
    await this.publish(id, records, DRAFT_LIMIT);
    return { data, rendition, strokes: normalized.strokes.length, labels: normalized.labels.length };
  }

  async prepareInsertion(
    id: string, description: string, page: NativePage, render: () => Promise<Buffer>, signal?: AbortSignal,
  ) {
    const { data } = await this.snapshot(id);
    if (!data.insertPageAvailable) throw new Error("Update the Xournal++ plugin and share the page again to prepare an insertion.");
    await this.requirePending(id);
    const { draft, strokes, labels } = serializeInsertion(id, description, page);
    const rendition = await render();
    signal?.throwIfAborted();
    await this.publish(id, draft, MAX_PAGE_DRAFT_BYTES);
    return { data, rendition, strokes, labels };
  }

  private async requirePending(id: string) {
    const state = await this.status(id);
    if (state !== "not_prepared" && state !== "pending") {
      throw new Error("This capture is no longer available for a draft. Share the page again.");
    }
  }

  private async publish(id: string, records: string, limit: number) {
    if (Buffer.byteLength(records) > limit) throw new Error("The draft exceeds the exchange size limit.");
    const output = join(this.path, id + ".draft");
    const temporary = join(this.path, randomUUID() + ".tmp");
    try {
      await writeFile(temporary, records, { flag: "wx", mode: 0o600 });
      await this.requireFreshCapture(id);
      await this.requirePending(id);
      try { await link(temporary, output); }
      catch (error) {
        if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
        if (await optionalText(output, MAX_PAGE_DRAFT_BYTES) !== records) {
          throw new Error("This capture already has another draft. Share the page again to prepare a replacement.");
        }
      }
    } finally {
      await unlink(temporary).catch((error: unknown) => { if (!missing(error)) throw error; });
    }
  }

  async status(id: string): Promise<string> {
    captureId.parse(id);
    const outcome = await optionalText(join(this.path, id + ".outcome"), 256) ??
      await optionalText(join(this.path, id + ".status"), 256);
    if (outcome) {
      const status = outcome.trim();
      if (!["applying", "applied", "rejected", "partial"].includes(status)) {
        throw new Error("The editor returned an unknown drawing status.");
      }
      return status;
    }
    const info = await this.captureInfo(id);
    const latest = await this.current();
    if (!info?.isFile()) return latest === id ? "expired" : "unknown";
    if (Date.now() - info.mtimeMs > CAPTURE_AGE) return "expired";
    if (latest !== id) return "superseded";
    const draft = await stat(join(this.path, id + ".draft")).catch((error: unknown) => {
      if (!missing(error)) throw error;
    });
    if (draft && (!draft.isFile() || draft.size > MAX_PAGE_DRAFT_BYTES || draft.size === 0)) throw new Error("Invalid draft file.");
    return draft ? "pending" : "not_prepared";
  }

  async prune(): Promise<void> {
    const latest = await this.current();
    for (const entry of await readdir(this.path, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const index = entry.name.indexOf(".");
      if (index < 0) continue;
      const id = entry.name.slice(0, index);
      if (!idPattern.test(id) || ![".capture", ".png", ".draft", ".status", ".outcome", ".tmp", ".verify.png", ".capture.tmp", ".status.tmp", ".outcome.tmp"].includes(entry.name.slice(index))) continue;
      const file = join(this.path, entry.name);
      const metadata = await stat(file).catch(() => undefined);
      const expiry = id === latest ? 24 * 60 * 60_000 : 60 * 60_000;
      if (metadata && Date.now() - metadata.mtimeMs > expiry) {
        await unlink(file).catch((error: unknown) => { if (!missing(error)) throw error; });
      }
    }
  }
}
