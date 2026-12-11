# Verify the pilot

Use the included two-page sample or a copy of a notebook you are willing to edit.

1. Connect the MCP server and search for `Kirchhoff`. Read page 1 as a PNG and check the original stroke and title.
2. Open the notebook on page 1. Draw a new pen mark and leave it unsaved. Select **Plugin → Xournal++ MCP: Share current page**. Ask the assistant to read the shared page and check that its image includes the new mark.
3. Ask the assistant to prepare a rectangle with a text label. It should return a preview. Select **Plugin → Xournal++ MCP: Apply drawing** and confirm the named page and layer.
4. Check that the drawing appears and can be selected. Use Undo once for labels and again for strokes. Verify the original marks remain.
5. Share again and request another drawing. Switch to page 2 before confirming. The plugin should reject the draft. Repeat with a new stroke made after sharing page 1.
6. With a pending drawing, close and reopen the editor. The previous capture cannot be applied in the new editor session.
7. Open a saved copy of a multi-page notebook. Share the first page and request insertion of page 1 from `energy.xopp`. Verify the preview, destination page and stroke count. Choose **Plugin → Xournal++ MCP: Insert prepared page** and confirm. Check that the original second page moved to position three with its contents intact. Inspect the named layers and a filled stroke, save, and reopen the result.
8. Share again, prepare another insertion and edit the shared page before confirming. The plugin should report a stale destination and leave the page count unchanged. Repeat the full insertion flow and use native Undo to remove the inserted layers and page.

Repeat with the Codex and Claude Desktop setup paths. Record the editor version, OS, and client version when reporting results. The automated stdio tests use the official MCP client SDK.

## Pilot verification record

On Windows with Xournal++ 1.3.8 x64 we verified native CLI rendering, Lua capture including unsaved ink, preparing a draft over MCP stdio, adding and saving the native drawing, Undo of both batches, and rejection after switching pages. In the isolated integration run a test driver invoked the plugin confirmation callback. The production plugin displays a confirmation dialog. Xournal++ 1.3.8 sometimes retained the old canvas rendering after insertion even though the thumbnail and saved file contained the new drawing.

For full-page insertion, an isolated Xournal++ run shared page 1 of a two-page notebook, prepared Energy through MCP, and invoked the same confirmation callback the dialog uses. The saved notebook retained both original pages and had 1,230 imported strokes between them, on five content layers plus the paper layer. The PNG preview and the inserted page's native export matched visually. Separate runs checked pressure widths, multiline text, native Undo, and rejection after adding ink to a shared page.

The gallery creates the calculus and botany notebooks by calling `create_notebook` over stdio. It checks their native rendering and exports the Energy preview. Integration tests cover named layers, filled strokes, Unicode text, duplicate requests, filename conflicts and staging the 1,230-stroke Energy page.

The SDK integration test checks the write tools' annotations through the same stdio server bundled for desktop clients. Run `node scripts/check-codex-tools.mjs` to check the catalog of a fresh local Codex app-server. This is separate from tool availability in a given chat. The Claude Desktop extension manifest is validated when packaging and the extracted bundle passed a protocol smoke test. Interactive Claude Desktop sessions and an installed macOS editor remain to be verified.

## Release 0.3.0 acceptance

The pilot verification above predates packaging 0.3.0. The release workflow tests the Windows build, installed plugin files, both extracted packages and the MCP tool catalog. Repeat steps 7–8 interactively on a clean Windows installation with the released ZIP and MCPB; interactive Claude Desktop and Codex acceptance is not implied by automated tests.

## Consecutive drawing edits on Linux/X11

Using the source plugin on Debian trixie, Xournal++ 1.3.8 and Node 24.22.3, we shared a scratch copy of the two-page circuits example. Through local MCP STDIO, we prepared a label, cancelled the confirmation, then confirmed the same draft and chose **Share updated page**. Reading the new capture returned a different ID and PNG. The next draft added a second label on the same page without reopening the Share menu. Saving produced two native text elements. One Undo removed only the second label.

A pending third draft was rejected after Undo. A fresh draft for page 1 was rejected on page 2. Saving again preserved only the first label. An untitled preview remained inapplicable after Save As until the saved page was shared with a new ID. The Windows, macOS and Wayland GUI flows for this change remain unverified.
