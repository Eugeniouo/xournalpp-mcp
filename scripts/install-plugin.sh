#!/bin/sh
set -eu

case "$#:${1-}" in
    0:) dry_run=false ;;
    1:--dry-run) dry_run=true ;;
    *) echo "Usage: $0 [--dry-run]" >&2; exit 2 ;;
esac
config=${XDG_CONFIG_HOME:-${HOME:?}/.config}
case "$config" in
    /*) ;;
    *) echo "Expected an absolute config directory: $config" >&2; exit 2 ;;
esac
plugins=$config/xournalpp/plugins
target=$plugins/XournalppMcp
source_dir=$(CDPATH= cd -- "$(dirname -- "$0")/../plugin/XournalppMcp" && pwd)
echo "Plugin directory: $target"
if [ -e "$target" ] || [ -L "$target" ]; then
    if [ -d "$target" ] && [ ! -L "$target" ]; then
        identical=true
        for file in main.lua plugin.ini; do
            if [ -L "$target/$file" ] || [ ! -f "$target/$file" ] || ! cmp -s "$source_dir/$file" "$target/$file"; then
                identical=false
            fi
        done
        if "$identical"; then echo "Already installed."; exit 0; fi
    fi
    echo "Conflict: review and move the existing plugin aside before installing." >&2
    exit 1
fi
if "$dry_run"; then exit 0; fi

umask 077
mkdir -p -- "$plugins"
stage=$(mktemp -d -- "$plugins/.XournalppMcp.XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT
cp -- "$source_dir/main.lua" "$source_dir/plugin.ini" "$stage/"
mv -nT -- "$stage" "$target"
if [ -d "$stage" ]; then echo "Destination appeared during installation." >&2; exit 1; fi
echo "Restart Xournal++. If you previously disabled XournalppMcp, enable it in the plugin manager."
