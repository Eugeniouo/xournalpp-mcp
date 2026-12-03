import { open, readdir, realpath, stat } from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";
import { SaxesParser } from "saxes";
import { inside } from "./config.js";
import { readBounded } from "./files.js";

const decompress = promisify(gunzip);
const MAX_ARCHIVE = 48 * 1024 * 1024;
const MAX_XML = 96 * 1024 * 1024;
const MAX_NOTEBOOKS = 2_000;
const MAX_ENTRIES = 20_000;
const MAX_PAGES = 2_000;
const MAX_TEXT = 1_000_000;

type Asset = { kind: "pdf" | "pixmap"; domain: string; filename: string };
type Page = { number: number; width: number; height: number; text: string; pdfPage?: number };
export type Notebook = { file: string; reference: string; xml: string; pages: Page[]; assets: Asset[] };
type Entry = { file: string; reference: string };
type SearchResult = { notebook: string; page?: number; excerpt?: string; match: "filename" | "typed_text" };

function positiveNumber(value: string | undefined): number {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0 || number > 100_000) {
    throw new Error("Notebook contains an invalid page dimension.");
  }
  return number;
}

export async function decodeNotebook(file: string, reference: string): Promise<Notebook> {
  const source = await readBounded(file, MAX_ARCHIVE);
  if (source[0] !== 0x1f || source[1] !== 0x8b) {
    throw new Error("Unsupported notebook container. Save the notebook as a standard gzip .xopp.");
  }
  const xml = new TextDecoder("utf-8", { fatal: true }).decode(await decompress(source, { maxOutputLength: MAX_XML }));
  const pages: Page[] = [];
  const assets: Asset[] = [];
  const state: string[] = [];
  let page: Page | undefined;
  let textBudget = MAX_TEXT;
  let root = "";
  const parser = new SaxesParser();
  parser.on("doctype", () => { throw new Error("XML declarations with a DTD are unsupported."); });
  parser.on("opentag", ({ name, attributes }) => {
    const parent = state.at(-1);
    state.push(name);
    if (state.length > 32) throw new Error("Notebook XML exceeds the nesting limit.");
    if (state.length === 1) root = name;
    if (name === "page" && parent === "xournal") {
      if (pages.length >= MAX_PAGES) throw new Error("Notebook exceeds the page limit.");
      page = { number: pages.length + 1, width: positiveNumber(attributes.width), height: positiveNumber(attributes.height), text: "" };
    }
    if (name === "background" && parent === "page" && page) {
      const kind = attributes.type;
      if (kind === "pixmap" && attributes.domain === "clone") {
        const target = Number(attributes.filename);
        if (!attributes.filename || !/^\d+$/.test(attributes.filename) ||
            !Number.isSafeInteger(target) || target >= page.number) {
          throw new Error("Notebook contains an invalid cloned background.");
        }
      }
      if (kind === "pdf" && attributes.pageno) {
        const n = Number(attributes.pageno);
        if (Number.isSafeInteger(n) && n > 0) page.pdfPage = n;
      }
      if ((kind === "pdf" || kind === "pixmap") && attributes.filename) {
        assets.push({ kind, domain: attributes.domain ?? "absolute", filename: attributes.filename });
      }
    }
  });
  function addText(value: string): void {
    if (page && state.at(-1) === "text" && textBudget > 0) {
      page.text += value.slice(0, textBudget);
      textBudget -= value.length;
    }
  }
  parser.on("text", addText);
  parser.on("cdata", addText);
  parser.on("closetag", ({ name }) => {
    if (page && name === "text" && textBudget > 0) page.text += "\n";
    if (name === "page" && page) {
      page.text = page.text.trim();
      pages.push(page);
      page = undefined;
    }
    state.pop();
  });
  parser.write(xml).close();
  if (root !== "xournal" || pages.length === 0) throw new Error("The file contains no Xournal++ pages.");
  return { file, reference, xml, pages, assets };
}

export class Library {
  constructor(readonly roots: string[]) {}

  private async entry(reference: string): Promise<Entry> {
    const parsed = /^(\d+):(.+)$/.exec(reference);
    const root = parsed ? this.roots[Number(parsed[1]) - 1] : undefined;
    const name = parsed?.[2];
    if (!root || !name || isAbsolute(name) || extname(name).toLowerCase() !== ".xopp") {
      throw new Error("Use a notebook reference returned by search_notebooks.");
    }
    if (!inside(root, resolve(root, name))) throw new Error("Notebook is outside its configured root.");
    const file = await realpath(resolve(root, name));
    if (!inside(root, file)) throw new Error("Notebook resolves outside its configured root.");
    return { file, reference };
  }

  async notebook(reference: string): Promise<Notebook> {
    const entry = await this.entry(reference);
    return decodeNotebook(entry.file, entry.reference);
  }

  async backgroundFiles(notebook: Notebook): Promise<Array<Asset & { path: string }>> {
    const files: Array<Asset & { path: string }> = [];
    for (const asset of notebook.assets) {
      if (asset.kind === "pixmap" && asset.domain === "clone" && /^\d+$/.test(asset.filename)) continue;
      let candidate: string;
      if (asset.domain === "absolute") {
        if (/^[a-z]+:\/\//i.test(asset.filename)) throw new Error("Remote notebook assets are unsupported.");
        candidate = resolve(dirname(notebook.file), asset.filename);
      } else if (asset.domain === "attach" && asset.kind === "pdf" && asset.filename === "bg.pdf") {
        candidate = notebook.file + "." + asset.filename;
      } else if (asset.domain === "attach" && asset.kind === "pixmap" && /^bg_\d+\.png$/.test(asset.filename)) {
        candidate = notebook.file + "." + asset.filename;
      } else {
        throw new Error("Notebook uses an unsupported background reference.");
      }
      if (!this.roots.some((root) => inside(root, candidate))) {
        throw new Error("A notebook background is outside the configured folders.");
      }
      const checked = await realpath(candidate).catch(() => undefined);
      if (!checked) throw new Error("A notebook background is missing. Restore its linked asset.");
      if (!this.roots.some((root) => inside(root, checked))) {
        throw new Error("A notebook background is outside the configured folders.");
      }
      const descriptor = await open(checked, "r");
      try {
        const metadata = await descriptor.stat();
        if (!metadata.isFile() || metadata.size > 128 * 1024 * 1024) {
          throw new Error("A notebook background exceeds the supported file limit.");
        }
      } finally { await descriptor.close(); }
      files.push({ ...asset, path: checked });
    }
    return files;
  }

  async search(query: string, limit: number, signal?: AbortSignal) {
    if (!this.roots.length) throw new Error("Configure at least one absolute notebook folder with --root.");
    const needle = query.normalize("NFKC").toLocaleLowerCase().trim();
    const result: SearchResult[] = [];
    let scanned = 0;
    let inaccessible = 0;
    let traversed = 0;
    for (const [index, root] of this.roots.entries()) {
      const pending = [root];
      while (pending.length && result.length < limit && scanned < MAX_NOTEBOOKS && traversed < MAX_ENTRIES) {
        signal?.throwIfAborted();
        const directory = pending.pop()!;
        const entries = await readdir(directory, { withFileTypes: true }).catch(() => {
          inaccessible++;
          return [];
        });
        entries.sort((a, b) => a.name.localeCompare(b.name));
        for (const entry of entries) {
          signal?.throwIfAborted();
          if (++traversed > MAX_ENTRIES || result.length >= limit || scanned >= MAX_NOTEBOOKS) break;
          if (entry.name.startsWith(".") || entry.isSymbolicLink()) continue;
          const file = join(directory, entry.name);
          if (entry.isDirectory()) {
            pending.push(file);
            continue;
          }
          if (!entry.isFile() || extname(entry.name).toLowerCase() !== ".xopp") continue;
          scanned++;
          const reference = String(index + 1) + ":" + relative(root, file).replaceAll("\\", "/");
          try {
            if ((await stat(file)).size > MAX_ARCHIVE) {
              inaccessible++;
              continue;
            }
            const notebook = await this.notebook(reference);
            if (basename(file).normalize("NFKC").toLocaleLowerCase().includes(needle)) {
              result.push({ notebook: reference, match: "filename" });
            }
            for (const page of notebook.pages) {
              if (result.length >= limit) break;
              const pos = page.text.normalize("NFKC").toLocaleLowerCase().indexOf(needle);
              if (pos >= 0) {
                const start = Math.max(0, pos - 60);
                result.push({ notebook: reference, page: page.number, excerpt: page.text.slice(start, pos + needle.length + 100), match: "typed_text" });
              }
            }
          } catch {
            inaccessible++;
          }
        }
      }
    }
    return { matches: result, notebooksScanned: scanned, notebooksSkipped: inaccessible,
      limited: result.length >= limit || scanned >= MAX_NOTEBOOKS || traversed >= MAX_ENTRIES,
      coverage: "Filenames and typed Xournal++ text. Read returned page images for handwriting and PDF backgrounds." };
  }
}
