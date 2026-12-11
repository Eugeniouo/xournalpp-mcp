#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
node -e 'if (process.platform !== "linux" || process.arch !== "x64" || !process.report.getReport().header.glibcVersionRuntime) throw Error("Build on x64 Linux with glibc")'
version=$(node -p 'require("./package.json").version')
name="xournalpp-mcp-$version-linux-x64"
mkdir -p artifacts
work=$(mktemp -d artifacts/build.XXXXXXXX)
trap 'rm -rf -- "$work"' EXIT
bundle="$work/$name"
mkdir -p "$bundle/app/scripts" "$bundle/docs"
npm run build
cp -R dist plugin examples LICENSE package.json package-lock.json "$bundle/app/"
cp scripts/install-plugin.sh scripts/xournalpp-flatpak.sh "$bundle/app/scripts/"
cp scripts/install-linux.sh "$bundle/install.sh"
cp README.md LICENSE "$bundle/"
cp docs/browser-connectors.md docs/editor-session.md "$bundle/docs/"
npm ci --prefix "$bundle/app" --omit=dev --ignore-scripts --no-audit --no-fund
tar -czf "$work/$name.tar.gz" -C "$work" "$name"
mv -- "$work/$name.tar.gz" "artifacts/$name.tar.gz"
(cd artifacts && sha256sum "$name.tar.gz" > "$name.tar.gz.sha256")
