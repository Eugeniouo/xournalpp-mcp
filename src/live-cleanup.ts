import { randomBytes } from "node:crypto";
import { lstat, mkdtemp, readdir, rename, rmdir, unlink } from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";
import { hasFileCode, readBounded } from "./files.js";
import { inside } from "./config.js";

const uuid = "[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}";
const sessionName = new RegExp("^live-" + uuid + "$");
const retiredSession = new RegExp("^retired-live-" + uuid + "-[A-Za-z0-9]{6}$");
const captureFile = new RegExp("^" + uuid + "\\.(?:capture(?:\\.tmp)?|png|draft|status(?:\\.tmp)?|outcome(?:\\.tmp)?|tmp|verify\\.png)$");
const exchangeFiles = new Set(["offer", "claimed", "invite", "state", "state.tmp", "command", "command.tmp", "reply", "reply.tmp", "snapshot.ready", "heartbeat", "heartbeat.tmp"]);

async function expiredGrant(directory: string, name: string, now: number): Promise<boolean> {
  const path = join(directory, name);
  const info = await lstat(path);
  if (!info.isFile() || info.size > 8192) return false;
  const fields = (await readBounded(path, 8192)).toString("utf8").split("\n");
  const [expiry, root, file] = fields;
  if (fields.length !== 3 || !expiry || !root || !file || /[\x00-\x1f\x7f]/u.test(root + file)) return false;
  if (resolve(root) !== root || resolve(file) !== file || file === root || !inside(root, file) || extname(file).toLowerCase() !== ".xopp") return false;
  if (expiry === "on") {
    const heartbeat = join(directory, "heartbeat");
    const info = await lstat(heartbeat);
    if (!info.isFile() || info.size > 11) return false;
    const deadline = (await readBounded(heartbeat, 11)).toString("utf8");
    return /^[1-9][0-9]{0,10}$/.test(deadline) && Number(deadline) * 1000 <= now;
  }
  return /^[1-9][0-9]{0,10}$/.test(expiry) && Number(expiry) * 1000 <= now;
}

async function cleanDirectory(directory: string, expiryCutoff?: number) {
  try {
    if (!(await lstat(directory)).isDirectory()) return;
    const entries = await readdir(directory, { withFileTypes: true });
    const files = entries.filter(entry => entry.isFile() && (exchangeFiles.has(entry.name) || captureFile.test(entry.name)));
    const grant = files.filter(entry => entry.name === "offer" || entry.name === "claimed");
    if (expiryCutoff !== undefined) {
      if (files.length !== entries.length || grant.length !== 1 || !await expiredGrant(directory, grant[0]!.name, expiryCutoff)) return;
    }
    // Keep the grant until all other known files are gone. A later startup can
    // finish pruning after an interruption without inferring ownership from age.
    const ordered = [...files.filter(entry => !grant.includes(entry)), ...grant];
    for (const { name } of ordered) {
      try { await unlink(join(directory, name)); }
      catch (error) { if (!hasFileCode(error, "ENOENT")) throw error; }
    }
    if (files.length === entries.length) await rmdir(directory);
  } catch (error) {
    if (!hasFileCode(error, "ENOENT") && !hasFileCode(error, "ENOTEMPTY") && !hasFileCode(error, "EEXIST")) throw error;
  }
}

export async function removeOwnLiveDirectory(directory: string): Promise<void> {
  const prefix = join(dirname(directory), "retired-" + basename(directory) + "-");
  // Windows can rename a directory only to a destination that does not exist.
  const windows = process.platform === "win32";
  const retired = windows ? prefix + randomBytes(3).toString("hex") : await mkdtemp(prefix);
  try {
    // All editor operations, including a pending offer claim, address the old path.
    await rename(directory, retired);
  } catch (error) {
    if (!windows) await rmdir(retired);
    if (hasFileCode(error, "ENOENT")) return;
    throw error;
  }
  await cleanDirectory(retired);
}

export async function pruneExpiredLiveDirectories(bridge: string): Promise<void> {
  if (process.platform !== "linux" && process.platform !== "win32") return;
  // Allow a handler already in flight to publish its final outcome.
  const cutoff = Date.now() - 60_000;
  for (const entry of await readdir(bridge, { withFileTypes: true })) {
    if (entry.isDirectory() && (sessionName.test(entry.name) || retiredSession.test(entry.name))) {
      try { await cleanDirectory(join(bridge, entry.name), cutoff); }
      catch (error) {
        if (!hasFileCode(error, "EACCES") && !hasFileCode(error, "EPERM")) throw error;
      }
    }
  }
}
