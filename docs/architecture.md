# Architecture

The desktop client starts the MCP server over stdio. Xournal++ runs independently with the optional Lua plugin. In manual mode the user shares a page and confirms a drawing or page insertion in the editor. On Linux the user can also authorize live reads and native drawings for one saved file in one configured root until Stop or expiry. [Editor session details](editor-session.md)

| Component | Responsibility |
| --- | --- |
| MCP server | Typed tools, notebook references, errors, PNG results, and drawing preparation |
| Notebook library | Configured roots, bounded gzip/XML parsing, filename and typed-text search, linked asset checks |
| Notebook authoring | Validate text and drawing elements, write native pages and layers, publish a new file without replacing an existing one |
| Xournal++ adapter | Native PNG export and opening a saved notebook at a known page |
| Lua plugin | Explicit capture and native edit, local page validation, editor undo |
| Local exchange | Per-user file directory containing a snapshot journal, captures, immutable drafts, and operation outcomes |

## Authoring a new notebook

`create_notebook` uses the same page coordinate system as a live drawing. It assembles native gzip XML with named layers, positioned text blocks and vector strokes. A filled polygon serializes as a closed native pen stroke with fill. The server validates the complete input before publish and links a complete temporary file into a configured notebook root. Identical retries reuse the file; a different request with the same filename returns a conflict.

## Inserting a page after a capture

`prepare_insert_page` accepts a structured page definition or a page from a saved notebook in a configured root. It compiles both to the same ordered layers. The import accepts plain solid paper, solid pen strokes with fills or pressure data, and positioned text. An unsupported source background or element fails before a draft is published. The server renders a private native notebook with the Xournal++ CLI and publishes the draft only after the preview succeeds.

The plugin validates every record before showing the confirmation. Once confirmed, it verifies the destination again and uses the editor's page and layer actions on the open document. A bottom pen layer covers the editor's paper color so the source color is reproduced. Strokes and text are added in source order. The native API records individual page size, background and layer changes in Undo. A failed or interrupted operation reports its status and can be inspected in the editor.

## On-disk exchange

The plugin exports a PNG and publishes metadata under a unique capture identifier. It then appends the identifier to the snapshot journal. Readers use the latest complete entry. Captures are valid for 15 minutes. The server links a complete draft into place once. Equivalent retries return the same draft and conflicting retries require a fresh capture. Status distinguishes an expired capture from one superseded by a new share and preserves recorded editor outcomes.

Version 1 captures support drawing drafts. Version 2 captures also support full-page drafts. Both can be previewed while untitled. Applying requires a saved document identity and a new capture if the document was saved after sharing. When the user confirms the edit, the plugin checks the notebook path, page index and count, page dimensions, selected layer and rendered pixels. It claims the draft before changing the document. Drawing drafts create one native Undo group for the strokes and a separate group for labels. This design relies on the editor's user interface for confirmation and makes no promise of a persistent page ID across changes.

A continuation must finish the old draft before publishing another capture. It requires an explicit choice to share the result, the same saved notebook, page and layer, and a fresh render and identifier. A page insertion changes the destination, so its result still requires an explicit Share. Save As establishes a new path. The plugin cannot transfer an untitled capture or its draft to that path.

## Boundaries

Search and native export use chosen notebook folders. The preview renderer receives a private copy of the parsed notebook and copies of its checked backgrounds. It reads the same notebook revision that supplied the typed text. The plugin can share any open page through an explicit user action. The exchange is intended for processes running as the same desktop user and lives outside the repository. The MCP client receives only tool results. If it uses a cloud model, those results can be processed there.

Server startup prunes old exchange files. The Lua plugin uses the shipped editor API and standard Lua file operations. The pilot does not require a fork, a background network listener, or an account with this project.

## Verification

Run `npm test` to check search, linked assets, drawing validation, native authoring, MCP stdio and idempotent retries. Set `XOURNALPP_TEST_EXECUTABLE` to exercise actual rendering in the official editor as well. See the [manual verification procedure](verification.md) and the [runtime and test audit](audit-26.md).
