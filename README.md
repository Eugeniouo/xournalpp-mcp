# Xournal++ MCP

[![CI](https://github.com/Eugeniouo/xournalpp-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/Eugeniouo/xournalpp-mcp/actions/workflows/ci.yml)
[![Windows pilot](https://img.shields.io/github/v/release/Eugeniouo/xournalpp-mcp?include_prereleases&label=pilot)](https://github.com/Eugeniouo/xournalpp-mcp/releases)
[![MIT](https://img.shields.io/badge/license-MIT-163c68)](LICENSE)

Create editable notebooks, read handwritten pages, and add drawings or full pages in the official [Xournal++](https://github.com/xournalpp/xournalpp) editor from an AI chat.

[Download the Windows ZIP or Claude Desktop bundle](https://github.com/Eugeniouo/xournalpp-mcp/releases/tag/v0.2.0) · [Install](#install-on-windows) · [Reproduce the examples](examples/README.md)

Full-page insertion is available from this checkout. Build the server with `npm ci` and `npm run build`, and install the matching Lua plugin with `scripts/install-plugin.ps1`.

## Editable example

[<img src="docs/images/energy.png" alt="Editable Energy notes with handwritten headings, mint accents, and cell diagrams" width="460">](docs/images/energy.png)

The page has 1,230 native pen strokes across five named layers. The lettering traces a photographed reference, so close zoom reveals the contours recovered from the photo. [Open the .xopp example](examples/energy.xopp) · [More examples and prompts](examples/README.md)

## Studio del grembo

[<img src="docs/images/studio-del-grembo.jpg" alt="An anatomical study after Leonardo da Vinci with a curled fetus, sepia hatching and mirrored Italian notes" width="460">](docs/images/studio-del-grembo.jpg)

## Install on Windows

1. Install [Xournal++ 1.3.8](https://github.com/xournalpp/xournalpp/releases/tag/v1.3.8) and [Node.js 22.13 or newer](https://nodejs.org/en/download). Extract the Windows ZIP from the release.
2. To edit an open page, run `install-plugin.ps1` from the extracted folder, or copy `plugin/XournalppMcp` into `%LOCALAPPDATA%\xournalpp\plugins`. Enable **XournalppMcp** under **Plugin → Plugin Manager** and restart Xournal++.
3. Connect the server in your desktop client. Choose an absolute notebook folder. You can use the extracted `examples` folder to start.

### Codex in the ChatGPT desktop app

In **Settings → MCP servers**, add a **stdio** server. Use `node` as its command and pass these arguments separately.

```text
C:\Tools\xournalpp-mcp\dist\cli.js
--root
C:\Users\you\Documents\Notebooks
--xournal
C:\Program Files\Xournal++\bin\xournalpp-wrapper.exe
```

Use the installed Xournal++ wrapper path on your machine. Repeat `--root` to allow another folder. The same arguments work in the [Codex MCP configuration file](https://learn.chatgpt.com/docs/extend/mcp?surface=cli).

### Claude Desktop

Install the Windows `.mcpb` under **Settings → Desktop app → Extensions → Advanced settings → Install Extension**. Select the notebook folder and Xournal++ executable when prompted. The optional Lua plugin for live edits comes in the ZIP. [Claude Desktop extension guide](https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop)

If your workspace uses a local MCP JSON configuration, set the command to your installed Node.js executable and use the same argument array as the Codex example.

## Work from chat

| Task | How it works |
| --- | --- |
| Create a notebook | `create_notebook` saves a new `.xopp` with editable text, strokes, filled polygons and named layers. It reports a conflict if a different file already uses the name. |
| Find and read notes | Search filenames or typed note text. Read page images to interpret handwriting and PDF backgrounds. |
| Edit an open page | Choose **Plugin → Xournal++ MCP: Share current page**. Ask the assistant for a drawing, then choose **Apply drawing** in Xournal++ to confirm the named page and layer. Use the editor's Undo to remove the inserted batches. |
| Insert a full page | Share a page in the target notebook. Ask for a new page or import a vector example with `prepare_insert_page`. Review the PNG, then choose **Plugin → Xournal++ MCP: Insert prepared page** and confirm. The page goes immediately after the shared page. |

Try asking “Insert page 1 of `energy.xopp` after the page I shared.” The source notebook must be inside a configured root. Preparing a preview also works with an untitled notebook. To apply it, save the notebook, share it again, and request the draft for the new capture.

Page insertion supports 24 content layers, 6,000 elements and 200,000 stroke points within a 4 MiB draft. Imported pages support plain solid paper, solid pen strokes with fills or pressure data, and positioned text. The editor adds a bottom layer for the paper color. Page and layer changes have separate native Undo steps.

The pilot reads standard gzip `.xopp` files. The assistant receives the pages it requests. Its model provider can process those pages in the cloud when your client uses a cloud model.

## Verification

| Surface | Verification |
| --- | --- |
| Xournal++ 1.3.8 on Windows x64 | Native page previews, capture of unsaved ink, editable live drawing, Undo and stale-page rejection. The Energy preview was exported by the editor. |
| Codex | Tool discovery verified through the local app server. |
| Claude Desktop | The Windows MCPB manifest and the server extracted from the bundle are tested. Interactive verification remains open. |
| macOS and Linux | Server tests run in CI. The installable pilot targets Windows x64. |

See [verification notes](docs/verification.md) for the editor test and known redraw behavior.

## Troubleshooting

- **Search missed a handwritten word.** Search covers filenames and typed text. Open a page image for handwriting.
- **Text is available but the preview fails.** Check the executable path and linked PDF or image. Configure its folder as an allowed root if you want to include that background.
- **A drawing expired or the page changed.** Share the intended page again, then ask for a new preview.
- **Write tools are missing in Codex.** Check the server with `codex mcp get xournalpp`. From the project checkout, build it and run `node scripts/check-codex-tools.mjs` to inspect a fresh Codex app-server catalog. If the tools are present there, check client tool filters or workspace policy and reconnect the MCP server in a fresh session. The tools are correctly advertised as writes. [Codex MCP settings](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)
- **The server asks for a newer editor plugin.** Update the Lua plugin, restart Xournal++, and share again. Existing plugin versions can still apply drawing drafts.

## Development

From a checkout of this repository:

```powershell
npm ci
npm run check
npm test
```

[Architecture](docs/architecture.md) · [Contributing](CONTRIBUTING.md) · [MIT license](LICENSE)

An independent project for the official Xournal++ editor.
