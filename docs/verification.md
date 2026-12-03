# Verify the pilot

Use the included two-page sample or a copy of a notebook you are willing to edit.

1. Connect the MCP server and search for `Kirchhoff`. Read page 1 as a PNG and check the original stroke and title.
2. Open the notebook on page 1. Draw a new pen mark and leave it unsaved. Select **Plugin → Xournal++ MCP: Share current page**. Ask the assistant to read the shared page and check that its image includes the new mark.
3. Ask the assistant to prepare a rectangle with a text label. It should return a preview. Select **Plugin → Xournal++ MCP: Apply drawing** and confirm the named page and layer.
4. Check that the drawing appears and can be selected. Use Undo once for labels and again for strokes. Verify the original marks remain.
5. Share again and request another drawing. Switch to page 2 before confirming. The plugin should reject the draft. Repeat with a new stroke made after sharing page 1.
6. With a pending drawing, close and reopen the editor. The previous capture cannot be applied in the new editor session.

Repeat with the Codex and Claude Desktop setup paths. Record the editor version, OS, and client version when reporting results. The automated stdio tests use the official MCP client SDK.

## Pilot verification record

On Windows with Xournal++ 1.3.8 x64 we verified native CLI rendering, Lua capture including unsaved ink, preparing a draft over MCP stdio, adding and saving the native drawing, Undo of both batches, and rejection after switching pages. In the isolated integration run a test driver invoked the plugin confirmation callback. The production plugin displays a confirmation dialog. Xournal++ 1.3.8 sometimes retained the old canvas rendering after insertion even though the thumbnail and saved file contained the new drawing.

The gallery creates both example notebooks by calling `create_notebook` over stdio and renders all four pages through native Xournal++ 1.3.8. The authoring integration test verifies named layers, filled strokes, Unicode text, duplicate requests and filename conflicts.

The SDK integration test exercises the same stdio server bundled for desktop clients. Codex app-server discovered the pilot tools on Windows. The Claude Desktop extension manifest is validated when packaging and the extracted bundle passed a protocol smoke test. Interactive desktop-client sessions and an installed macOS editor remain to be verified.
