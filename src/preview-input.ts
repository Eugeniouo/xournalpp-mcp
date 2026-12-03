import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { gzip } from "node:zlib";
import { SaxesParser } from "saxes";
import { readBounded } from "./files.js";
import type { Library, Notebook } from "./notebooks.js";

const compress = promisify(gzip);
const MAX_BACKGROUND_BYTES = 128 * 1024 * 1024;

function escapeText(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function escapeAttribute(value: string): string {
  return escapeText(value).replaceAll('"', "&quot;")
    .replaceAll("\t", "&#9;").replaceAll("\n", "&#10;").replaceAll("\r", "&#13;");
}

function assetKey(kind: string, domain: string, filename: string): string {
  return JSON.stringify([kind, domain, filename]);
}

export async function stagePreview(
  library: Library, notebook: Notebook, directory: string, signal?: AbortSignal,
): Promise<string> {
  const output = join(directory, "notebook.xopp");
  const files = await library.backgroundFiles(notebook);
  const replacements = new Map<string, string>();
  let remaining = MAX_BACKGROUND_BYTES;
  for (const { kind, domain, filename, path } of files) {
    signal?.throwIfAborted();
    const key = assetKey(kind, domain, filename);
    if (replacements.has(key)) continue;
    const name = "background-" + replacements.size + (kind === "pdf" ? ".pdf" : ".png");
    const bytes = await readBounded(path, remaining);
    remaining -= bytes.length;
    await writeFile(join(directory, name), bytes, { flag: "wx", mode: 0o600 });
    replacements.set(key, name);
  }

  // Rewrite external backgrounds only in the private render copy. Rendering never reopens the saved notebook.
  const parts = ['<?xml version="1.0" encoding="UTF-8"?>'];
  const parser = new SaxesParser();
  parser.on("opentag", ({ name, attributes, isSelfClosing }) => {
    if (name === "background" && (attributes.type === "pdf" || attributes.type === "pixmap") && attributes.filename &&
        attributes.domain !== "clone") {
      const filename = replacements.get(assetKey(attributes.type, attributes.domain ?? "absolute", attributes.filename));
      if (!filename) throw new Error("A notebook background could not be staged safely.");
      attributes.filename = filename;
      attributes.domain = "absolute";
    }
    const fields = Object.entries(attributes).map(([key, value]) => " " + key + '="' + escapeAttribute(value) + '"');
    parts.push("<" + name + fields.join("") + (isSelfClosing ? "/>" : ">"));
  });
  parser.on("text", (value) => parts.push(escapeText(value)));
  parser.on("cdata", (value) => parts.push(escapeText(value)));
  parser.on("closetag", ({ name, isSelfClosing }) => {
    if (!isSelfClosing) parts.push("</" + name + ">");
  });
  parser.write(notebook.xml).close();
  signal?.throwIfAborted();
  await writeFile(output, await compress(parts.join("")), { flag: "wx", mode: 0o600 });
  return output;
}
