#!/usr/bin/env bash
set -euo pipefail
archive=$(realpath -- "${1:?Pass the built .tar.gz}")
renderer=$(realpath -- "${2:?Pass the Xournal++ executable}")
check=$(realpath -- "$(dirname "$0")/check-release.mjs")
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
export XOURNALPP_EXECUTABLE="$renderer"
export XDG_DATA_HOME="$work/Données locales" XDG_CONFIG_HOME="$work/Конфиг privé" XDG_STATE_HOME="$work/État"
mkdir "$work/Extracted archive"
tar -xzf "$archive" -C "$work/Extracted archive"
cd "$work/Extracted archive/$(basename "$archive" .tar.gz)"
version=$(node -p 'require("./app/package.json").version')
base="$XDG_DATA_HOME/xournalpp-mcp"
target="$base/$version"
mkdir -p "$base/previous" "$work/Тетради privées"
touch "$base/previous/keep"
./install.sh --plugin --client claude --root "$work/Тетради privées"
./install.sh --plugin
cmp app/plugin/XournalppMcp/main.lua "$XDG_CONFIG_HOME/xournalpp/plugins/XournalppMcp/main.lua"
node "$check" "$target" "$renderer"
touch "$target/unrelated"
if ./install.sh || ./install.sh --uninstall; then echo "Expected a conflict" >&2; exit 1; fi
test -f "$target/unrelated"
rm -- "$target/unrelated"
./install.sh --uninstall
test ! -e "$target"
test -f "$base/previous/keep"
test -f "$XDG_CONFIG_HOME/xournalpp/plugins/XournalppMcp/main.lua"
mv -- "$base"/removed-"$version".*/app "$target"
./install.sh
