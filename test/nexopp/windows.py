"""Compare public notebooks in the native editor on a disposable Windows desktop."""
import gzip
import hashlib
import os
from pathlib import Path
import platform
import shutil
import subprocess
import sys
import time
import xml.etree.ElementTree as ET

from check_save import verify
from PIL import Image, ImageChops
from pywinauto import Desktop
from pywinauto.keyboard import send_keys
import win32clipboard
import win32api


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def compare(a, b):
    assert a.size == b.size
    return sum(any(pixel) for pixel in ImageChops.difference(a, b).getdata())


def open_page(exe, path, page):
    subprocess.Popen([exe, '--page=' + str(page), path])
    window = Desktop(backend='win32').window(title_re=r'.*' + path.stem + r'.*Xournal\+\+.*')
    window.wait('visible', timeout=40)
    window.set_focus()
    window.maximize()
    win32api.SetCursorPos((2, 2))
    time.sleep(2)
    return window


def save_as(window, target):
    assert not target.exists()
    window.set_focus()
    send_keys('^+s')
    time.sleep(1)
    send_keys('^l')
    time.sleep(0.4)
    win32clipboard.OpenClipboard()
    try:
        win32clipboard.EmptyClipboard()
        win32clipboard.SetClipboardText(str(target))
    finally:
        win32clipboard.CloseClipboard()
    send_keys('^a^v{ENTER}', pause=0.2)
    for _ in range(80):
        if target.is_file():
            try:
                with gzip.open(target) as f:
                    ET.parse(f)
                return
            except (OSError, EOFError, ET.ParseError):
                pass
        time.sleep(0.25)
    raise RuntimeError('Save As did not produce ' + str(target))


def main():
    if os.getenv('RUNNER_ENVIRONMENT') != 'github-hosted':
        raise RuntimeError('Requires a disposable hosted Windows desktop')
    exe, saved, out = map(lambda s: Path(s).resolve(), sys.argv[1:])
    out.mkdir(parents=True)
    work = Path(os.environ['RUNNER_TEMP']) / 'public-notes'
    work.mkdir()
    refs = {}
    print(platform.platform(), flush=True)
    subprocess.run([exe, '--version'], check=True)
    for name, count in [('energy', 1), ('circuits', 2)]:
        sources = [Path('examples') / (name + '.xopp'), saved / (name + '.xopp')]
        hashes = [digest(p) for p in sources]
        expected = {'energy': '88e432b2b916e006d43bbc67d62a974d345258c388abe846d69cf2c0bdd9a49c',
                    'circuits': '962f39e5b5f5e23533ffadb70e0f77c42b9c61a7a7494236083013992ca9dbbe'}
        assert hashes[0] == expected[name]
        for label, source in zip(('original', 'android'), sources):
            stem = name + '-' + label
            path = work / (stem + '.xopp')
            shutil.copyfile(source, path)
            for page in range(1, count + 1):
                ident = f'{stem}-{page}'
                target = out / (ident + '-export.png')
                subprocess.run([exe, '--create-img=' + str(target), '--export-range=' + str(page),
                                '--export-png-width=1555', path], check=True, timeout=60)
                native = Image.open(target).convert('RGB')
                window = open_page(exe, path, page)
                screen = window.capture_as_image().convert('RGB')
                screen.save(out / (ident + '-window.png'))
                w, h = screen.size
                assert w >= 800 and h >= 550
                canvas = screen.crop((w // 4, 180, w * 3 // 4, h - 70))
                assert len(canvas.getcolors(canvas.width * canvas.height)) > 10, ident
                key = (name, page)
                if label == 'original':
                    refs[key] = native, canvas
                else:
                    pixels = [compare(expected, actual) for expected, actual in zip(refs[key], (native, canvas))]
                    print(ident, 'export', native.size, 'canvas', canvas.size, 'changed', pixels, flush=True)
                    assert pixels == [0, 0], ident
                if page == count:
                    written = out / (stem + '-windows.xopp')
                    save_as(window, written)
                    verify(source, written)
                send_keys('%{F4}')
                window.wait_not('visible', timeout=20)
                time.sleep(1)
            assert digest(path) == digest(source)
        assert hashes == [digest(p) for p in sources]
    for i in (0, 1):
        assert compare(refs['circuits', 1][i], refs['circuits', 2][i]) > 0, 'Circuits pages indistinguishable'


if __name__ == '__main__':
    main()
