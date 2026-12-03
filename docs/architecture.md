# Architecture

The desktop client starts the MCP server over stdio. Xournal++ runs independently with the optional Lua plugin. The user explicitly shares one page and confirms a prepared drawing from the editor.

| Component | Responsibility |
| --- | --- |
| MCP server | Typed tools, notebook references, errors, PNG results, and drawing preparation |
| Notebook library | Configured roots, bounded gzip/XML parsing, filename and typed-text search, linked asset checks |
| Xournal++ adapter | Native PNG export and opening a saved notebook at a known page |
| Lua plugin | Explicit capture and native edit, local page validation, editor undo |
| Local exchange | Per-user file directory containing a snapshot journal, captures, immutable drafts, and operation outcomes |

## On-disk exchange

The plugin exports a PNG and publishes metadata under a unique capture identifier. It then appends the identifier to the snapshot journal. Readers use the latest complete entry. Captures are valid for 15 minutes. The server links a complete draft into place once. Equivalent retries return the same draft and conflicting retries require a fresh capture. Status distinguishes an expired capture from one superseded by a new share and preserves recorded editor outcomes.

When the user confirms the edit, the plugin checks the notebook path, page index and count, page dimensions, selected layer and rendered pixels. It claims the draft before adding elements. There is one native Undo group for the strokes and a separate group for labels. An interrupted or partial edit is shown as such and requires inspecting the document. This design relies on the editor's user interface for the confirmation and makes no promise of a persistent page ID across changes.

## Boundaries

Search and native export use chosen notebook folders. The preview renderer receives a private copy of the parsed notebook and copies of its checked backgrounds. It reads the same notebook revision that supplied the typed text. The plugin can share any open page through an explicit user action. The exchange is intended for processes running as the same desktop user and lives outside the repository. The MCP client receives only tool results. If it uses a cloud model, those results can be processed there.

Server startup prunes old exchange files. The Lua plugin uses the shipped editor API and standard Lua file operations. The pilot does not require a fork, a background network listener, or an account with this project.

## Verification

Run `npm test` to check search, linked assets, drawing validation, MCP stdio and draft idempotency. Set `XOURNALPP_TEST_EXECUTABLE` to exercise actual rendering in the official editor as well. See [the manual verification procedure](verification.md).
