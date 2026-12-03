import { execFile, spawn } from "node:child_process";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, extname, isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import { readBounded } from "./files.js";
import type { Notebook } from "./notebooks.js";

const run = promisify(execFile);
const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
export const IMAGE_LIMIT = 8 * 1024 * 1024;

export async function readPng(filename: string): Promise<Buffer> {
  const bytes = await readBounded(filename, IMAGE_LIMIT);
  if (bytes.length < 33 || !bytes.subarray(0, 8).equals(PNG) || bytes.toString("ascii", 12, 16) !== "IHDR") {
    throw new Error("Xournal++ did not produce a PNG image.");
  }
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  if (width < 1 || height < 1 || width * height > 16_000_000) throw new Error("Page image exceeds the pixel limit.");
  return bytes;
}

export class Editor {
  private rendering = false;
  constructor(readonly binary: string) {}

  async render(notebook: Notebook, page: number, signal?: AbortSignal): Promise<Buffer> {
    if (this.rendering) throw new Error("Another page is rendering. Retry when it finishes.");
    this.rendering = true;
    let directory: string | undefined;
    try {
      directory = await mkdtemp(join(tmpdir(), "xournalpp-mcp-"));
      const dimensions = notebook.pages[page - 1];
      if (!dimensions) throw new Error("Page is outside the notebook.");
      const width = Math.min(1_600, Math.floor(2_200 * dimensions.width / dimensions.height));
      if (width < 32) throw new Error("The page aspect ratio is outside the preview range.");
      const output = join(directory, "page.png");
      try {
        await run(this.binary, [
          "--create-img=" + output, "--export-range=" + page, "--export-png-width=" + width, notebook.file,
        ], {
          cwd: directory, timeout: 30_000, windowsHide: true, signal, maxBuffer: 128 * 1024,
        });
      } catch {
        signal?.throwIfAborted();
        throw new Error("Xournal++ could not render this page. Check the executable and linked assets.");
      }
      const candidates = (await readdir(directory)).filter((entry) => extname(entry).toLowerCase() === ".png");
      if (candidates.length !== 1 || !candidates[0]) throw new Error("Xournal++ did not export exactly one page.");
      return await readPng(join(directory, candidates[0]));
    } finally {
      try {
        if (directory) await rm(directory, { recursive: true, force: true });
      } finally {
        this.rendering = false;
      }
    }
  }

  async open(notebook: Notebook, page: number): Promise<void> {
    await new Promise<void>((ok, fail) => {
      const child = spawn(this.binary, ["--page=" + page, notebook.file], {
        cwd: isAbsolute(this.binary) ? dirname(this.binary) : undefined,
        stdio: "ignore",
        detached: true,
        windowsHide: true,
      });
      child.once("error", () => fail(new Error("Could not launch Xournal++. Check the executable path.")));
      child.once("spawn", () => { child.unref(); ok(); });
    });
  }
}
