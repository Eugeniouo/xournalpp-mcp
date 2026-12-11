"""Operate the synthetic Xournal++ windows by process, including their GTK dialogs."""
import os
from pathlib import Path
import re
import sys
import time

from PIL import ImageGrab
import pytesseract
import win32clipboard
import win32con
import win32gui
from pywinauto import Desktop, mouse
from pywinauto.keyboard import send_keys

desktop = Desktop(backend='win32')


def window_for(pid):
    windows = [w for w in desktop.windows(process=int(pid)) if 'Xournal++' in w.window_text()]
    assert len(windows) == 1, [w.window_text() for w in windows]
    return windows[0]


def click(window, phrase):
    for _ in range(4):
        image = ImageGrab.grab(include_layered_windows=True)
        foreground = desktop.window(handle=win32gui.GetForegroundWindow())
        if foreground.process_id() != window.process_id():
            window.set_focus()
            time.sleep(.4)
            continue
        data = pytesseract.image_to_data(image.resize((image.width*2, image.height*2)),
                                        config='--psm 11', output_type=pytesseract.Output.DICT)
        tokens = [(re.sub('[^a-z0-9]', '', s.lower()), i) for i, s in enumerate(data['text']) if s.strip()]
        words = phrase.lower().split()
        for j in range(len(tokens)-len(words), -1, -1):
            if [word for word, _ in tokens[j:j+len(words)]] == words:
                i = tokens[j][1]
                point = ((2*data['left'][i]+data['width'][i])//4, (2*data['top'][i]+data['height'][i])//4)
                hit = desktop.window(handle=win32gui.WindowFromPoint(point))
                if hit.process_id() != window.process_id():
                    continue
                mouse.click(coords=point)
                time.sleep(.45)
                return
        time.sleep(.4)
    image.save('live-checkpoint.png')
    raise RuntimeError(f'{phrase} absent in {window.window_text()}, foreground {foreground.window_text()}')


def main(pid, *labels):
    assert os.environ.get('RUNNER_ENVIRONMENT') == 'github-hosted'
    if pid == 'identify':
        window = desktop.window(title_re='.*' + re.escape(labels[0]) + r' - Xournal\+\+.*')
        window.wait('visible', timeout=30)
        print(window.process_id())
        return
    window = window_for(pid)
    window.set_focus()
    time.sleep(.5)
    if labels == ('File', 'Save'):
        send_keys('^s')
    elif labels == ('Edit', 'Undo: Insert elements'):
        send_keys('^z')
    elif labels == ('Navigation', 'Next Page'):
        send_keys('^{PGDN}')
    elif labels == ('Navigation', 'Previous Page'):
        send_keys('^{PGUP}')
    elif labels == ('File', 'New'):
        # Switch the owner to a separate saved notebook as well as testing the
        # other process showing B.xopp. The new document shares A's basename.
        send_keys('^o')
        time.sleep(.6)
        send_keys('^l')
        time.sleep(.4)
        win32clipboard.OpenClipboard()
        try:
            win32clipboard.EmptyClipboard()
            win32clipboard.SetClipboardText(str(Path(os.environ['LIVE_TEST_NOTES'])/'other'/'A.xopp'), win32con.CF_UNICODETEXT)
        finally:
            win32clipboard.CloseClipboard()
        send_keys('^a^v{ENTER}')
        time.sleep(1)
        for _ in range(50):
            if win32gui.GetForegroundWindow() == window.handle and 'A.xopp' in window_for(pid).window_text():
                return
            time.sleep(.2)
        raise AssertionError('Owner did not return from Open')
    else:
        assert labels[0] == 'Plugin'
        click(window, 'plugin')
        click(window, labels[1].removeprefix('Xournal++ MCP: '))
        if len(labels) == 3:
            dialog = desktop.window(handle=win32gui.GetForegroundWindow())
            assert dialog.process_id() == int(pid)
            click(dialog, labels[2])


if __name__ == '__main__':
    main(*sys.argv[1:])
