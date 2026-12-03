import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { Resvg } from "@resvg/resvg-js";

export const id = "b4d32240-451c-4227-8924-a1fde3ae80da";
export const image = new Resvg('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="200" height="300" fill="white"/></svg>').render().asPng();

export function document(pages) {
  return '<?xml version="1.0" standalone="no"?>\n<xournal creator="Xournal++" fileversion="4"><title>Notebook</title>' +
    pages.map(({ text = "", background = '<background type="solid" color="#ffffffff" style="plain"/>' }) =>
      '<page width="595.275591" height="841.889764">' + background + '<layer>' +
      '<stroke tool="pen" color="#23467eff" width="2">90 175 125 200 155 176</stroke>' +
      '<text font="Sans" size="16" x="75" y="90" color="#000000ff">' + text + "</text></layer></page>").join("") +
    "</xournal>";
}

export function notebook(filename, pages) { return writeFile(filename, gzipSync(document(pages))); }

export async function fixture(t) {
  const home = await mkdtemp(join(tmpdir(), "xopp-mcp-test-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  return await realpath(home);
}
