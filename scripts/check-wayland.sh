#!/usr/bin/env bash
# Run in an isolated CI desktop session with the stock Flatpak permissions.
set -euo pipefail
unset DISPLAY
export GDK_BACKEND=wayland XDG_SESSION_TYPE=wayland
export WAYLAND_DISPLAY="wayland-xournal-$$"
work=$(mktemp -d)
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-$work}"
log="$work/weston.log"
weston --no-config --backend=headless-backend.so --socket="$WAYLAND_DISPLAY" \
  --width=1280 --height=1024 --idle-time=0 --log="$log" &
compositor=$!
trap 'kill "$compositor" 2>/dev/null || true; wait "$compositor" || true; cat "$log"; rm -rf -- "$work"' EXIT
for ((i=0; i<100; i++)); do
  [[ -S "$XDG_RUNTIME_DIR/$WAYLAND_DISPLAY" ]] && break
  kill -0 "$compositor"
  sleep 0.1
done
[[ -S "$XDG_RUNTIME_DIR/$WAYLAND_DISPLAY" ]]
scripts/check-flatpak.sh "$@"
