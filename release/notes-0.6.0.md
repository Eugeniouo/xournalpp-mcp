### Local live editing on Windows and Linux

A local stdio MCP client configured with one notebook root can request live editing of one saved Xournal++ notebook. Open that file and approve the displayed file and root once in the editor. The session stays active until **Stop live editing** or client disconnection, with an automatically renewed short liveness deadline to detect an abrupt client exit. Each drawing uses a fresh page capture. Switching to another file pauses access, and returning to the approved file resumes it while the connection remains active. Native **Edit → Undo** works in the editor. Use Xournal++ Save when you want to write your changes to disk.

Linked PDF pages now support native pen strokes and text annotations. The loaded regular PDF must be inside the selected root and match the path displayed in the approval. The editor rechecks the PDF and page, active layer and rendered revision. It saves editable annotations in the XOPP and leaves the PDF unchanged. Image backgrounds and unverifiable PDF references use manual sharing. Full-page insertion still requires the editor confirmation because the released Lua API cannot guarantee synchronous creation of an explicitly sized and typed page. Save untitled notebooks before applying edits.

### Install and upgrade

- **Windows x64:** extract the ZIP with Node.js 22.13+ for the local stdio server, or use the MCPB with Claude Desktop. Use the official Xournal++ 1.3.8 AMD64 portable editor for live editing and run the matching ZIP's `install-plugin.ps1`. Configure one notebook folder and the portable editor's wrapper. See the [Windows live instructions](https://github.com/Eugeniouo/xournalpp-mcp/blob/v0.6.0/README.md#live-editing-on-windows).
- **Linux x86-64:** use the archive with Node.js 22.13+ and the Flathub Xournal++ package. Run `./install.sh --flatpak --client claude --root "$HOME/Notes"` with an existing directory. Use `--client codex` for Codex. A native Linux installation can use `--plugin` with LuaGObject already installed for the editor's Lua ABI. See the [Linux live instructions](https://github.com/Eugeniouo/xournalpp-mcp/blob/v0.6.0/README.md#live-editing-on-linux).

Install the matching server and Lua plugin together. For a differing installed plugin, review and move the old copy aside before installing and restarting Xournal++. Linux installs versions side by side. Previous release assets remain available.

### Reliability and verification

A recorded applied result survives a lost reply without replaying the capture. Inspect the page and use Undo when the outcome is partial or uncertain. A new connection requires fresh approval. Startup cleans up recognized stale private exchanges and preserves ambiguous data.

The acceptance uses two real stock Xournal++ 1.3.8 editor processes and disposable examples on Windows Server 2025 x64 with the official portable editor, on Flatpak/X11, and on virtual Weston/Wayland. It checks file-specific approval, native text positions and PDF page/layer identities, unchanged on-disk notebooks before Save, stale captures, Undo-restored images, Pause/Stop, clean disconnect and hard client exit. The Linux harness uses a stabilized AT-SPI driver and Weston kiosk shell. The native Debian editor with LuaGObject has earlier live-editing evidence. Windows 11, macOS live editing, physical Wayland desktops, tablet input and authenticated client chats remain unverified.

The source-only browser connector prototype uses a separate limited local grant and is excluded from the installers. An authenticated browser session remains unverified. The packaged manual browser handoff remains available. [Runtime and test scope](https://github.com/Eugeniouo/xournalpp-mcp/blob/v0.6.0/docs/editor-session.md)
