# Xournal++ MCP

[![CI](https://github.com/Eugeniouo/xournalpp-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/Eugeniouo/xournalpp-mcp/actions/workflows/ci.yml)
[![GitHub release](https://img.shields.io/github/v/release/Eugeniouo/xournalpp-mcp?include_prereleases&label=pilot)](https://github.com/Eugeniouo/xournalpp-mcp/releases)
[![MIT license](https://img.shields.io/badge/license-MIT-163c68)](LICENSE)

Search your notebooks from an AI chat, read a handwritten page, and turn a proposed diagram into editable strokes and labels in the official [Xournal++](https://github.com/xournalpp/xournalpp) editor.

> Find my Kirchhoff notes, read the first page, and prepare a diagram showing the current direction.

**Windows x64 pilot for Xournal++ 1.3.8.** The MCP server runs locally. Confirm drawings on the open page in Xournal++.

[Download the Windows ZIP or Claude Desktop bundle](https://github.com/Eugeniouo/xournalpp-mcp/releases/tag/v0.1.0)

## Quick start on Windows

1. Install [Xournal++ 1.3.8](https://github.com/xournalpp/xournalpp/releases/tag/v1.3.8) and [Node.js 22.13 or newer](https://nodejs.org/en/download). Download and extract the Windows ZIP from [Releases](https://github.com/Eugeniouo/xournalpp-mcp/releases).
2. Run `install-plugin.ps1` from the extracted folder, or copy `plugin/XournalppMcp` into `%LOCALAPPDATA%\xournalpp\plugins`. Open Xournal++, enable **XournalppMcp** under **Plugin → Plugin Manager**, and restart Xournal++.
3. Connect the server in your desktop client using one of the options below. Choose a folder of `.xopp` files. The release also contains a two-page sample in `examples`.
4. Search from chat. To work with an open page, select **Plugin → Xournal++ MCP: Share current page**. When the chat returns a drawing preview, select **Xournal++ MCP: Apply drawing** and confirm the named page and layer.

### Codex in the ChatGPT desktop app

In **Settings → MCP servers**, add a **stdio** server. Use `node` as its command and pass these arguments separately. Use absolute paths for your installation and notebook folder.

```text
C:\Tools\xournalpp-mcp\dist\cli.js
--root
C:\Users\you\Documents\Notebooks
--xournal
C:\Program Files\Xournal++\bin\xournalpp-wrapper.exe
```

The same arguments work with [Codex's MCP configuration](https://learn.chatgpt.com/docs/extend/mcp?surface=cli). Adjust the executable path to match your installation or portable folder. Repeat `--root` to allow another folder.

### Claude Desktop

Install the Windows `.mcpb` from [Releases](https://github.com/Eugeniouo/xournalpp-mcp/releases) under **Settings → Desktop app → Extensions → Advanced settings → Install Extension**. Select your notebook folder and the Xournal++ executable. Install the Xournal++ Lua plugin from the ZIP as described above. The [Claude Desktop guide](https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop) explains the extension settings.

If your Claude Desktop build or workspace disallows custom bundles, use its local MCP JSON configuration where enabled. Set the command to your installed `node` executable and use the same argument array shown for Codex.

## Try it with the sample

Use the release's `examples` folder as the notebook root. In chat, ask to find **Kirchhoff**, open the result on page 1, and explain what is written there. In Xournal++, share that page. Then ask for a small labeled arrow and apply the preview inside Xournal++.

## What the pilot supports

| You want to | Available behavior |
| --- | --- |
| Find a note | Search configured folders by filename and typed Xournal++ text. Results identify matching pages. |
| Read the handwriting | View a saved page as a PNG, or share an open page with completed unsaved strokes. The chat model interprets the image. |
| Review and draw | Preview lines, arrows, simple shapes and text, then apply them as native items on the selected layer. |
| Recover an edit | Undo the text and stroke batches in Xournal++. If the page changed after sharing, the plugin requests a fresh capture. |

The pilot reads standard gzip `.xopp` notebooks. Search coverage includes filenames and typed note text. Handwriting and the PDF background are available in page images. The assistant receives those images only when it calls the corresponding tool. If your assistant uses a cloud model, the client can process that content in the cloud.

## Example result

This image is an export from Xournal++ after applying a pilot drawing to the synthetic notebook.

<img src="docs/images/pilot-result.png" alt="A native Xournal++ note with a blue rectangle, arrow, and editable label" width="360">

## Compatibility

| Surface | Verification |
| --- | --- |
| Xournal++ 1.3.8 on Windows x64 | Native rendering, capture of unsaved ink, editable drawing, save, Undo, and rejection after switching pages. |
| Codex | The local app server discovered all six tools. The protocol test exercised the workflow through the MCP SDK. |
| Claude Desktop | The Windows MCPB manifest was validated. The server inside the extracted bundle passed a protocol smoke test. Interactive verification remains open. |
| macOS and Linux | The server test suite runs in CI. Testing the installed editor and packaging other platforms remain open. |

See [verification notes](docs/verification.md) for the exact test procedure.

## Troubleshooting

- **The assistant cannot find my notebook.** Check that its folder is configured as a root and the file is a standard gzip `.xopp`. Search looks at filenames and typed text. Ask to read a page image to interpret handwriting.
- **The page has text but no preview.** Check the Xournal++ executable path and any PDF or image background. Add the background folder to the allowed roots when you want to expose it.
- **The drawing can no longer be applied.** Share the intended page again if it changed, another page was shared, or more than 15 minutes have passed.

## Development

```powershell
npm ci
npm run check
npm test
```

The [architecture notes](docs/architecture.md) explain access and draft handling. The [verification guide](docs/verification.md) lists the GUI workflow and edge cases. See [Contributing](CONTRIBUTING.md) for changes and bug reports.

This is an independent MIT-licensed project for the official Xournal++ editor.
