import { mkdir, realpath, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, isAbsolute, join, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";

export type Config = {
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

export async function registerBridge(directory: string): Promise<void> {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  // The plugin can read the directory once a client or the installer initializes it.
  await writeFile(join(directory, "protocol-v1"), "xournalpp-mcp\n", { mode: 0o600 });
  await writeFile(join(directory, "protocol-v2"), "xournalpp-mcp\n", { mode: 0o600 });
}
