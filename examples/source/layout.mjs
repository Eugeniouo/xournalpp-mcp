export const W = 1000;
export const H = 690;
export const palette = {
  paper: "#F2F0EA", white: "#FFFFFF", ink: "#192838", muted: "#526273", rule: "#DFE2DD",
  violet: "#6544AF", violetSoft: "#F1EAF9", teal: "#18776D", tealSoft: "#DBF1EA",
  amber: "#A34E2A", amberSoft: "#F8E4D5", blue: "#246E97", blueSoft: "#DEEEF7",
};

export const line = (x1, y1, x2, y2, color = palette.rule, width = 1) =>
  ({ type: "line", from: [x1, y1], to: [x2, y2], color, width });
export const arrow = (x1, y1, x2, y2, color = palette.teal, width = 2) =>
  ({ type: "arrow", from: [x1, y1], to: [x2, y2], color, width });
export const path = (points, color = palette.ink, width = 1.5) =>
  ({ type: "polyline", points, color, width });
export const polygon = (points, color) => ({ type: "polygon", points, color });
export const box = (x, y, w, h, color = palette.white) =>
  polygon([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], color);
export const ellipse = (x, y, rx, ry, color) =>
  polygon(Array.from({ length: 32 }, (_, index) => {
    const angle = index / 32 * Math.PI * 2;
    return [x + rx * Math.cos(angle), y + ry * Math.sin(angle)];
  }), color);
export const text = (x, y, value, size = 17, color = palette.ink, font = "Arial") =>
  ({ type: "text_block", at: [x, y], text: value, size, color, font });
export const bold = (x, y, value, size = 18, color = palette.ink) =>
  text(x, y, value, size, color, "Arial Bold");

export const layer = (name, items) => ({ name, items });
export const page = (layers) => ({ width: W, height: H, background: palette.paper, layers });

export function heading(topic, title, subtitle, index, accent) {
  return [
    box(0, 0, W, 7, accent),
    bold(45, 30, topic, 14, accent),
    text(42, 57, title, 40, palette.ink, "Georgia Bold"),
    text(45, 113, subtitle, 17, palette.muted),
    line(45, 646, 955, 646),
    text(45, 655, "XOURNAL++ MCP  /  УЧЕБНЫЙ КОНСПЕКТ", 12, palette.muted),
    bold(892, 654, index, 13, accent),
  ];
}

export function section(x, y, width, title, body, accent = palette.teal) {
  return [
    bold(x, y, title, 16, accent),
    ...body.map((value, index) => text(x, y + 26 + index * 23, value, 15, palette.ink)),
    line(x, y + 22 + body.length * 23 + 8, x + width, y + 22 + body.length * 23 + 8),
  ];
}
