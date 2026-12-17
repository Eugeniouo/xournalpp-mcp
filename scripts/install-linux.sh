#!/usr/bin/env bash
set -euo pipefail
fail() { printf '%s\n' "$*" >&2; exit 1; }
node_help() {
  fail "$1"$'\n'"Use x64 Node.js 22.13 or newer. User-local LTS setup: https://github.com/Eugeniouo/xournalpp-mcp#use-a-user-local-nodejs-lts"
}
usage() {
  echo "Usage: ./install.sh [--plugin | --flatpak] [--client claude|codex --root ABSOLUTE_DIRECTORY]"
  echo "       ./install.sh --uninstall"
}
client='' root='' plugin=false flatpak_editor=false uninstall=false
while (($#)); do
  case "$1" in
    --plugin) plugin=true ;;
    --flatpak) plugin=true; flatpak_editor=true ;;
    --uninstall) uninstall=true ;;
    --client|--root)
      (($# >= 2)) || fail "Missing value for $1."
      if [[ $1 == --client ]]; then client=$2; else root=$2; fi
      shift ;;
    --help) usage; exit 0 ;;
    *) usage >&2; exit 2 ;;
  esac
  shift
done
if [[ $uninstall == true && ( -n $client || -n $root || $plugin == true ) ]]; then fail "Run --uninstall on its own."; fi
if [[ -n $client || -n $root ]]; then
  [[ $client == claude || $client == codex ]] || fail "Choose --client claude or --client codex."
  [[ $root == /* && -d $root ]] || fail "Choose an existing absolute notebook directory with --root."
fi
app=$(cd -- "$(dirname -- "$0")/app" && pwd -P)
node=$(type -P node) || node_help "Node.js was not found on PATH."
node=$(realpath -- "$node")
node_version=$("$node" -p 'const version = process.versions.node;
  const [major, minor] = version.split(".").map(Number);
  process.exitCode = major > 22 || (major === 22 && minor >= 13) ? 0 : 1;
  version') || node_help "Found Node.js ${node_version:-with an unknown version} at $node."
"$node" -e 'process.exit(process.platform === "linux" && process.arch === "x64" && process.report.getReport().header.glibcVersionRuntime ? 0 : 1)' || fail "Use this archive on x86-64 Linux with glibc and x64 Node.js."
version=$("$node" -p 'JSON.parse(require("node:fs").readFileSync(process.argv[1])).version' "$app/package.json")
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || fail "Invalid package version."
data=${XDG_DATA_HOME:-${HOME:?}/.local/share}
[[ $data == /* ]] || fail "XDG_DATA_HOME must be an absolute path."
base="$data/xournalpp-mcp"
target="$base/$version"
client_env=()
if "$flatpak_editor"; then
  app_id=com.github.xournalpp.xournalpp
  command -v flatpak >/dev/null && flatpak info "$app_id" >/dev/null 2>&1 ||
    fail "Install Xournal++ from Flathub first: flatpak install --user flathub $app_id"
  # Query the selected package. Flatpak gives the editor its own XDG directories.
  profile=$(env -u XOURNALPP_MCP_BRIDGE flatpak run --command=sh "$app_id" -ec '
    printf "%s\n" "$XDG_CONFIG_HOME" "${XOURNALPP_MCP_BRIDGE:-${XDG_STATE_HOME:-$HOME/.local/state}/xournalpp-mcp}" "$XDG_CACHE_HOME"
  ') || fail "Could not start the installed Xournal++ Flatpak."
  mapfile -t paths <<< "$profile"
  [[ ${#paths[@]} == 3 && ${paths[0]} == /* && ${paths[1]} == /* && ${paths[2]} == /* ]] ||
    fail "The editor reported an invalid XDG profile."
  plugin_config=${paths[0]}
  bridge=${paths[1]}
  [[ -z ${XOURNALPP_MCP_BRIDGE:-} || $XOURNALPP_MCP_BRIDGE == "$bridge" ]] ||
    fail "The client and Flatpak have different bridge settings. Choose the same path for both."
  # Compare the same directory on both sides without creating a notebook or a marker.
  # On a first install the bridge may not exist yet, so check its existing parent.
  bridge_parent=$bridge
  while [[ ! -e $bridge_parent ]]; do bridge_parent=$(dirname -- "$bridge_parent"); done
  shared=("$plugin_config" "$bridge_parent" "${paths[2]}")
  if [[ -n $root ]]; then shared+=("$root"); fi
  host_dirs=$(stat -Lc '%d:%i' -- "${shared[@]}") &&
    editor_dirs=$(flatpak run --command=stat "$app_id" -Lc '%d:%i' -- "${shared[@]}") &&
    [[ $host_dirs == "$editor_dirs" ]] ||
    fail "The host and editor must see the same config, bridge, cache and notebook directory. Choose a shared folder such as ~/Notes."
  # Keep the renderer's private input and output in the editor's visible cache.
  client_env+=(--env "TMPDIR=${paths[2]}")
  renderer="$target/scripts/xournalpp-flatpak.sh"
  echo "Flatpak plugin config: $plugin_config"
  echo "Flatpak bridge: $bridge"
elif [[ -n $client ]]; then
  renderer=$(type -P -- "${XOURNALPP_EXECUTABLE:-xournalpp}") || fail "Install Xournal++ or choose --flatpak for the Flathub edition."
  renderer=$(realpath -s -- "$renderer")
  bridge=${XOURNALPP_MCP_BRIDGE:-${XDG_STATE_HOME:-$HOME/.local/state}/xournalpp-mcp}
  [[ $bridge == /* ]] || fail "Choose an absolute bridge directory."
fi
if [[ -e $target || -L $target ]]; then
  [[ -d $target && ! -L $target ]] && diff -qr --no-dereference -- "$app" "$target" >/dev/null || fail "Conflict at $target. Review and move it aside before retrying."
elif "$uninstall"; then
  echo "Already absent: $target"; exit 0
else
  umask 077
  mkdir -p -- "$base"
  stage=$(mktemp -d -- "$base/.install.XXXXXXXX")
  trap 'rm -rf -- "$stage"' EXIT
  cp -a -- "$app/." "$stage/"
  mv -nT -- "$stage" "$target"
  [[ ! -d $stage ]] || fail "Another install appeared. Run the installer again."
fi
if "$uninstall"; then
  backup=$(mktemp -d -- "$base/removed-$version.XXXXXXXX")
  mv -T -- "$target" "$backup/app"
  echo "Server moved to $backup/app. Restore by moving it back to $target."
  exit 0
fi
echo "Installed server: $target/dist/cli.js"
if "$flatpak_editor"; then
  XDG_CONFIG_HOME="$plugin_config" "$target/scripts/install-plugin.sh"
elif "$plugin"; then
  "$target/scripts/install-plugin.sh"
fi
if [[ -n $client ]]; then
  if [[ $client == claude ]]; then
    registration=(claude mcp add --scope local "${client_env[@]}" --env "XOURNALPP_MCP_BRIDGE=$bridge" --transport stdio xournalpp)
  else
    registration=(codex mcp add xournalpp "${client_env[@]}" --env "XOURNALPP_MCP_BRIDGE=$bridge")
  fi
  echo "For a new registration, run in your client project (Bash):"
  printf '%q ' "${registration[@]}" -- "$node" "$target/dist/cli.js" --root "$root" --xournal "$renderer"
  printf '\n'
fi
