import { arrow, bold, box, ellipse, heading, layer, line, page, palette as c, path, section, text } from "./layout.mjs";

const domain = { x: 315, y: 386, scale: 115 };
const coord = (x, y) => [domain.x + x * domain.scale, domain.y - y * domain.scale];
const contour = (level) => Array.from({ length: 97 }, (_, index) => {
  const t = index / 96 * 2 * Math.PI;
  return coord(Math.sqrt(level) * Math.cos(t), Math.sqrt(level / 2) * Math.sin(t));
});
const boundary = Array.from({ length: 121 }, (_, index) => {
  const t = index / 120 * 2 * Math.PI;
  return coord(Math.cos(t), Math.sin(t));
});

const levelGrid = [];
for (const n of [-1, -0.5, 0.5, 1]) {
  const [x, y] = coord(n, n);
  levelGrid.push(line(x, 240, x, 533, c.rule, 0.8), line(108, y, 520, y, c.rule, 0.8));
}
const plot = [
  ...levelGrid,
  arrow(103, 386, 524, 386, c.muted, 1.2),
  arrow(315, 538, 315, 234, c.muted, 1.2),
  path(contour(2.35), "#C9B9DB", 1.1),
  path(contour(1.5), "#C9B9DB", 1.1),
  path(contour(1), c.blue, 2.5),
  path(contour(2), c.amber, 2.5),
  path(boundary, c.teal, 3),
  ellipse(...coord(-1, 0), 5.5, 5.5, c.blue),
  ellipse(...coord(1, 0), 5.5, 5.5, c.blue),
  ellipse(...coord(0, 1), 5.5, 5.5, c.amber),
  ellipse(...coord(0, -1), 5.5, 5.5, c.amber),
];
const graphLabels = [
  bold(72, 179, "Линии уровня и ограничение", 21),
  text(72, 208, "Касание определяет экстремальные уровни.", 14, c.muted),
  bold(529, 375, "x", 15, c.muted), bold(326, 228, "y", 15, c.muted),
  text(188, 406, "−1", 13, c.muted), text(427, 406, "1", 13, c.muted),
  text(327, 262, "1", 13, c.muted), text(327, 500, "−1", 13, c.muted),
  line(76, 574, 105, 574, c.teal, 3), text(115, 562, "x² + y² = 1", 15, c.teal),
  line(232, 574, 261, 574, c.blue, 2.5), text(271, 562, "f = 1", 15, c.blue),
  line(374, 574, 403, 574, c.amber, 2.5), text(413, 562, "f = 2", 15, c.amber),
];

const first = page([
  layer("Макет", [box(45, 155, 550, 465), box(614, 155, 341, 465), box(639, 503, 291, 91, c.tealSoft)]),
  layer("Координаты и контуры", plot),
  layer("Конспект и подписи", [
    ...heading("ВЫСШАЯ МАТЕМАТИКА", "Экстремумы с ограничением",
      "Метод Лагранжа на примере квадратичной функции f(x, y) = x² + 2y².", "01 / 02", c.violet),
    ...graphLabels,
    ...section(639, 180, 291, "01  Условие касания", [
      "Ищем экстремумы f при x² + y² = 1.",
      "Положим g = x² + y² − 1.",
      "В точках экстремума ∇f = λ∇g.",
    ], c.violet),
    ...section(639, 304, 291, "02  Уравнения", [
      "2x = 2λx,   4y = 2λy.",
      "При x ≠ 0 получаем λ = 1.",
      "При y ≠ 0 получаем λ = 2.",
      "Поэтому одна координата равна нулю.",
    ], c.violet),
    bold(653, 518, "Ответ", 18, c.teal),
    text(653, 547, "min f = 1 в точках (±1, 0).", 16),
    text(653, 570, "max f = 2 в точках (0, ±1).", 16),
  ]),
]);

const profileX = (i) => 100 + 435 * i / (Math.PI * 2);
const profileY = (v) => 502 - 200 * (v - 1);
const curve = Array.from({ length: 161 }, (_, i) => {
  const t = Math.PI * 2 * i / 160;
  return [profileX(t), profileY(1 + Math.sin(t) ** 2)];
});
const profile = [
  line(100, 302, 535, 302, c.rule), line(100, 402, 535, 402, c.rule),
  arrow(100, 528, 100, 268, c.muted, 1.2), arrow(90, 502, 554, 502, c.muted, 1.2),
  path(curve, c.violet, 3),
];
for (const t of [0, Math.PI / 2, Math.PI, 3 * Math.PI / 2, 2 * Math.PI]) {
  const maximum = Math.abs(Math.sin(t)) > 0.5;
  const x = profileX(t);
  profile.push(ellipse(x, profileY(maximum ? 2 : 1), 6, 6, maximum ? c.amber : c.blue));
}
const second = page([
  layer("Макет", [box(45, 155, 550, 465), box(614, 155, 341, 465), box(639, 506, 291, 84, c.violetSoft)]),
  layer("График и экстремумы", profile),
  layer("Конспект и подписи", [
    ...heading("ВЫСШАЯ МАТЕМАТИКА", "Проверка параметризацией",
      "Та же задача на окружности превращается в задачу одной переменной.", "02 / 02", c.violet),
    bold(72, 179, "Значения вдоль окружности", 21),
    text(72, 209, "h(t) = f(cos t, sin t) = 1 + sin² t", 17, c.violet),
    text(122, 260, "h(t)", 15, c.muted), text(546, 514, "t", 15, c.muted),
    text(79, 292, "2", 14, c.muted), text(79, 493, "1", 14, c.muted),
    ...[[0, "0"], [Math.PI / 2, "π/2"], [Math.PI, "π"], [3 * Math.PI / 2, "3π/2"], [2 * Math.PI, "2π"]]
      .map(([t, label]) => text(profileX(t) - 6, 524, label, 14, c.muted)),
    text(72, 574, "Синие точки – минимумы, янтарные – максимумы.", 14, c.muted),
    ...section(639, 180, 291, "01  Стационарные точки", [
      "На окружности x = cos t, y = sin t.",
      "Производная h′(t) = sin(2t).",
      "Нули возникают при t = kπ/2.",
    ], c.violet),
    ...section(639, 304, 291, "02  Почему ответ глобальный", [
      "Окружность компактна, а f непрерывна.",
      "Функция достигает обоих экстремумов.",
      "Вне нулей h′ вдоль окружности",
      "значение h можно изменить.",
    ], c.violet),
    bold(653, 519, "Когда нужен ∇g ≠ 0", 16, c.violet),
    text(653, 546, "Это условие регулярности ограничения.", 14),
    text(653, 566, "На единичной окружности ∇g ≠ 0.", 14),
  ]),
]);

export const mathematics = { filename: "lagrange-multipliers.xopp", title: "Экстремумы с ограничением", pages: [first, second] };
