### Linux live editing for one saved notebook

Request live editing from a local MCP client configured with one notebook root. In Xournal++, approve the named file in the window that has it open. The grant expires 15 minutes after the request. Within that window the client can read the current native-paper page and add drawings using a fresh capture for each change. Switching to another file pauses access. Use **Edit → Undo** for changes and **Stop live editing** to revoke access. Saving is a separate editor action.

The Linux x86-64 archive includes the compiled server and plugin. With Node.js 22.13+ and the Flathub Xournal++ package installed, run the following from the extracted archive, substituting an existing absolute notebook directory:

```sh
./install.sh --flatpak --client claude --root "$HOME/Notes"
```

Run the registration command it prints and restart Xournal++. Use `--client codex` for Codex. A native Linux install needs LuaGObject for the editor's Lua runtime to use live editing. The manual Share and Apply workflow remains available. [Installation and upgrade](https://github.com/Eugeniouo/xournalpp-mcp/blob/v0.5.0/README.md#install-on-linux)

### Interrupted edits and upgrades

When the editor records an applied edit but its reply is lost, the server returns the recorded result. It never resubmits the same capture. For a partial or uncertain result, inspect the page, use Undo if needed, and read it again. Restarting requires fresh approval. Startup cleans up recognized expired exchanges and preserves ambiguous local data.

The Windows x64 ZIP includes the plugin installer. It accepts an identical installed copy and reports a conflict for a differing copy. Review and move the old plugin aside before upgrading. The Windows MCPB provides the server for Claude Desktop. Use the matching ZIP for the plugin and examples.

### Verification scope

Two stock Flathub Xournal++ 1.3.8 processes were tested on X11 and virtual Weston/Wayland with synthetic notebooks. The acceptance test checks file-specific approval, two saved native labels, Undo, pause after a document switch, and Stop. Windows and macOS live grants, physical Wayland desktops, tablet input, and authenticated browser sessions are outside this acceptance. See the [live session guide](https://github.com/Eugeniouo/xournalpp-mcp/blob/v0.5.0/docs/editor-session.md).
