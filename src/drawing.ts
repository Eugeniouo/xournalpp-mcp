import { Resvg } from "@resvg/resvg-js";
import { z } from "zod";

const coordinate = z.number().finite().min(0).max(100_000);
const point = z.tuple([coordinate, coordinate]);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#2355A5");
const width = z.number().finite().min(0.25).max(24).default(1.8);
const paint = { color, width };
const safeText = z.string().min(1).max(160).regex(/^[^\x00-\x1f\x7f<>]+$/u);
export const drawItem = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("line"), from: point, to: point, ...paint }),
  z.strictObject({ type: z.literal("arrow"), from: point, to: point, ...paint }),
  z.strictObject({ type: z.literal("rectangle"), topLeft: point, bottomRight: point, ...paint }),
  z.strictObject({ type: z.literal("ellipse"), topLeft: point, bottomRight: point, ...paint }),
  z.strictObject({ type: z.literal("polyline"), points: z.array(point).min(2).max(256), ...paint }),
  z.strictObject({ type: z.literal("text"), at: point, text: safeText, size: z.number().finite().min(6).max(72).default(14), color }),
]);
type Point = z.infer<typeof point>;
export type Item = z.output<typeof drawItem>;
type Stroke = { points: Point[]; color: string; width: number };
type Label = { at: Point; text: string; size: number; color: string };
export type Drawing = { strokes: Stroke[]; labels: Label[] };

export function encodeField(value: string): string { return Buffer.from(value, "utf8").toString("hex"); }

export function escapeXml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

export function drawing(items: Item[], pageWidth: number, pageHeight: number): Drawing {
  const strokes: Stroke[] = [];
  const labels: Label[] = [];
  for (const item of items) {
    if (item.type === "text") {
      labels.push(item);
      continue;
    }
    const add = (points: Point[]) => strokes.push({ points, color: item.color, width: item.width });
    if (item.type === "polyline") {
      add(item.points);
    } else if (item.type === "line" || item.type === "arrow") {
      add([item.from, item.to]);
      if (item.type === "arrow") {
        const [endX, endY] = item.to;
        const dx = endX - item.from[0];
        const dy = endY - item.from[1];
        const distance = Math.hypot(dx, dy);
        if (distance < 2) throw new Error("An arrow is too short.");
        const length = Math.min(10, distance / 3);
        const offsetX = -length * dx / distance;
        const offsetY = -length * dy / distance;
        add([
          [endX + offsetX - offsetY / 2, endY + offsetY + offsetX / 2],
          item.to,
          [endX + offsetX + offsetY / 2, endY + offsetY - offsetX / 2],
        ]);
      }
    } else if ("topLeft" in item) {
      const [left, top] = item.topLeft;
      const [right, bottom] = item.bottomRight;
      if (right <= left || bottom <= top) throw new Error("A figure must have positive dimensions.");
      if (item.type === "rectangle") {
        add([item.topLeft, [right, top], item.bottomRight, [left, bottom], item.topLeft]);
      } else {
        const rx = (right - left) / 2;
        const ry = (bottom - top) / 2;
        add(Array.from({ length: 49 }, (_, step) => {
          const angle = step * Math.PI / 24;
          return [left + rx * (1 + Math.cos(angle)), top + ry * (1 + Math.sin(angle))];
        }));
      }
    }
  }
  const points = strokes.flatMap((stroke) => stroke.points);
  if (points.length > 6_000) throw new Error("Drawing exceeds the stroke point limit.");
  if ([...points, ...labels.map((label) => label.at)].some(([x, y]) => x < 0 || x > pageWidth || y < 0 || y > pageHeight)) {
    throw new Error("A drawing element is outside the page. Use the page dimensions returned by the capture.");
  }
  return { strokes, labels };
}

export function serializeDrawing(id: string, description: string, value: Drawing): string {
  const records = [
    ["1", id, encodeField(description)],
    ...value.strokes.map(({ color, width, points }) => ["stroke", color.slice(1), width, ...points.flat()]),
    ...value.labels.map(({ color, size, at, text }) => ["text", color.slice(1), size, ...at, encodeField(text)]),
  ];
  return records.map(record => record.join("\t")).join("\n") + "\n";
}

export function preview(image: Buffer, width: number, height: number, value: Drawing): Buffer {
  const strokes = value.strokes.map((stroke) =>
    '<polyline points="' + stroke.points.map((p) => p.join(",")).join(" ") + '" fill="none" stroke="' +
    stroke.color + '" stroke-width="' + stroke.width + '" stroke-linecap="round" stroke-linejoin="round"/>');
  const labels = value.labels.map((label) =>
    '<text x="' + label.at[0] + '" y="' + (label.at[1] + label.size) + '" font-family="sans-serif" font-size="' +
    label.size + '" fill="' + label.color + '">' + escapeXml(label.text) + '</text>');
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height + '">' +
    '<image width="' + width + '" height="' + height + '" href="data:image/png;base64,' + image.toString("base64") + '"/>' +
    strokes.join("") + labels.join("") + '</svg>';
  const scale = Math.min(1_000 / width, 1_400 / height);
  return new Resvg(svg, { fitTo: { mode: "zoom", value: scale } }).render().asPng();
}
