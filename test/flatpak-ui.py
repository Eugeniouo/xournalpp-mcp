"""Drive the selected synthetic editor through its real GTK menus and dialogs."""
import os
import sys
import time

import pyatspi
from gi.repository import GLib


def descendants(node):
    for child in node:
        if child is not None:
            yield child
            yield from descendants(child)


def editors():
    return [app for app in pyatspi.Registry.getDesktop(0) if "xournal" in app.name.lower()]


def showing(node):
    return node.getState().contains(pyatspi.STATE_SHOWING)


def ready(node):
    state = node.getState()
    return state.contains(pyatspi.STATE_SHOWING) and state.contains(pyatspi.STATE_SENSITIVE)


def wait_for(description, lookup):
    deadline = time.monotonic() + 25
    observed = "no editor registered"
    while time.monotonic() < deadline:
        try:
            # Only rediscover accessible objects. Never retry a dispatched GTK action.
            result, observed = lookup(editors())
            if result is not None:
                return result
        except GLib.Error as error:
            observed = str(error)
        time.sleep(0.2)
    raise RuntimeError(f"{description} on {os.getenv('GDK_BACKEND', 'default display')}: {observed}")


def windows(apps):
    return [(app.id, window.getRoleName(), window.name) for app in apps for window in app]


def identify(filename):
    def lookup(apps):
        matches = []
        for app in apps:
            for frame in app:
                if (frame.getRole() == pyatspi.ROLE_FRAME and showing(frame)
                        and frame.name.endswith(filename + " - Xournal++")
                        and any(n.getRole() == pyatspi.ROLE_MENU_BAR and showing(n) for n in descendants(frame))):
                    matches.append(app.id)
        return (matches[0] if len(matches) == 1 and matches[0] >= 0 else None), windows(apps)
    return wait_for(f"Waiting for editor frame and menu bar of {filename!r}", lookup)


def click(editor_id, label, parent_menu=None, dialog=False):
    def lookup(apps):
        app = next((a for a in apps if a.id == editor_id), None)
        if app is None:
            return None, windows(apps)
        if dialog:
            controls = (node for window in app if window.getRole() in (pyatspi.ROLE_DIALOG, pyatspi.ROLE_ALERT)
                        for node in descendants(window))
        else:
            bars = (n for window in app if window.getRole() == pyatspi.ROLE_FRAME
                    for n in descendants(window) if n.getRole() == pyatspi.ROLE_MENU_BAR and showing(n))
            top_items = (item for bar in bars for item in bar)
            controls = top_items if parent_menu is None else (
                node for item in top_items if item.name == parent_menu for node in descendants(item))
        visible = []
        for node in controls:
            name = node.name
            if name and ready(node):
                if name == label:
                    return node, None
                visible.append(name)
        return None, f"windows={windows(apps)}, available={visible[:35]}"

    node = wait_for(f"Waiting for {label!r} in editor {editor_id} (menu={parent_menu!r}, dialog={dialog})", lookup)
    # A failure here has an uncertain outcome. In particular, never click Undo twice.
    print(f"Activate {label!r} in editor {editor_id}", file=sys.stderr, flush=True)
    if not node.queryAction().doAction(0):
        raise RuntimeError(f"GTK declined action {label!r} in editor {editor_id}")


if sys.argv[1] == "identify":
    print(identify(sys.argv[2]))
elif sys.argv[1] in ("menu-absent", "menu-ready"):
    mode, editor, menu, label = sys.argv[1], int(sys.argv[2]), *sys.argv[3:]
    click(editor, menu)
    app = next(a for a in editors() if a.id == editor)
    if mode == "menu-absent":
        entries = [n.name for n in descendants(app) if showing(n)]
        assert "Plugin Manager" in entries, entries
        assert label not in entries, entries
        print(f"{label!r} absent from editor {editor}")
    else:
        def lookup(apps):
            match = next((a for a in apps if a.id == editor), None)
            entries = [n.name for n in descendants(match) if ready(n)] if match else []
            return (True if label in entries else None), entries
        wait_for(f"Waiting for enabled {label!r}", lookup)
        print(f"{label!r} enabled in editor {editor}")
else:
    editor = int(sys.argv[1])
    menu, item, *confirmation = sys.argv[2:]
    click(editor, menu)
    click(editor, item, parent_menu=menu)
    for button in confirmation:
        click(editor, button, dialog=True)
