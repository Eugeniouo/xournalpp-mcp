import { randomUUID } from "node:crypto";
import { link, lstat, mkdir, realpath, stat, unlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, isAbsolute, join, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { hasFileCode, readBounded } from "./files.js";

type Config = {
  roots: string[];
  bridge: string;
  xournal: string;
};

export function inside(root: string, filename: string): boolean {
  const path = relative(root, filename);
  return path !== ".." && !path.startsWith(".." + sep) && !isAbsolute(path);
}

export function defaultBridge(): string {
  const state = process.platform === "win32"
    ? process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local")
    : process.env.XDG_STATE_HOME || join(homedir(), ".local", "state");
  return join(state, "xournalpp-mcp");
}

export async function configuration(argv: string[]): Promise<Config> {
  const { values } = parseArgs({
    args: argv,
    options: {
      root: { type: "string", multiple: true },
      xournal: { type: "string" },
      "bridge-dir": { type: "string" },
    },
  });
  const configuredRoots = values.root ?? (process.env.XOURNALPP_MCP_ROOTS || "").split(delimiter).filter(Boolean);
  const roots = [...new Set(await Promise.all(configuredRoots.map(async (entry) => {
    if (!isAbsolute(entry)) throw new Error("Notebook roots must be absolute directories.");
    const root = await realpath(entry);
    if (!(await stat(root)).isDirectory()) throw new Error("A notebook root is not a directory.");
    return root;
  })))];
  const bridge = resolve(values["bridge-dir"] ?? process.env.XOURNALPP_MCP_BRIDGE ?? defaultBridge());
  return {
    roots,
    bridge,
    xournal: values.xournal ?? process.env.XOURNALPP_EXECUTABLE ?? "xournalpp",
  };
}

const marker = "xournalpp-mcp\n";

async function existingMarker(directory: string, name: string): Promise<boolean> {
  const path = join(directory, name);
  let info;
  try { info = await lstat(path); }
  catch (error) {
    if (hasFileCode(error, "ENOENT")) return false;
    throw error;
  }
  if (!info.isFile() || info.size !== marker.length || !(await readBounded(path, marker.length)).equals(Buffer.from(marker))) {
    throw new Error(`Conflicting bridge marker ${name}. Inspect the existing bridge or select a new directory.`);
  }
  return true;
}

export async function registerBridge(directory: string): Promise<void> {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const missing: string[] = [];
  for (const name of ["protocol-v1", "protocol-v2"]) {
    if (!await existingMarker(directory, name)) missing.push(name);
  }
  for (const name of missing) {
    const temporary = join(directory, randomUUID() + ".tmp");
    await writeFile(temporary, marker, { flag: "wx", mode: 0o600 });
    try {
      await link(temporary, join(directory, name));
    } catch (error) {
      if (!hasFileCode(error, "EEXIST") || !await existingMarker(directory, name)) throw error;
    } finally {
      await unlink(temporary);
    }
  }
}
