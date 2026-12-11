"""Drive only the selected synthetic Xournal++ instance on the CI desktop."""
import sys
import time
import pyatspi


def children(node):
    for child in node:
        if child is not None:
            yield child
            yield from children(child)


def apps():
    return [app for app in pyatspi.Registry.getDesktop(0) if "xournal" in app.name.lower()]


def identify(filename):
    deadline = time.monotonic() + 25
    while time.monotonic() < deadline:
        editors = apps()
        matches = [app for app in editors if any(
            window.getRole() == pyatspi.ROLE_FRAME and window.name.endswith(filename + " - Xournal++")
            for window in app
        )]
        if len(matches) == 1 and matches[0].id >= 0:
            return matches[0].id
        time.sleep(0.2)
    raise RuntimeError(f"Could not identify one editor showing {filename!r}")


def click(editor_id, label):
    deadline = time.monotonic() + 25
    observed = []
    while time.monotonic() < deadline:
        observed = []
        for app in apps():
            if app.id != editor_id:
                continue
            for node in children(app):
                if node.name:
                    observed.append(node.name)
                if node.name == label and node.getState().contains(pyatspi.STATE_SHOWING) and node.getState().contains(pyatspi.STATE_SENSITIVE):
                    if node.queryAction().doAction(0):
                        return
        time.sleep(0.2)
    raise RuntimeError(f"Missing control {label!r} in editor {editor_id}: {observed[:160]}")


if sys.argv[1] == "identify":
    print(identify(sys.argv[2]))
else:
    for label in sys.argv[2:]:
        click(int(sys.argv[1]), label)
