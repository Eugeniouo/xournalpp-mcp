"""Drive only the synthetic Xournal++ acceptance window on the CI X11 display."""
import sys
import time
import pyatspi

def children(node):
    for child in node:
        if child is not None:
            yield child
            yield from children(child)

def click(label):
    deadline = time.monotonic() + 25
    observed = []
    while time.monotonic() < deadline:
        observed = []
        for app in pyatspi.Registry.getDesktop(0):
            if "xournal" not in app.name.lower():
                continue
            for node in children(app):
                if node.name:
                    observed.append(node.name)
                if node.name == label and node.getState().contains(pyatspi.STATE_SHOWING) and node.getState().contains(pyatspi.STATE_SENSITIVE):
                    if node.queryAction().doAction(0):
                        return
        time.sleep(0.2)
    raise RuntimeError(f"Missing editor control {label!r}. Visible application tree: {observed[:160]}")

for label in sys.argv[1:]:
    click(label)
