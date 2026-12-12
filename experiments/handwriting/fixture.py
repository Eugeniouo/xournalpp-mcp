"""Original synthetic pen trajectories. No downloaded handwriting or font outlines for ink."""

import gzip
import random
import xml.etree.ElementTree as ET
from pathlib import Path

# Coordinates are manually specified polylines. PEN/TEN/NET extend the December 7 probe.
GLYPHS = {
    "P": [[(0, 4), (0, 0), (1.4, 0), (2, .5), (2, 1.3), (1.4, 2), (0, 2)]],
    "E": [[(2, 0), (0, 0), (0, 4), (2, 4)], [(0, 2), (1.6, 2)]],
    "N": [[(0, 4), (0, 0), (2, 4), (2, 0)]],
    "T": [[(0, 0), (2, 0)], [(1, 0), (1, 4)]],
    "M": [[(0, 4), (0, 0), (1, 2.2), (2, 0), (2, 4)]],
    "A": [[(0, 4), (1, 0), (2, 4)], [(.5, 2.5), (1.5, 2.5)]],
    "O": [[(1, 0), (1.8, .4), (2, 2), (1.7, 3.5), (1, 4), (.2, 3.5), (0, 2), (.2, .5), (1, 0)]],
    "H": [[(0, 0), (0, 4)], [(2, 0), (2, 4)], [(0, 2), (2, 2)]],
}


def build_fixture(path: Path):
    rng = random.Random(4812)
    document = ET.Element("xournal", creator="Xournal++", fileversion="4")
    ET.SubElement(document, "title").text = "Synthetic mixed notes"

    def stroke(layer, points, color="#121212ff", width=2.5):
        item = ET.SubElement(layer, "stroke", tool="pen", color=color, width=str(width))
        item.text = " ".join(f"{x:.2f} {y:.2f}" for x, y in points)

    def page(typed, tx, ty):
        node = ET.SubElement(document, "page", width="560", height="380")
        ET.SubElement(node, "background", type="solid", color="#ffffffff", style="plain")
        layer = ET.SubElement(node, "layer", name="Mixed note")
        ET.SubElement(layer, "text", font="Sans", size="17", x=str(tx), y=str(ty),
                      color="#151515ff").text = typed
        return layer

    def word(layer, text, x, y, scale=1, slant=0):
        for letter in text:
            letter_y = y + rng.uniform(-1.3, 1.3)
            for path in GLYPHS[letter]:
                stroke(layer, [(x + scale * (9 * u + slant * (4-v) + rng.uniform(-.6, .6)),
                                letter_y + scale * (8 * v + rng.uniform(-.6, .6)))
                               for u, v in path], width=2.5 * scale)
            x += scale * (27 + rng.uniform(-1, 1))

    def arrow(layer, x, y):
        stroke(layer, [(x, y), (x+66, y-5), (x+53, y-16)], "#245c89ff")
        stroke(layer, [(x+66, y-5), (x+53, y+8)], "#245c89ff")

    def formula(layer, x, y):
        stroke(layer, [(x, y), (x+10, y+28), (x+20, y)])
        stroke(layer, [(x+27, y+10), (x+42, y+10)])
        stroke(layer, [(x+27, y+18), (x+42, y+18)])
        stroke(layer, [(x+51, y), (x+65, y)])
        stroke(layer, [(x+58, y), (x+58, y+28)])
        stroke(layer, [(x+51, y+28), (x+65, y+28)])

    a = page("CONTROL ALPHA", 35, 15)
    word(a, "PEN", 35, 72)
    word(a, "NET", 178, 72)
    arrow(a, 290, 93)
    word(a, "TEN", 122, 198, 1.07)
    word(a, "PEN", 275, 198, 1.07)
    formula(a, 401, 205)

    b = page("VOLTAGE INDEX", 232, 30)
    word(b, "NET", 55, 100, .93, 1.2)
    word(b, "MAP", 190, 100, .93, 1.2)
    stroke(b, [(317, 133), (350, 89), (384, 133), (317, 133)], "#245c89ff")
    word(b, "OHM", 85, 246, 1.1)
    word(b, "TEN", 238, 246, 1.1)
    arrow(b, 369, 261)
    formula(b, 410, 176)

    c = page("LEGEND BETA", 58, 22)
    word(c, "MAP", 85, 94, 1.20, 1.8)
    word(c, "PEN", 262, 94, 1.20, 1.8)
    arrow(c, 397, 120)
    # Original continuous, lowercase cursive-like trajectory for "loop".
    # This is a constructed connected script, not a natural pen recording.
    connected = [(0, 29), (9, 17), (17, 0), (15, -3), (9, 6), (5, 29), (14, 29),
                 (23, 11), (31, 10), (36, 21), (31, 30), (22, 27), (23, 14), (35, 12),
                 (43, 12), (49, 10), (57, 15), (58, 25), (50, 30), (42, 25), (43, 14),
                 (60, 15), (69, 10), (64, 47), (62, 48), (68, 19), (76, 10), (86, 14),
                 (86, 24), (79, 29), (70, 27), (93, 20)]
    stroke(c, [(151 + x, 228 + y) for x, y in connected])
    stroke(c, [(350, 272), (350, 208), (350, 272), (449, 272)], "#245c89ff")
    stroke(c, [(365, 253), (384, 244), (403, 258), (432, 218)], "#245c89ff")

    path.write_bytes(gzip.compress(ET.tostring(document, encoding="utf-8", xml_declaration=True), mtime=0))
