#!/usr/bin/env bash
# Run before the other Flatpak checks in a fresh X11 runner profile.
set -euo pipefail
archive=$(realpath -- "${1:?Pass a Linux archive}")
work=$(mktemp -d)
notes=$(mktemp -d "$HOME/Xournal++ handoff.XXXXXXXX")
evidence="$PWD/flatpak-handoff-evidence"
mkdir -p "$evidence"
exec > >(tee "$evidence/run.log") 2>&1
editor_pid=
installed=
plugin=
bridge=
cleanup() {
  if [[ -n $editor_pid ]]; then
    kill "$editor_pid" 2>/dev/null || true
    wait "$editor_pid" || true
  fi
  cp "$work/editor.log" "$evidence/editor.log" 2>/dev/null || true
  [[ -z $installed ]] || rm -rf -- "$installed"
  [[ -z $plugin ]] || rm -rf -- "$plugin"
  [[ -z $bridge ]] || rm -rf -- "$bridge"
  rm -rf -- "$work" "$notes"
}
trap cleanup EXIT

app_id=com.github.xournalpp.xournalpp
flatpak info "$app_id"
node --version
sha256sum "$archive"
archive_name=$(basename "$archive" .tar.gz)
tar xzf "$archive" -C "$work"
bundle="$work/$archive_name"
version=$(node -p "require(process.argv[1]).version" "$bundle/app/package.json")
target="${XDG_DATA_HOME:-$HOME/.local/share}/xournalpp-mcp/$version"
test ! -e "$target"
unset XOURNALPP_MCP_BRIDGE
export XDG_CONFIG_HOME="$work/host-config" XDG_STATE_HOME="$work/host-state"
export GDK_BACKEND=x11
editor_config=$(flatpak run --command=sh "$app_id" -c 'printf "%s" "$XDG_CONFIG_HOME"')
app_plugin="$editor_config/xournalpp/plugins/XournalppMcp"
test ! -e "$app_plugin"

# One empty native page makes selection of the only added object unambiguous.
printf '%s' '<xournal fileversion="4"><title>Handoff</title><page width="595.27559" height="841.88976"><background type="solid" color="#ffffffff" style="plain"/><layer/></page></xournal>' |
  gzip -c > "$notes/A.xopp"
cp "$bundle/app/examples/energy.xopp" "$notes/B.xopp"
sha256sum "$notes/A.xopp" "$notes/B.xopp" > "$work/initial.sha"
mkdir "$work/scratch"
ui() { /usr/bin/python3 test/flatpak-ui.py "$@"; }
start_editor() {
  flatpak run --env=GDK_BACKEND=x11 --command=xournalpp "$app_id" "$notes/A.xopp" >>"$work/editor.log" 2>&1 &
  editor_pid=$!
  owner=$(ui identify A.xopp)
}
"$bundle/install.sh" --plugin
installed=$target
test -f "$XDG_CONFIG_HOME/xournalpp/plugins/XournalppMcp/main.lua"
test ! -e "$app_plugin"
start_editor
ui menu-absent "$owner" Plugin 'Xournal++ MCP: Share current page'
ui "$owner" File Quit
wait "$editor_pid"
editor_pid=

setup=$("$bundle/install.sh" --flatpak)
printf '%s\n' "$setup"
plugin=$app_plugin
test -f "$plugin/main.lua"
printed_bridge=$(sed -n 's/^Flatpak bridge: //p' <<<"$setup")
test -n "$printed_bridge"
test ! -e "$printed_bridge"
bridge=$printed_bridge
helper="$installed/dist/handoff.js"
node "$helper" init
XOURNALPP_MCP_BRIDGE="$bridge" node "$helper" init
start_editor
ui "$owner" Plugin 'Xournal++ MCP: Share current page' OK
test -s "$bridge/snapshot.ready"
test "$(stat -Lc '%d:%i' -- "$bridge" "$bridge/snapshot.ready")" =   "$(flatpak run --command=stat "$app_id" -Lc '%d:%i' -- "$bridge" "$bridge/snapshot.ready")"
printf 'Shared bridge and capture journal identities:\n'
stat -Lc '%d:%i %n' -- "$bridge" "$bridge/snapshot.ready"
if node "$helper" export "$work/scratch" > "$work/bare.log" 2>&1; then
  echo "Host default bridge unexpectedly saw the Flatpak capture" >&2
  exit 1
fi
cat "$work/bare.log"
grep -F 'Share current page, then retry' "$work/bare.log"

export XOURNALPP_MCP_BRIDGE="$bridge"
capture=$(node "$helper" export "$work/scratch")
node -e 'const path = process.argv[1]; require("node:fs").writeFileSync(path + "/response.json", JSON.stringify({version:1,captureId:require("node:path").basename(path),items:[{type:"text",at:[100,350],text:"Synthetic Flatpak handoff"}]}))' "$capture"
node "$helper" import "$capture" "$capture/response.json"
cp "$capture/preview.png" "$evidence/preview.png"
sha256sum -c "$work/initial.sha"
ui "$owner" Plugin 'Xournal++ MCP: Apply drawing' Apply Done
sha256sum -c "$work/initial.sha"
ui "$owner" File Save
for ((attempt=0; attempt<40; attempt++)); do
  if gzip -dc "$notes/A.xopp" > "$work/applied.xml" && grep -q 'Synthetic Flatpak handoff' "$work/applied.xml"; then break; fi
  sleep .2
done
grep -E '<text[^>]*x="100" y="350"[^>]*>Synthetic Flatpak handoff</text>' "$work/applied.xml"
xdotool search --onlyvisible --name 'A\.xopp' windowfocus %@ windowsize %@ 1150 950
xdotool key ctrl+shift+o ctrl+a
sleep .25
import -window root "$evidence/selected.png"
ui menu-ready "$owner" Edit Cut
xdotool key Escape Escape
ui "$owner" Edit 'Undo: Insert elements'
ui "$owner" File Save
for ((attempt=0; attempt<40; attempt++)); do
  if gzip -dc "$notes/A.xopp" > "$work/undone.xml" && ! grep -q 'Synthetic Flatpak handoff' "$work/undone.xml"; then break; fi
  sleep .2
done
if grep -F 'Synthetic Flatpak handoff' "$work/undone.xml"; then
  echo "Save after Undo still contains the new label" >&2
  exit 1
fi
grep -q '</xournal>' "$work/undone.xml"
echo 'Saved XOPP XML after Undo has no label'
grep 'B\.xopp$' "$work/initial.sha" | sha256sum -c -
ui "$owner" Plugin 'Xournal++ MCP: Share current page' OK
undone=$(node "$helper" export "$work/scratch")
cmp "$capture/page.png" "$undone/page.png"
import -window root "$evidence/undone.png"
ui "$owner" File Quit
wait "$editor_pid"
editor_pid=
echo 'Flatpak manual handoff passed: host-only plugin invisible, explicit bridge, native label, Undo matched original capture, B unchanged.'
