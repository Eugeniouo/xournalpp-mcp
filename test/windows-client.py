"""Drive only the synthetic Xournal++ window and its production confirmation dialogs."""
import gzip
import os
from pathlib import Path
import re
import sys
from time import monotonic, sleep
from itertools import groupby
from hashlib import sha256
from xml.etree import ElementTree

import pymupdf
import win32gui
import pytesseract
from pywinauto import Desktop, mouse
from pywinauto.keyboard import send_keys


def words(image):
    data = pytesseract.image_to_data(image.resize((image.width * 2, image.height * 2)),
                                     config="--psm 11", output_type=pytesseract.Output.DICT)
    return [(re.sub("[^a-z0-9]", "", text.lower()), (x + w / 2) / 2, (y + h / 2) / 2)
            for text, x, y, w, h in zip(data["text"], data["left"], data["top"], data["width"], data["height"])
            if text.strip()]


def locate(tokens, phrase):
    needed = phrase.lower().split()
    for i in reversed(range(len(tokens))):
        _, x, y = tokens[i]
        if [word for word, _, _ in tokens[i:i + len(needed)]] == needed:
            return int(x), int(y)
    return None


def click(window, phrase, artifacts, required=None):
    for _ in range(4):
        image = window.capture_as_image()
        tokens = words(image)
        point = locate(tokens, phrase)
        if point and (not required or locate(tokens, required)):
            rect = window.rectangle()
            mouse.click(coords=(rect.left + point[0], rect.top + point[1]))
            sleep(0.5)
            return
        sleep(0.4)
    image.save(artifacts / "editor-checkpoint.png")
    raise RuntimeError(f"Missing {phrase!r} in synthetic window: {[t[0] for t in tokens]}")


def acknowledge(editor, phrase):
    # Both status notifications have a single default OK button. Never use this for the write dialog.
    dialog = Desktop(backend="win32").window(handle=win32gui.GetForegroundWindow())
    assert dialog.process_id() == editor.process_id() and dialog.handle != editor.handle
    assert locate(words(dialog.capture_as_image()), phrase), f"Expected notification: {phrase}"
    send_keys("{ENTER}")
    dialog.wait_not("visible", timeout=5)


def first_page(vault):
    with gzip.open(vault / "Lecture A.xopp") as saved:
        return ElementTree.parse(saved).find("page")


def move_ink(window, vault):
    image = window.capture_as_image().convert("RGB")
    # Find the long dark-red stroke; exclude the red page border and toolbar.
    pixel = image.load()
    for y in range(image.height // 3, image.height - 60, 2):
        xs = (x for x in range(140, image.width) if all(
            abs(channel - target) < 30 for channel, target in zip(pixel[x, y], (208, 32, 32))))
        for _, run in groupby(enumerate(xs), lambda pair: pair[1] - pair[0]):
            points = [x for _, x in run]
            if len(points) >= 100:
                rect = window.rectangle()
                send_keys("^+o")  # Xournal++ Select Object
                mouse.click(coords=(rect.left + points[len(points) // 2], rect.top + y))
                send_keys("{DOWN 3}{ESC}^s", pause=0.15)
                for _ in range(20):
                    page = first_page(vault)
                    strokes = page.findall(".//stroke")
                    if len(strokes) == 1:
                        coords = list(map(float, strokes[0].text.split()))
                        if coords[0::2] == [40, 240] and coords[1] == coords[3] and coords[1] > 120:
                            return
                    sleep(0.2)
                raise AssertionError("The selected native stroke did not move on save")
    raise AssertionError("Missing the synthetic stroke on the editor canvas")


def select_arrow(window, vault):
    def strokes():
        with gzip.open(vault / "Lecture A.xopp") as saved:
            pages = ElementTree.parse(saved).findall("page")
        assert len(pages) == 2
        return [stroke.text for stroke in pages[1].findall("./layer[@name='Tangent']/stroke")]

    before = strokes()
    assert len(before) == 2
    # Locate the long blue shaft at the centre of the synthetic page, below its title.
    image = window.capture_as_image().convert("RGB")
    blue = [(x, y) for y in range(160, image.height - 55) for x in range(200, image.width - 20)
            if all(abs(a - b) < 24 for a, b in zip(image.getpixel((x, y)), (35, 85, 165)))]
    if not blue:
        raise AssertionError("Missing the blue arrow on page 2")
    x = (min(p[0] for p in blue) + max(p[0] for p in blue)) // 2
    ys = [y for px, y in blue if px == x]
    if not ys:
        raise AssertionError("Could not locate the shaft")
    rect = window.rectangle()
    send_keys("^+o")
    mouse.click(coords=(rect.left + x, rect.top + max(ys)))
    send_keys("{DOWN}{ESC}^s", pause=0.2)
    sleep(0.6)
    assert before != strokes(), "Select Object did not move a native arrow stroke"
    send_keys("^z^s", pause=0.2)
    sleep(0.6)
    assert before == strokes(), "Undo did not restore the native arrow"


def check_pdf(action, vault):
    expected = ["Slope A", "Tangent B"] if action == "inserted" else ["Slope A"]
    deadline = monotonic() + 20
    while monotonic() < deadline:
        try:
            with pymupdf.open(vault / "Lecture A.pdf") as pdf:
                labels = [p.get_text().strip() for p in pdf]
                ink = pdf[0].get_drawings()
                if labels == expected and any(d["rect"].y0 > 120 and d["rect"].y0 < 200 for d in ink):
                    digest = sha256(pdf[0].get_pixmap().samples).digest()
                    break
        except (OSError, RuntimeError):
            pass
        sleep(0.4)
    else:
        raise AssertionError(f"Standalone PDF did not contain the moved ink and {expected}")
    native = ElementTree.tostring(first_page(vault))
    baseline = vault.parent / "baseline-page"
    if action == "baseline":
        baseline.write_bytes(digest + native)
    else:
        assert digest + native == baseline.read_bytes(), "First page PDF pixels or native data changed"


def run(action, vault, artifacts):
    if os.environ.get("RUNNER_ENVIRONMENT") != "github-hosted":
        raise RuntimeError("Use only in the disposable hosted test")
    if action in ("baseline", "inserted", "restored"):
        check_pdf(action, vault)
        return
    desktop = Desktop(backend="win32")
    window = desktop.window(title_re=r".*Lecture A.*Xournal\+\+.*")
    window.wait("visible", timeout=30)
    window.set_focus()
    if action == "select-arrow":
        select_arrow(window, vault)
        return
    if action == "close":
        send_keys("%{F4}")
        window.wait_not("visible", timeout=20)
        return
    if action == "reopened":
        image = window.capture_as_image()
        assert locate(words(image), "slope a"), "Reopened editor did not display the original label"
        image.save(artifacts / "xournal-reopened.png")
        return
    if action == "move":
        move_ink(window, vault)
        return
    if action == "undo":
        for _ in range(12):
            send_keys("^z")
            sleep(0.3)
            send_keys("^s")
            sleep(0.6)
            with gzip.open(vault / "Lecture A.xopp") as saved:
                if len(ElementTree.parse(saved).findall("page")) == 1:
                    return
        raise RuntimeError("Native Undo did not restore the original page count")

    # The production GTK menu overlays its owning window. Read the visible labels.
    if action == "share":
        window.capture_as_image().save(artifacts / "xournal-window.png")
    click(window, "plugin", artifacts)
    click(window, "share current page" if action == "share" else "insert prepared page", artifacts)
    # GTK dialogs can have a separate HWND or be transient over the editor.
    foreground = desktop.window(handle=win32gui.GetForegroundWindow())
    if foreground.process_id() != window.process_id():
        raise RuntimeError("Unexpected foreground application")
    if action == "share":
        acknowledge(window, "shared lecture")
    else:
        foreground.capture_as_image().save(artifacts / "insert-confirmation.png")
        click(foreground, "cancel" if action == "cancel" else "insert", artifacts, "page 2")
        if action == "insert":
            acknowledge(window, "page inserted")
            window.set_focus()
            send_keys("^s")


if __name__ == "__main__":
    run(sys.argv[1], Path(sys.argv[2]), Path(sys.argv[3]))
