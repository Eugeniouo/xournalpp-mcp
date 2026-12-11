"""Inspect the real Xournal++ window on the disposable Windows runner."""
import os
from pathlib import Path
import sys

from pywinauto import Desktop
from pywinauto.findwindows import ElementNotFoundError
from pywinauto.timings import TimeoutError


def main():
    if os.environ.get("RUNNER_ENVIRONMENT") != "github-hosted":
        raise RuntimeError("Use only in the synthetic hosted Windows test")
    window = Desktop(backend="win32").window(title_re=r".*Lecture A.*Xournal\+\+.*")
    try:
        window.wait("visible", timeout=30)
    except (ElementNotFoundError, TimeoutError):
        print("Editor interaction unverified: no visible synthetic notebook window.")
        return
    window.set_focus()
    image = window.capture_as_image()
    if not image or not any(r > 150 and g < 80 and b < 80 for r, g, b in image.convert("RGB").getdata()):
        print("Editor interaction unverified: native window did not show the synthetic red ink.")
        return
    image.save(Path(sys.argv[1]) / "xournal-window.png")
    print("Observed the synthetic notebook in the native Xournal++ window.")


if __name__ == "__main__":
    main()
