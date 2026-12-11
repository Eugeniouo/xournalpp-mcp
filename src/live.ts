import { randomUUID } from "node:crypto";
import { mkdir, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { Bridge } from "./bridge.js";
import { readBounded } from "./files.js";
import { inside } from "./config.js";
import type { Item } from "./drawing.js";

const rejected = "Live editing stopped or expired. Request a new grant.";
async function message(path: string, limit: number) {
  try { return (await readBounded(path, limit)).toString("utf8"); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw error;
  }
}

export class LiveEditing {
  private session?: { directory: string; file: string; root: string; bridge: Bridge; expires: number };
  private busy = false;

  constructor(private readonly directory: string, private readonly roots: string[]) {}

  async exclusive<T>(run: () => Promise<T>) {
    if (this.busy) throw new Error("Another live request is in progress.");
    this.busy = true;
    try { return await run(); } finally { this.busy = false; }
  }

  async request(file: string) {
    if (process.platform !== "linux" || this.roots.length !== 1) throw new Error("Live editing requires Linux and exactly one configured notebook root.");
    const root = this.roots[0]!;
    if (await realpath(file) !== file || await realpath(root) !== root || !inside(root, file) || /[\x00-\x1f\x7f]/u.test(root + file) || !(await stat(file)).isFile()) throw new Error("Select a saved notebook in the configured root.");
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
    this.session = undefined;
    if (previous) await rm(previous.directory, { recursive: true, force: true });
  }

  private async active() {
    const s = this.session;
    if (!s || Date.now() >= s.expires * 1000) throw new Error(rejected);
    if (await realpath(s.root) !== s.root || await realpath(s.file) !== s.file || !inside(s.root, s.file)) throw new Error("The authorized path changed.");
    const status = await message(join(s.directory, "state"), 32);
    if (status !== "active") throw new Error(status === "" ? "Approve Start live editing in the editor first." : rejected);
    return s;
  }

  private async command(operation: string) {
    const s = await this.active();
    const id = randomUUID();
    const expires = Math.min(s.expires, Math.floor(Date.now() / 1000) + 8);
    const path = join(s.directory, "command");
    await writeFile(path + ".tmp", [id, expires, operation].join("\t"), { mode: 0o600 });
    await rename(path + ".tmp", path);
    while (Date.now() < expires * 1000) {
      await delay(80);
      const answer = await message(join(s.directory, "reply"), 2048);
      if (answer.startsWith(id + "\t")) {
        const result = answer.slice(id.length + 1);
        if (result !== "ok") throw new Error(result);
        return;
      }
    }
    throw new Error("Editor did not acknowledge the request. Inspect the page before retrying.");
  }

  async read() {
    const s = await this.active();
    await this.command("read");
    await this.active();
    return s.bridge.snapshot();
  }

  async apply(id: string, description: string, items: Item[]) {
    const s = await this.active();
    await s.bridge.prepare(id, description, items);
    await this.command("apply:" + id);
    return { captureId: id, status: await s.bridge.status(id) };
  }
}
