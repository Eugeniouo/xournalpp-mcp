import { bold, box, ellipse, heading, layer, line, page, palette as c, path, polygon, text } from "./layout.mjs";

const leaf = {
  wax: "#D7AA60", skin: "#DCE9BE", skinEdge: "#A9BF88", cell: "#8EC17F",
  inner: "#BBDB99", chloroplast: "#337B50", air: "#F6F5DE", bundle: "#E0D7E8",
  xylem: "#8DBAD9", phloem: "#DB9D83", pore: "#284B52",
};

function ring(x, y, rx, ry, edge, body) {
  return [ellipse(x, y, rx, ry, edge), ellipse(x, y, rx - 1.2, ry - 1.2, body)];
}

function roundedCell(x, y, rx, ry, fill, phase = 0) {
  return polygon(Array.from({ length: 30 }, (_, i) => {
    const a = i * 2 * Math.PI / 30;
    const wiggle = 1 + 0.11 * Math.sin(3 * a + phase) + 0.05 * Math.cos(5 * a - phase);
    return [x + Math.cos(a) * rx * wiggle, y + Math.sin(a) * ry * wiggle];
  }), fill);
}

const epidermis = [];
for (let i = 0; i < 13; i++) {
  const x = 76 + 47 * i;
  const top = 253 + 4 * Math.sin(i * 0.64);
  const bottom = 282 + 3 * Math.sin(i * 0.9);
  epidermis.push(polygon([[x, top], [x + 43, top + 1], [x + 44, bottom], [x + 2, bottom + 2]], leaf.skin));
  if (i !== 5) epidermis.push(polygon([[x, 519], [x + 44, 516 + Math.cos(i)], [x + 43, 542], [x + 1, 545]], leaf.skin));
}

const palisade = [];
const granules = [];
for (let i = 0; i < 17; i++) {
  const x = 91 + 35 * i;
  const cy = 329 + 6 * Math.sin(i * 0.81);
  palisade.push(...ring(x, cy, 15.9, 41 - i % 4 * 2, leaf.chloroplast, i % 2 ? leaf.inner : leaf.cell));
  for (const [dx, dy] of [[-6, -22], [6, -11], [-5, 2], [6, 18]]) {
    granules.push(ellipse(x + dx, cy + dy, 3.5, 5, leaf.chloroplast));
  }
}

const spongy = [
  [109, 407, 32, 22], [166, 390, 27, 18], [218, 420, 31, 23], [280, 393, 32, 18],
  [339, 411, 30, 24], [386, 379, 18, 15], [652, 413, 25, 28],
  [116, 470, 28, 23], [170, 446, 22, 21], [209, 491, 30, 18],
  [260, 455, 26, 17], [335, 477, 20, 21], [385, 457, 26, 18],
  [387, 500, 26, 12], [640, 470, 33, 27], [589, 509, 25, 13],
];
const spaces = spongy.flatMap(([x, y, rx, ry], i) => [
  roundedCell(x, y, rx, ry, i % 2 ? "#A6C883" : "#B9D397", i * 0.6),
  ellipse(x + (i % 4) - 2, y - 2, 3.7, 4.5, "#668E58"),
]);
const vascular = [
  ...ring(518, 450, 98, 58, "#947A9D", leaf.bundle),
  ...ring(518, 450, 85, 48, "#D4C7D8", "#F1E8F0"),
  ...[469, 493, 518, 543, 567].flatMap((x, i) =>
    ring(x, 433 - (i === 2 ? 7 : 1), 8 + i % 2 * 3, 12, "#4C82A5", leaf.xylem)),
  ...[462, 478, 494, 510, 526, 542, 558, 574].flatMap((x, i) =>
    ring(x, 471 + Math.sin(i / 7 * Math.PI) * 8, 7, 9, "#B76555", leaf.phloem)),
  ...ring(301, 531, 17, 12, leaf.chloroplast, "#93BF73"),
  ...ring(337, 531, 17, 12, leaf.chloroplast, "#93BF73"),
  ellipse(319, 532, 5.5, 12, leaf.pore),
];

function badge(n, x, y, color) {
  return [ellipse(x, y, 12, 12, color), bold(x - 4, y - 10, String(n), 14, c.white)];
}

const legendRows = [
  ["Кутикула", "Снижает потерю воды.", leaf.wax],
  ["Эпидермис", "Защищает внутренние ткани.", "#708855"],
  ["Палисадный мезофилл", "Много хлоропластов.", leaf.chloroplast],
  ["Губчатый мезофилл", "Воздух в межклетниках.", "#6B8C4A"],
  ["Проводящий пучок", "Ксилема и флоэма.", "#947A9D"],
  ["Устьице", "Управляет газообменом.", c.blue],
];

const first = page([
  layer("Макет", [box(45, 155, 674, 465), box(738, 155, 217, 465), box(76, 244, 612, 301, leaf.air)]),
  layer("Покровные ткани", [
    ...epidermis,
    polygon([[75, 243], [183, 242], [289, 237], [393, 239], [493, 234], [591, 238], [688, 240],
      [688, 247], [591, 245], [493, 241], [393, 246], [289, 245], [183, 250], [75, 251]], leaf.wax),
    line(76, 549, 291, 549, leaf.skinEdge, 2),
    line(350, 549, 687, 549, leaf.skinEdge, 2),
  ]),
  layer("Мезофилл и хлоропласты", [...palisade, ...granules, ...spaces]),
  layer("Проводящий пучок и устьице", vascular),
  layer("Конспект и подписи", [
    ...heading("БОТАНИКА", "Как устроен лист",
      "Поперечный срез листа двудольного растения. Ткани и функции на одной схеме.", "01 / 02", c.teal),
    bold(70, 179, "От верхней поверхности к нижней", 21),
    text(70, 209, "Хлоропласты показаны тёмными точками.", 14, c.muted),
    ...badge(1, 196, 242, leaf.wax), ...badge(2, 93, 270, "#708855"),
    ...badge(3, 165, 324, leaf.chloroplast), ...badge(4, 216, 418, "#6B8C4A"),
    ...badge(5, 518, 450, "#947A9D"), ...badge(6, 319, 570, c.blue),
    bold(758, 179, "Что видно", 20),
    ...legendRows.flatMap(([title, body, color], i) => {
      const y = 222 + i * 63;
      return [
        ...badge(i + 1, 771, y + 8, color),
        bold(792, y - 2, title, 13, c.ink),
        text(792, y + 21, body, 11, c.muted),
        line(758, y + 43, 932, y + 43, c.rule, 0.8),
      ];
    }),
    text(70, 586, "Схема условная, размеры и число клеток не отражают масштаб.", 14, c.muted),
  ]),
]);

function bean(x, y, mirrored, color) {
  const points = [[0, 0], [-30, -21], [-69, -7], [-87, 27], [-86, 63], [-68, 94],
    [-34, 101], [0, 84], [-11, 68], [-30, 68], [-42, 46], [-39, 25], [-23, 11], [-9, 16]];
  const outline = points.flatMap((p1, index) => {
    const p0 = points[(index + points.length - 1) % points.length];
    const p2 = points[(index + 1) % points.length];
    const p3 = points[(index + 2) % points.length];
    return Array.from({ length: 5 }, (_, step) => {
      const t = step / 5;
      const [dx, dy] = p1.map((value, axis) =>
        (2 * value + (-p0[axis] + p2[axis]) * t +
          (2 * p0[axis] - 5 * value + 4 * p2[axis] - p3[axis]) * t ** 2 +
          (-p0[axis] + 3 * value - 3 * p2[axis] + p3[axis]) * t ** 3) / 2);
      return [x + (mirrored ? -dx : dx), y + dy];
    });
  });
  return polygon(outline, color);
}

const stomata = [
  box(81, 238, 381, 237, "#F0F5E7"),
  ...[93, 140, 187, 343, 388, 432].flatMap((x, i) => [
    roundedCell(x, 272 + Math.sin(i) * 9, 17, 18, leaf.skin, i),
    roundedCell(x, 442 - Math.cos(i) * 9, 17, 18, leaf.skin, i + 2),
  ]),
  bean(264, 297, false, leaf.chloroplast), bean(279, 297, true, leaf.chloroplast),
  bean(258, 304, false, leaf.cell), bean(285, 304, true, leaf.cell),
  ...[320, 339, 362, 382].flatMap((y) => [
    ellipse(204, y, 5, 7, leaf.chloroplast), ellipse(344, y, 5, 7, leaf.chloroplast),
  ]),
  line(268, 323, 268, 372, leaf.pore, 2.8),
  line(277, 323, 277, 372, leaf.pore, 2.8),
];

const bundleInset = [
  ...ring(727, 350, 136, 111, "#92749E", "#E3D6E9"),
  ...ring(727, 350, 119, 94, "#C0ABC9", "#F5EEF5"),
  ...[650, 691, 731, 772, 812].flatMap((x, i) =>
    ring(x, 330 - 15 * Math.sin(i / 4 * Math.PI), 13 + 2 * (i % 2), 19, c.blue, leaf.xylem)),
  ...[642, 667, 692, 717, 742, 767, 792, 817].flatMap((x, i) =>
    ring(x, 374 + 13 * Math.sin(i / 7 * Math.PI), 9, 12, c.amber, leaf.phloem)),
  line(624, 350, 831, 350, "#BAA6C2", 1.4),
];

const second = page([
  layer("Макет", [box(45, 155, 443, 465), box(511, 155, 444, 465), box(76, 515, 381, 76, c.tealSoft), box(542, 515, 382, 76, c.blueSoft)]),
  layer("Устьице и обмен газов", stomata),
  layer("Разрез проводящего пучка", bundleInset),
  layer("Конспект и подписи", [
    ...heading("БОТАНИКА", "Газообмен и транспорт",
      "Два увеличенных фрагмента объясняют, как лист получает CO₂ и распределяет ресурсы.", "02 / 02", c.teal),
    bold(70, 179, "Устьице", 23),
    text(70, 211, "Вид со стороны эпидермиса", 15, c.muted),
    text(232, 263, "Устьичная щель", 14, c.muted),
    line(273, 285, 273, 314, c.muted, 1),
    text(203, 422, "Замыкающие клетки", 14, c.muted),
    path([[294, 417], [314, 404], [334, 394]], c.muted, 1),
    bold(89, 483, "CO₂ → в лист", 15, c.blue),
    bold(328, 483, "H₂O → наружу", 15, c.amber),
    bold(88, 525, "Зачем менять ширину щели", 15, c.teal),
    text(88, 551, "Через открытую щель поступает CO₂.", 15),
    text(88, 571, "Сужение помогает снизить потерю воды.", 15),
    bold(536, 179, "Проводящий пучок", 23),
    text(536, 211, "Поперечный разрез жилки", 15, c.muted),
    text(681, 270, "Верх листа", 14, c.blue),
    text(681, 423, "Низ листа", 14, c.amber),
    text(835, 302, "Ксилема", 13, c.blue), line(804, 320, 831, 314, c.blue, 1),
    text(835, 388, "Флоэма", 13, c.amber), line(811, 380, 831, 396, c.amber, 1),
    bold(555, 525, "Что переносит жилка", 15, c.blue),
    text(555, 551, "Ксилема доставляет воду и минеральные ионы.", 14),
    text(555, 571, "Флоэма переносит сахара от источников к потребителям.", 13),
  ]),
]);

export const biology = { filename: "leaf-anatomy.xopp", title: "Лист и газообмен", pages: [first, second] };
