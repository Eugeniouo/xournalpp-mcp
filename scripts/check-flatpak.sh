#!/usr/bin/env bash
# Run with a fresh user profile and a private X11 display.
set -euo pipefail
archive=$(realpath -- "${1:?Pass a Linux archive}")
work=$(mktemp -d)
notes=$(mktemp -d "$HOME/Xournal++ test.XXXXXXXX")
trap 'rm -rf -- "$work" "$notes"' EXIT
tar xzf "$archive" -C "$work"
bundle="$work/$(basename "$archive" .tar.gz)"
cp "$bundle/app/examples/circuits.xopp" "$notes/A.xopp"
if "$bundle/install.sh" --flatpak --client claude --root "$work"; then
  echo "The Flatpak accepted a host-private temporary notebook root" >&2
  exit 1
fi
if XOURNALPP_MCP_BRIDGE="$work/terminal-only" "$bundle/install.sh" --flatpak; then
  echo "A terminal-only bridge setting disagrees with the desktop launcher" >&2
  exit 1
fi
setup=$("$bundle/install.sh" --flatpak --client claude --root "$notes")
printf '%s\n' "$setup"
# Capture exactly the shell-quoted registration emitted by our installer.
claude() { registration=("$@"); }
eval "$(tail -n 1 <<< "$setup")"
app="${XDG_DATA_HOME:-$HOME/.local/share}/xournalpp-mcp/$(node -p 'require("./package.json").version')"
flatpak run --command=xournalpp com.github.xournalpp.xournalpp "$notes/A.xopp" >"$work/editor.log" 2>&1 &
editor=$!
trap 'kill "$editor" 2>/dev/null || true; cat "$work/editor.log"; rm -rf -- "$work" "$notes"' EXIT
node test/flatpak-live.mjs "$app" "$notes" "${registration[@]}"
