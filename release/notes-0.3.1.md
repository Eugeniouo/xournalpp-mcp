## Linux x64 installer

Download `xournalpp-mcp-0.3.1-linux-x64.tar.gz` and its matching `.sha256` file from the release assets. Verify the archive with `sha256sum -c xournalpp-mcp-0.3.1-linux-x64.tar.gz.sha256`, extract it, and run `./install.sh` from the extracted folder. Installation uses your XDG data directory and requires x64 Node.js 22.13+ on Linux with glibc. Install Xournal++ for rendering and live edits. For Claude Code or Codex, the installer can print a registration command for one notebook directory you select. Add `--plugin` for live editing. [Linux installation guide](https://github.com/Eugeniouo/xournalpp-mcp/blob/v0.3.1/README.md#install-on-linux)

## Gemini CLI setup

The Windows x64 ZIP now includes `setup-gemini.mjs`. From the extracted folder, run `node .\setup-gemini.mjs` for the public examples, or pass `--root "C:\path\to\notebooks"` to choose one existing directory. Start Gemini CLI in the generated `gemini-project` and check the local STDIO connection with `/mcp`. [Gemini CLI instructions](https://github.com/Eugeniouo/xournalpp-mcp/blob/v0.3.1/README.md#gemini-cli)

## Verification

- Debian trixie x86-64, Node 24.22.3 and Xournal++ 1.3.8: native rendering tests. Earlier X11 verification confirmed editable text insertion and Undo on a public notebook.
- Ubuntu 24.04 x64, Node 22.13.0 and Xournal++ 1.3.8: installation from the archive, repeat installation, removal, restoration and native page rendering over STDIO.
- Windows x64 CI checks the extracted ZIP and MCPB and runs the Gemini setup helper from the ZIP. Gemini CLI 0.73.0 local connectivity was previously verified on Linux. Authenticated Gemini prompts, browser integration, interactive Windows client and editor acceptance for this release, Wayland and ARM Linux remain unverified.
