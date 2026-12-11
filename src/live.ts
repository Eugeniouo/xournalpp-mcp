import { randomUUID } from "node:crypto";
import { readFileSync, statSync, renameSync, writeFileSync, realpath as fsRealpath } from "node:fs";
import { promisify } from "node:util";
import { mkdir, realpath, rename, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { removeOwnLiveDirectory } from "./live-cleanup.js";
import { Bridge } from "./bridge.js";
import { hasFileCode, readOptionalBounded } from "./files.js";
import { inside } from "./config.js";
import type { Item } from "./drawing.js";

const canonical = process.platform === "win32" ? promisify(fsRealpath.native) : realpath;
// A short renewable liveness deadline protects the editor when its stdio peer dies.
// It has no total session duration; a missed renewal requires fresh consent.
const heartbeatSeconds = 15;
type Session = { directory: string; file: string; root: string; bridge: Bridge; expires?: number;
  aliveUntil?: number; timer?: NodeJS.Timeout; submitted?: string };

const rejected = "Live editing stopped or expired. Request a new grant.";
async function message(path: string, limit: number) {
  return (await readOptionalBounded(path, limit))?.toString("utf8") ?? "";
}

export class LiveEditing {
  private session?: Session;
  private closed = false;
  private busy = false;

  constructor(private readonly directory: string, private readonly roots: string[], private readonly transport?: "stdio") {}

  async exclusive<T>(run: () => Promise<T>) {
    if (this.busy) throw new Error("Another live request is in progress.");
    this.busy = true;
    try { return await run(); } finally { this.busy = false; }
  }

  async request(file: string) {
    if (this.closed) throw new Error(rejected);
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
    if (this.closed) {
      await removeOwnLiveDirectory(directory);
      throw new Error(rejected);
    }
    const expires = this.transport === "stdio" ? undefined : Math.floor(Date.now() / 1000) + 900;
    const session: Session = { directory, file, root, bridge: new Bridge(directory), expires };
    this.session = session;
    const write = (path: string, bytes: string) => writeFile(path, bytes, { flag: "wx", mode: 0o600 });
    try {
      await write(join(directory, "offer"), [expires ?? "on", root, file].join("\n"));
      if (expires === undefined) {
        this.renew(session);
        if (!session.aliveUntil) throw new Error(rejected);
        session.timer = setInterval(() => this.renew(session), 3000);
        session.timer.unref();
      }
      const temporary = join(directory, "invite");
      await write(temporary, token);
      if (this.closed || this.session !== session) throw new Error(rejected);
      await rename(temporary, join(this.directory, "live-invite"));
      if (this.closed || this.session !== session) throw new Error(rejected);
      return { file, expires, next: "In that saved notebook choose Plugin → Xournal++ MCP: Start live editing and approve the named file." };
    } catch (error) {
      if (this.session === session) await this.stop();
      throw error;
    }
  }

  private renew(s: Session) {
    const now = Math.floor(Date.now() / 1000);
    try {
      if (this.closed || this.session !== s || (s.aliveUntil !== undefined && now >= s.aliveUntil)) throw new Error(rejected);
      const state = join(s.directory, "state");
      try {
        if (statSync(state).size !== 6 || readFileSync(state, "utf8") !== "active") throw new Error(rejected);
      } catch (error) {
        if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
      }
      const until = now + heartbeatSeconds;
      const file = join(s.directory, "heartbeat");
      writeFileSync(file + ".tmp", String(until), { mode: 0o600 });
      renameSync(file + ".tmp", file);
      s.aliveUntil = until;
    } catch (error) {
      // A Windows reader may briefly hold the heartbeat or state file open.
      // Retry during the existing liveness window, never after its deadline.
      if (s.aliveUntil && now < s.aliveUntil &&
          ["EBUSY", "EPERM", "EACCES"].some(code => hasFileCode(error, code))) return;
      clearInterval(s.timer);
      s.aliveUntil = 0;
    }
  }

  async stop() {
    const previous = this.session;
    this.session = undefined;
    if (previous) {
      clearInterval(previous.timer);
      await removeOwnLiveDirectory(previous.directory);
    }
  }

  async close() {
    this.closed = true;
    await this.stop();
  }

  private async active() {
    const s = this.session;
    if (this.closed || !s || Date.now() >= (s.expires ?? s.aliveUntil ?? 0) * 1000) throw new Error(rejected);
    if (await canonical(s.root) !== s.root || await canonical(s.file) !== s.file || !inside(s.root, s.file)) throw new Error("The authorized path changed.");
    const status = await message(join(s.directory, "state"), 32);
    if (status !== "active") throw new Error(status === "" ? "Approve Start live editing in the editor first." : rejected);
    return s;
  }

  private async command(operation: string, capture?: string) {
    const s = await this.active();
    const id = randomUUID();
    const expires = Math.min(s.expires ?? Infinity, Math.floor(Date.now() / 1000) + 8);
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
