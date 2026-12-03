import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { once } from "node:events";

const expected = ["create_notebook", "prepare_drawing", "prepare_insert_page"];
const executable = process.platform === "win32" ? "codex.exe" : "codex";
const child = spawn(executable, ["app-server"], { windowsHide: true, stdio: ["pipe", "pipe", "inherit"] });
const lines = createInterface({ input: child.stdout });
const requests = new Map();
let sequence = 0;

function send(message) {
  child.stdin.write(JSON.stringify(message) + "\n");
}

function request(method, params) {
  const id = ++sequence;
  return new Promise((resolve, reject) => {
    requests.set(id, { resolve, reject });
    send({ id, method, params });
  });
}

lines.on("line", (line) => {
  const { id, result, error } = JSON.parse(line);
  const pending = requests.get(id);
  if (!pending) return;
  requests.delete(id);
  if (error) pending.reject(new Error(error.message));
  else pending.resolve(result);
});

async function check() {
  await request("initialize", { clientInfo: { name: "xournalpp-tool-check", version: "1.0.0" } });
  send({ method: "initialized" });
  let cursor;
  do {
    const result = await request("mcpServerStatus/list", cursor ? { cursor } : {});
    const server = result.data.find(({ name }) => name === "xournalpp");
    if (server) {
      const tools = server.tools;
      for (const name of expected) {
        const hint = tools[name]?.annotations?.readOnlyHint;
        process.stdout.write(name + (hint === false ? " available (write)\n" : " missing or incorrectly annotated\n"));
        if (hint !== false) process.exitCode = 1;
      }
      return;
    }
    cursor = result.nextCursor;
  } while (cursor);
  throw new Error("Codex did not discover the xournalpp MCP server. Check `codex mcp get xournalpp`.");
}

const timeout = setTimeout(() => child.kill(), 30_000);
try {
  await Promise.race([
    check(), once(child, "exit").then(([code]) => { throw new Error("Codex app-server exited before discovery (" + code + ")."); }),
  ]);
} catch (error) {
  process.stderr.write((error instanceof Error ? error.message : String(error)) + "\n");
  process.exitCode = 1;
} finally {
  clearTimeout(timeout);
  lines.close();
  child.kill();
}
