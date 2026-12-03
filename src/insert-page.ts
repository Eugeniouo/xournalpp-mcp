import { SaxesParser } from "saxes";
import { z } from "zod";
import { authoredPageInput } from "./authoring.js";
import type { NativeItem, NativePage } from "./authoring.js";
import { encodeField } from "./drawing.js";

export const pageInsertSource = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("authored"), page: authoredPageInput }),
  z.strictObject({
    type: z.literal("notebook"), notebook: z.string().min(3).max(2_048),
    page: z.number().int().min(1).max(2_000).default(1),
  }),
]);

const MAX_LAYERS = 24;
const MAX_ITEMS = 6_000;
const MAX_POINTS = 200_000;
const MAX_STROKE = 4_096;
export const MAX_PAGE_DRAFT_BYTES = 4 * 1024 * 1024;
const control = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/u;
const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

function bounded(value: string | undefined, min: number, max: number): number {
  const n = value && decimal.test(value) ? Number(value) : NaN;
  if (!Number.isFinite(n) || n < min || n > max) throw new Error("The source page has an unsupported size or coordinate.");
  return n;
}

function coordinate(value: string | undefined, edge: number): number {
  // The editor and exporters can round the page size and the path separately.
  return Math.max(0, Math.min(edge, bounded(value, -0.001, edge + 0.001)));
}

function rgb(value: string | undefined): string {
  if (!value || !/^#[0-9a-f]{6}(?:ff)?$/i.test(value)) {
    throw new Error("Page insertion supports opaque RGB element colors. Use fill opacity for translucent fills.");
  }
  return value.slice(0, 7).toLowerCase();
}

function name(value: string, max = 120): string {
  if (!value.trim() || value.length > max || /[\r\n\t]/u.test(value) || control.test(value)) {
    throw new Error("Unsupported layer name or font.");
  }
  return value;
}

/** Import the editable subset that the installed Lua API can reproduce. */
export function importPage(xml: string, requested: number): NativePage {
  let index = 0;
  const path: string[] = [];
  let page: NativePage | undefined;
  let background = false;
  let layer: NativePage["layers"][number] | undefined;
  let element: { kind: string; attrs: Record<string, string>; content: string } | undefined;
  let points = 0;
  let items = 0;
  const parser = new SaxesParser();
  parser.on("doctype", () => { throw new Error("XML declarations with a DTD are unsupported."); });
  parser.on("opentag", ({ name: tag, attributes: attrs }) => {
    const parent = path.at(-1);
    path.push(tag);
    if (parent === "xournal" && tag === "page" && ++index === requested) {
      page = { width: bounded(attrs.width, 72, 2_400), height: bounded(attrs.height, 72, 2_400), background: "#ffffff", layers: [] };
      return;
    }
    if (index !== requested || !page || path[1] !== "page" || path.length < 3) return;
    if (path.length === 3 && tag === "background" && !background) {
      if (attrs.type !== "solid" || attrs.style !== "plain") {
        throw new Error("The source page must have a plain, solid background. Linked PDF and image pages are unsupported.");
      }
      page.background = rgb(attrs.color);
      background = true;
    } else if (path.length === 3 && tag === "layer") {
      if (page.layers.length >= MAX_LAYERS) throw new Error("The source page exceeds the layer limit.");
      layer = { name: name(attrs.name || "Layer " + (page.layers.length + 1)), groups: [] };
      page.layers.push(layer);
    } else if (path.length === 4 && layer && (tag === "stroke" || tag === "text")) {
      if (++items > MAX_ITEMS) throw new Error("The source page exceeds the element limit.");
      element = { kind: tag, attrs, content: "" };
    } else {
      throw new Error("Unsupported source page element: " + tag + ". Supported elements are pen strokes and text.");
    }
  });
  const content = (value: string) => {
    if (!element) return;
    element.content += value;
    if (element.content.length > 250_000) throw new Error("A source page element is too large.");
  };
  parser.on("text", content);
  parser.on("cdata", content);
  parser.on("closetag", ({ name: tag }) => {
    path.pop();
    if (tag === "layer") layer = undefined;
    if (!page || !layer || !element || path.length !== 3) return;
    const { kind, attrs, content } = element;
    element = undefined;
    const color = rgb(attrs.color);
    if (kind === "text") {
      if (!content || content.length > 3_000 || control.test(content) || attrs.wrapWidth || attrs.angle || attrs.ts || attrs.fn) {
        throw new Error("Unsupported source text. Use unrotated text without a fixed wrap width or an audio link.");
      }
      layer.groups.push([{
        type: "text", at: [coordinate(attrs.x, page.width), coordinate(attrs.y, page.height)],
        color, text: content, font: name(attrs.font || "Sans", 80), size: bounded(attrs.size, 1, 200),
      }]);
      return;
    }
    if (attrs.tool !== "pen" || (attrs.style && attrs.style !== "plain" && attrs.style !== "solid") ||
        (attrs.capStyle && attrs.capStyle !== "round") || attrs.ts || attrs.fn) {
      throw new Error("Unsupported source stroke. Use solid, round-ended pen strokes without audio links.");
    }
    const [baseWidth, ...pressure] = attrs.width?.trim().split(/\s+/u) ?? [];
    const width = bounded(baseWidth, 0.0001, 100);
    const values = content.trim().split(/\s+/u);
    const count = values.length / 2;
    points += count;
    if (!Number.isInteger(count) || count < 2 || count > MAX_STROKE || points > MAX_POINTS) {
      throw new Error("The source page exceeds the stroke point limit or contains an invalid stroke.");
    }
    const item: NativeItem = { type: "stroke", color, width, points: [] };
    for (let i = 0; i < values.length; i += 2) {
      item.points.push([coordinate(values[i], page.width), coordinate(values[i + 1], page.height)]);
    }
    if (pressure.length) {
      if (pressure.length !== count - 1) throw new Error("Invalid pressure values in the source stroke.");
      item.pressure = pressure.map((value) => bounded(value, 0.0001, 100));
    }
    if (attrs.pressures !== undefined) throw new Error("Use native Xournal++ pressure values stored in the width field.");
    if (attrs.fill !== undefined) {
      const fill = bounded(attrs.fill, -1, 255);
      if (!Number.isInteger(fill)) throw new Error("Invalid source fill opacity.");
      if (fill >= 0) item.fill = fill;
    }
    layer.groups.push([item]);
  });
  parser.write(xml).close();
  if (!page || !background || !page.layers.length) throw new Error("The source page has no supported background or layers.");
  return page;
}

export function serializeInsertion(id: string, description: string, page: NativePage) {
  const records: string[][] = [
    ["2", id, encodeField(description), String(page.width), String(page.height), page.background.slice(1)],
  ];
  let strokes = 0;
  let points = 0;
  let labels = 0;
  for (const layer of page.layers) {
    records.push(["layer", encodeField(name(layer.name))]);
    for (const item of layer.groups.flat()) {
      if (item.type === "stroke") {
        strokes++;
        points += item.points.length;
        if (points > MAX_POINTS || strokes + labels > MAX_ITEMS) throw new Error("The page exceeds the insertion budget.");
        records.push(["ink", item.color.slice(1), String(item.width), String(item.fill ?? -1), item.pressure?.join(" ") ?? "",
          ...item.points.flatMap(([x, y]) => [String(x), String(y)])]);
      } else {
        labels++;
        if (strokes + labels > MAX_ITEMS || control.test(item.text)) throw new Error("The page exceeds the insertion budget or has invalid text.");
        records.push(["label", item.color.slice(1), String(item.size), ...item.at.map(String),
          encodeField(name(item.font, 80)), encodeField(item.text)]);
      }
    }
  }
  const draft = records.map((row) => row.join("\t")).join("\n") + "\n";
  if (Buffer.byteLength(draft) > MAX_PAGE_DRAFT_BYTES) throw new Error("The page draft exceeds 4 MiB.");
  return { draft, strokes, labels };
}
