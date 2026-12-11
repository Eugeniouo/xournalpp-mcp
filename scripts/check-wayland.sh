#!/usr/bin/env bash
# Run in an isolated CI desktop session with the stock Flatpak permissions.
set -euo pipefail
export GDK_BACKEND=wayland XDG_SESSION_TYPE=wayland
export WAYLAND_DISPLAY="wayland-xournal-$$"
work=$(mktemp -d)
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-$work}"
log="$work/weston.log"
# The nested backend supplies a real Wayland input seat for GTK popup menus.
# Only Weston sees the virtual X display. Its clients use Wayland exclusively.
# Use the kiosk shell for the two test windows. The desktop shell in Weston 13
# has aborted on popup geometry while the AT-SPI client was opening Edit.
weston --no-config --shell=kiosk-shell.so --backend=x11-backend.so --socket="$WAYLAND_DISPLAY" \
  --width=1280 --height=1024 --idle-time=0 --log="$log" &
compositor=$!
cleanup() {
  status=$?
  if ! kill -0 "$compositor" 2>/dev/null; then
    wait "$compositor" || echo "Weston exited with status $?" >&2
    status=1
  else
    kill "$compositor"
    wait "$compositor" || true
  fi
  cat "$log"
  rm -rf -- "$work"
  exit "$status"
}
trap cleanup EXIT
for ((i=0; i<100; i++)); do
  [[ -S "$XDG_RUNTIME_DIR/$WAYLAND_DISPLAY" ]] && break
  kill -0 "$compositor"
  sleep 0.1
done
[[ -S "$XDG_RUNTIME_DIR/$WAYLAND_DISPLAY" ]]
unset DISPLAY
scripts/check-flatpak.sh "$@"
