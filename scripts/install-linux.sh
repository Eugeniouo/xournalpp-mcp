#!/usr/bin/env bash
set -euo pipefail
fail() { printf '%s\n' "$*" >&2; exit 1; }
usage() {
  echo "Usage: ./install.sh [--plugin] [--client claude|codex --root ABSOLUTE_DIRECTORY]"
  echo "       ./install.sh --uninstall"
}
client='' root='' plugin=false uninstall=false
while (($#)); do
  case "$1" in
    --plugin) plugin=true ;;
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
node=$(type -P node) || fail "Install Node.js 22.13 or newer and retry."
node=$(realpath -- "$node")
"$node" -e 'const [major, minor] = process.versions.node.split(".").map(Number);
  process.exit(major > 22 || (major === 22 && minor >= 13) ? 0 : 1)' || fail "Install Node.js 22.13 or newer."
"$node" -e 'process.exit(process.platform === "linux" && process.arch === "x64" && process.report.getReport().header.glibcVersionRuntime ? 0 : 1)' || fail "Use this archive on x86-64 Linux with glibc and x64 Node.js."
version=$("$node" -p 'JSON.parse(require("node:fs").readFileSync(process.argv[1])).version' "$app/package.json")
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || fail "Invalid package version."
data=${XDG_DATA_HOME:-${HOME:?}/.local/share}
[[ $data == /* ]] || fail "XDG_DATA_HOME must be an absolute path."
base="$data/xournalpp-mcp"
target="$base/$version"
if [[ -n $client ]]; then
  renderer=$(type -P -- "${XOURNALPP_EXECUTABLE:-xournalpp}") || fail "Install Xournal++ or set XOURNALPP_EXECUTABLE to its executable path."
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
if "$plugin"; then "$target/scripts/install-plugin.sh"; fi
if [[ -n $client ]]; then
  if [[ $client == claude ]]; then
    registration=(claude mcp add --scope local --env "XOURNALPP_MCP_BRIDGE=$bridge" --transport stdio xournalpp)
  else
    registration=(codex mcp add xournalpp --env "XOURNALPP_MCP_BRIDGE=$bridge")
  fi
  echo "For a new registration, run in your client project (Bash):"
  printf '%q ' "${registration[@]}" -- "$node" "$target/dist/cli.js" --root "$root" --xournal "$renderer"
  printf '\n'
fi
