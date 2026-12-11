import { randomUUID } from "node:crypto";
import { realpath as fsRealpath } from "node:fs";
import { promisify } from "node:util";
import { mkdir, realpath, rename, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { removeOwnLiveDirectory } from "./live-cleanup.js";
import { Bridge } from "./bridge.js";
import { readOptionalBounded } from "./files.js";
import { inside } from "./config.js";
import type { Item } from "./drawing.js";

const canonical = process.platform === "win32" ? promisify(fsRealpath.native) : realpath;
const rejected = "Live editing stopped or expired. Request a new grant.";
async function message(path: string, limit: number) {
  return (await readOptionalBounded(path, limit))?.toString("utf8") ?? "";
}

export class LiveEditing {
  private session?: { directory: string; file: string; root: string; bridge: Bridge; expires: number; submitted?: string };
  private busy = false;

  constructor(private readonly directory: string, private readonly roots: string[], private readonly transport?: "stdio") {}

  async exclusive<T>(run: () => Promise<T>) {
    if (this.busy) throw new Error("Another live request is in progress.");
    this.busy = true;
    try { return await run(); } finally { this.busy = false; }
  }

  async request(file: string) {
    const windowsStdio = process.platform === "win32" && process.arch === "x64" && this.transport === "stdio";
    if ((process.platform !== "linux" && !windowsStdio) || this.roots.length !== 1) {
      throw new Error("Live editing requires Linux or Windows x64 stdio and exactly one configured notebook root.");
    }
    const root = this.roots[0]!;
    if (process.platform === "win32" && (!/^[a-z]:\\/i.test(file) || !/^[a-z]:\\/i.test(this.directory) ||
        /[^\x20-\x7e]/u.test(this.directory) || await canonical(this.directory) !== this.directory)) {
      throw new Error("Windows live editing requires a drive-letter notebook path and a private drive-letter bridge with an ASCII path. Manual sharing remains available.");
    }
    if (await canonical(file) !== file || await canonical(root) !== root || !inside(root, file) || /[\x00-\x1f\x7f]/u.test(root + file) || !(await stat(file)).isFile()) throw new Error("Select a saved notebook in the configured root.");
    await this.stop();
    const token = randomUUID();
    const directory = join(this.directory, "live-" + token);
    await mkdir(directory, { mode: 0o700 });
    const expires = Math.floor(Date.now() / 1000) + 900;
    this.session = { directory, file, root, bridge: new Bridge(directory), expires };
    const write = (path: string, bytes: string) => writeFile(path, bytes, { flag: "wx", mode: 0o600 });
    await write(join(directory, "offer"), [expires, root, file].join("\n"));
    const temporary = join(directory, "invite");
    await write(temporary, token);
    await rename(temporary, join(this.directory, "live-invite"));
    return { file, expires, next: "In that saved notebook choose Plugin → Xournal++ MCP: Start live editing and approve the named file." };
  }

  async stop() {
    const previous = this.session;
    if (previous) await removeOwnLiveDirectory(previous.directory);
    this.session = undefined;
  }

  private async active() {
    const s = this.session;
    if (!s || Date.now() >= s.expires * 1000) throw new Error(rejected);
    if (await canonical(s.root) !== s.root || await canonical(s.file) !== s.file || !inside(s.root, s.file)) throw new Error("The authorized path changed.");
    const status = await message(join(s.directory, "state"), 32);
    if (status !== "active") throw new Error(status === "" ? "Approve Start live editing in the editor first." : rejected);
    return s;
  }

  private async command(operation: string, capture?: string) {
    const s = await this.active();
    const id = randomUUID();
    const expires = Math.min(s.expires, Math.floor(Date.now() / 1000) + 8);
    const path = join(s.directory, "command");
    await writeFile(path + ".tmp", [id, expires, operation].join("\t"), { mode: 0o600 });
    await rename(path + ".tmp", path);
    if (capture) s.submitted = capture;
    // The native edit and its acknowledgement are separate writes. The outcome
    // can survive even when the editor never gets to publish its reply.
    const outcome = async () => capture ? message(join(s.directory, capture + ".outcome"), 256) : "";
    let result: string | undefined;
    let recorded = "";
    try {
      while (Date.now() < expires * 1000) {
        await delay(80);
        const answer = await message(join(s.directory, "reply"), 2048);
        if (answer.startsWith(id + "\t")) result = answer.slice(id.length + 1);
        recorded = await outcome();
        if (recorded || result !== undefined) break;
        if (await message(join(s.directory, "state"), 32) !== "active") {
          if (!capture) throw new Error(rejected);
          break;
        }
      }
    } catch (error) {
      if (!capture) throw error;
      // An unreadable mailbox after submission also leaves the result uncertain.
    }
    if (capture) {
      if (!recorded) recorded = await outcome().catch(() => "");
      if (recorded === "applied\n") return;
      if (recorded === "partial\n") throw new Error("The edit was interrupted. Inspect the page and use Undo for any unwanted changes.");
      if (recorded === "rejected\n") throw new Error("The editor rejected the edit. Read the live page again.");
      const detail = result && result !== "ok" ? " Editor: " + result : "";
      throw new Error("Live edit outcome unknown. Inspect the page and read it again before preparing another edit." + detail);
    }
    if (result === "ok") return;
    if (result) throw new Error(result);
    throw new Error("The editor did not acknowledge the read. Check the live grant and read the page again.");
  }

  async read() {
    const s = await this.active();
    await this.command("read");
    await this.active();
    return s.bridge.snapshot();
  }

  async apply(id: string, description: string, items: Item[]) {
    const s = await this.active();
    if (s.submitted === id) throw new Error("This capture already had a live edit submitted. Inspect the page and read it again.");
    await s.bridge.prepare(id, description, items);
    await this.command("apply:" + id, id);
    return { captureId: id, status: "applied" };
  }
}
