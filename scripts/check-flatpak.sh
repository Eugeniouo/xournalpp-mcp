#!/usr/bin/env bash
# Run with a fresh user profile and a private CI display.
set -euo pipefail
archive=$(realpath -- "${1:?Pass a Linux archive}")
work=$(mktemp -d)
notes=$(mktemp -d "$HOME/Xournal++ test.XXXXXXXX")
trap 'rm -rf -- "$work" "$notes"' EXIT
tar xzf "$archive" -C "$work"
bundle="$work/$(basename "$archive" .tar.gz)"
root="$notes"
acceptance=test/flatpak-live.mjs
if [[ ${2:-} == pdf ]]; then
  root="$notes/allowed"
  python3 test/pdf-live-fixture.py "$root"
  acceptance=test/pdf-live.mjs
else
  cp "$bundle/app/examples/circuits.xopp" "$root/A.xopp"
  cp "$bundle/app/examples/energy.xopp" "$root/B.xopp"
fi
if "$bundle/install.sh" --flatpak --client claude --root "$work"; then
  echo "The Flatpak accepted a host-private temporary notebook root" >&2
  exit 1
fi
if XOURNALPP_MCP_BRIDGE="$work/terminal-only" "$bundle/install.sh" --flatpak; then
  echo "A terminal-only bridge setting disagrees with the desktop launcher" >&2
  exit 1
fi
setup=$("$bundle/install.sh" --flatpak --client claude --root "$root")
printf '%s\n' "$setup"
# Capture exactly the shell-quoted registration emitted by our installer.
claude() { registration=("$@"); }
eval "$(tail -n 1 <<< "$setup")"
app="${XDG_DATA_HOME:-$HOME/.local/share}/xournalpp-mcp/$(node -p 'require("./package.json").version')"
backend=()
if [[ -n ${GDK_BACKEND:-} ]]; then backend=(--env="GDK_BACKEND=$GDK_BACKEND"); fi
editors=()
cleanup() {
  for editor in "${editors[@]}"; do kill "$editor" 2>/dev/null || true; done
  for editor in "${editors[@]}"; do wait "$editor" || true; done
  for log in "$work"/editor-*.log; do
    echo "=== ${log##*/} (${GDK_BACKEND:-default display}) ==="
    cat "$log"
  done
  rm -rf -- "$work" "$notes"
}
trap cleanup EXIT
for name in A B; do
  flatpak run "${backend[@]}" --command=xournalpp com.github.xournalpp.xournalpp "$root/$name.xopp" >"$work/editor-$name.log" 2>&1 &
  editors+=("$!")
  # Start the second editor after the first has initialized its shared stock profile.
  /usr/bin/python3 test/flatpak-ui.py identify "$name.xopp"
done
node "$acceptance" "$app" "$root" "${registration[@]}"
