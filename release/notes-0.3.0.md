## Insert full editable pages

- Create an authored page or import an existing solid-paper vector page, including native strokes, pressure widths, fills, positioned text and named layers.
- Preview the page in chat, then confirm insertion immediately after the shared page in Xournal++.
- Existing notebook pages remain intact; page and layer changes have separate Undo steps.
- Includes the Energy notebook and the updated Windows ZIP and MCPB. No source build is needed.

## Upgrade

Replace the server with the matching ZIP or MCPB and update the Lua plugin using the ZIP's install-plugin.ps1. Restart both the editor and MCP client. Xournal++ 1.3.8 and Node.js 22.13+ are the supported Windows pilot configuration.

## Verification

The release workflow checks the build, tests, extracted-package MCP tool discovery, native Windows renderer dependency and plugin installation. Previous source-level editor tests are recorded in docs/verification.md. Interactive acceptance of the new packages in Codex, Claude Desktop and Xournal++ remains to be repeated. Import supports plain solid paper, native strokes and positioned text, not arbitrary PDF or image backgrounds.
