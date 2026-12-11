import { mkdir, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { z } from "zod";
import { Bridge, captureId } from "./bridge.js";
import { defaultBridge } from "./config.js";
import { drawItem } from "./drawing.js";
import { readBounded } from "./files.js";

const response = z.strictObject({
  version: z.literal(1), captureId,
  items: z.array(drawItem.refine(item => item.type === "text" || item.type === "line")).min(1).max(32),
});
const freshFile = { flag: "wx", mode: 0o600 };
const usage = "Usage: node dist/handoff.js init | export <existing scratch folder> | import <exported capture folder> <response.json>";

async function main(args: string[]) {
  const [command, directory, reply] = args;
  const bridge = new Bridge(resolve(process.env.XOURNALPP_MCP_BRIDGE || defaultBridge()));
  if (command === "init" && args.length === 1) {
    await mkdir(bridge.path, { recursive: true, mode: 0o700 });
    for (const name of ["protocol-v1", "protocol-v2"]) {
      const path = join(bridge.path, name);
      try { await writeFile(path, "xournalpp-mcp\n", freshFile); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST" ||
            (await readBounded(path, 32)).toString() !== "xournalpp-mcp\n") throw error;
      }
    }
    console.log("In Xournal++ choose Plugins → Xournal++ MCP: Share current page.");
    return;
  }
  if (command === "export" && directory && args.length === 2) {
    const { data, image } = await bridge.snapshot();
    if (!data.saved) throw new Error("Save the notebook and share the saved page before exporting.");
    if (await bridge.status(data.captureId) !== "not_prepared") throw new Error("Share a fresh page before exporting.");
    const folder = resolve(directory, data.captureId);
    const example = JSON.stringify({ version: 1, captureId: data.captureId, items: [
      { type: "text", at: [2, 2], text: "Example" }, { type: "line", from: [2, 4], to: [6, 4] },
    ] });
    const prompt = `Use the attached page image and my request to propose editable annotations. Return only one JSON object, without Markdown. Use the exact version and captureId below. Page dimensions are ${data.width} × ${data.height} points, measured from the top left. Use 1–32 text or line items with the fields shown. Use plain text labels (1–160 characters), no markup, links, file references or commands. Example format:\n${example}\n`;
    await mkdir(folder, { mode: 0o700 });
    await writeFile(join(folder, "page.png"), image, freshFile);
    await writeFile(join(folder, "prompt.txt"), prompt, freshFile);
    console.log(folder);
    return;
  }
  if (command === "import" && directory && reply && args.length === 3) {
    const id = captureId.parse(basename(resolve(directory)));
    const value = response.safeParse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await readBounded(reply, 32 * 1024))));
    if (!value.success) throw new Error("Expected a version 1 response with 1–32 native text or line items.");
    if (value.data.captureId !== id) throw new Error("Response belongs to a different capture.");
    const { data, image } = await bridge.snapshot(id);
    if (!data.saved) throw new Error("Share the saved page before preparing annotations.");
    if (!(await readBounded(join(directory, "page.png"), image.length)).equals(image)) {
      throw new Error("The exported page image differs from the current capture.");
    }
    const { rendition } = await bridge.prepare(id, "Browser chat annotations", value.data.items);
    const path = resolve(directory, "preview.png");
    try { await writeFile(path, rendition, freshFile); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST" ||
          !(await readBounded(path, rendition.length)).equals(rendition)) {
        throw new Error("Draft prepared, but preview could not be written. Check the capture folder and retry the same response.");
      }
    }
    console.log(`Inspect ${path}, then choose Apply in Xournal++ to review and confirm.`);
    return;
  }
  throw new Error(usage);
}
main(process.argv.slice(2)).catch(error => {
  console.error(error instanceof SyntaxError ? "Invalid response JSON." : error.message);
  process.exitCode = 1;
});
