# Xournal++ MCP

[![CI](https://github.com/Eugeniouo/xournalpp-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/Eugeniouo/xournalpp-mcp/actions/workflows/ci.yml)
[![Prerelease](https://img.shields.io/github/v/release/Eugeniouo/xournalpp-mcp?include_prereleases&label=prerelease)](https://github.com/Eugeniouo/xournalpp-mcp/releases)
[![MITNC-1.0](https://img.shields.io/badge/license-MITNC--1.0-163c68)](LICENSE)

A source-available Model Context Protocol (MCP) server for [Xournal++](https://github.com/xournalpp/xournalpp), the handwritten note-taking and PDF annotation app. Create editable `.xopp` notebooks, read handwritten pages, and add native pen strokes, text, diagrams, or full pages from an AI chat. Use [Codex on Windows](#codex-in-the-chatgpt-desktop-app) or [Linux](#install-on-linux) with v0.6.1. For the MIT v0.6.0 setup, see [Claude Desktop on Windows](#claude-desktop) or [Claude Code on Linux](#install-on-linux).

Unlike a generated screenshot, native notes remain editable in Xournal++: select individual strokes, change layers, and undo applied drawings. Use it for lecture notes, annotated diagrams, mathematics, and creative sketchbooks.

[Install on Linux](#install-on-linux) · [Install on Windows](#install-on-windows) · [Use a browser chat manually](#use-a-browser-chat-manually) · [Google CLI setup](#google-cli-setup) · [Release downloads](https://github.com/Eugeniouo/xournalpp-mcp/releases) · [Reproduce the examples](examples/README.md) · [Browse on Glama](https://glama.ai/mcp/servers/Eugeniouo/xournalpp-mcp)

## License

Current project-owned source is available under [MITNC-1.0](LICENSE), a custom source-available license. Published versions through [v0.6.0](https://github.com/Eugeniouo/xournalpp-mcp/blob/v0.6.0/LICENSE) remain under MIT; their tags and installers are unchanged. Third-party materials and bundled dependencies retain their own licenses.

## Release downloads

Download the Windows ZIP, MCPB or Linux archive from the [v0.6.1 prerelease assets](https://github.com/Eugeniouo/xournalpp-mcp/releases/tag/v0.6.1#assets). The [v0.6.0 prerelease assets](https://github.com/Eugeniouo/xournalpp-mcp/releases/tag/v0.6.0#assets) remain available under MIT.

## Editable example

[<img src="docs/images/energy.png" alt="Editable Energy notes with handwritten headings, mint accents, and cell diagrams" width="460">](docs/images/energy.png)

The page has 1,230 native pen strokes across five named layers. The lettering traces a photographed reference, so close zoom reveals the contours recovered from the photo. [Open the .xopp example](examples/energy.xopp) · [More examples and prompts](examples/README.md)

## Studio del grembo

[<img src="docs/images/studio-del-grembo.jpg" alt="An anatomical study after Leonardo da Vinci with a curled fetus, sepia hatching and mirrored Italian notes" width="460">](docs/images/studio-del-grembo.jpg)

## Install on Windows

For **local live editing**, extract the entire [Xournal++ 1.3.8 AMD64 portable ZIP](https://github.com/xournalpp/xournalpp/releases/download/v1.3.8/xournalpp-1.3.8-windows-portable-AMD64.zip) into a folder you can keep. Open the extracted `xournalpp-1.3.8-windows-portable-AMD64` folder and launch `bin\xournalpp-wrapper.exe` from there. This build includes LuaGObject.

For **notebook tools and editor-confirmed manual edits**, you can also use the [Xournal++ 1.3.8 AMD64 EXE installer](https://github.com/xournalpp/xournalpp/releases/download/v1.3.8/xournalpp-1.3.8-windows-setup-AMD64.exe). With the EXE install, use its installed editor folder in the path check below.

Download the **separate Xournal++ MCP Windows x64 ZIP** for your client. Use [xournalpp-mcp-0.6.1-win-x64.zip](https://github.com/Eugeniouo/xournalpp-mcp/releases/download/v0.6.1/xournalpp-mcp-0.6.1-win-x64.zip) for the Codex and Gemini CLI steps below, or the matching ZIP for the [v0.6.0 Claude Desktop setup](#claude-desktop). Extract it separately from the editor. For live or manual edits, install the Lua plugin from the ZIP that matches your registered MCP server or bundle. See [Edit open pages](#edit-open-pages).

### Resolve the Windows editor path

In PowerShell, set `$editorFolder` to the actual editor folder containing `bin`. Run this check before client registration and keep the resolved `$editor` in the same PowerShell session.

```powershell
$editorFolder = 'C:\Users\Student\Apps\Xournal++ portable\xournalpp-1.3.8-windows-portable-AMD64'
$wrapper = Join-Path $editorFolder 'bin\xournalpp-wrapper.exe'
if (-not (Test-Path -LiteralPath $wrapper -PathType Leaf)) {
    throw "Xournal++ wrapper not found at '$wrapper'. Set `$editorFolder to the editor folder containing bin."
}
$editor = (Resolve-Path -LiteralPath $wrapper -ErrorAction Stop).Path
```

### Codex in the ChatGPT desktop app

Install [Node.js 22.13 or newer](https://nodejs.org/en/download) on the same PC as Xournal++. Use the extracted v0.6.1 MCP ZIP.

**Ask Codex to set it up.** Use this prompt in a local Windows Codex session with terminal access and permission to install files and update MCP settings.

> Set up Xournal++ MCP on this Windows PC using this README. Use the v0.6.1 MCP Windows ZIP and its examples folder. For live editing, register the wrapper from the extracted Xournal++ 1.3.8 AMD64 portable ZIP. Check for Node.js and verify that Codex can list the server tools. Tell me which app steps are left.

If you want to edit open pages, also ask Codex to copy the Lua plugin. Enable it in Xournal++ and restart the editor.

**Set it up yourself.** If the `codex` command is available, run the following from the extracted MCP ZIP in the PowerShell session where you [resolved the editor path](#resolve-the-windows-editor-path).

```powershell
$server = (Resolve-Path -LiteralPath '.\dist\cli.js' -ErrorAction Stop).Path
$notebooks = (Resolve-Path -LiteralPath '.\examples' -ErrorAction Stop).Path
codex mcp add xournalpp '--' (Get-Command node.exe).Source $server --root $notebooks --xournal $editor
codex mcp get xournalpp
```

To use your own notebooks, give `--root` the absolute path to an existing folder. Repeat `--root` for additional folders in notebook-only or manual mode. Live editing requires exactly one configured root.

You can also configure the server in **Settings → MCP servers → Add server**. Name it `xournalpp`, choose **STDIO** and set the command to the path shown by `(Get-Command node.exe).Source`. Enter the absolute path to `dist\cli.js`, `--root`, your notebook folder, `--xournal`, and the resolved `$editor` path as five separate arguments in that order. Save and select **Restart**. If you used the CLI, restart the desktop app to load the shared configuration. [Codex MCP guide](https://learn.chatgpt.com/docs/extend/mcp?surface=app#connect-codex-to-an-mcp-server)

### Google CLI setup

**Personal Google accounts.** Google ended Gemini CLI access through free Gemini Code Assist for individuals, Google AI Pro, and Google AI Ultra on June 18, 2026. If you used one of those plans, follow Google's Antigravity CLI migration guide and check your account eligibility in its authentication guide. [Consumer transition notice](https://developers.google.com/gemini-code-assist/docs/deprecations/code-assist-individuals) · [Antigravity CLI migration](https://antigravity.google/docs/cli/gcli-migration/) · [Antigravity CLI authentication](https://antigravity.google/docs/install/#local-silent-keyring-sign-in)

Google documents local STDIO MCP for the terminal client `agy`. The desktop app has its own MCP setup, and the browser-based Antigravity Web is a separate surface. For any local setup, keep default tool approvals and give Xournal++ MCP one explicit notebook folder with `--root`. This project has not tested an Antigravity connection or authenticated Gemini tool prompts. [Antigravity CLI MCP documentation](https://antigravity.google/docs/mcp/#manage-mcp-servers-from-the-terminal-agy-mcp)

#### Gemini CLI with supported authentication

Use the legacy steps below only if your Gemini CLI authentication is still supported. Google lists eligible Gemini Code Assist Standard and Enterprise access on a separate retirement schedule, and paid Gemini API or Gemini Enterprise Agent Platform API keys as separate authentication options. Gemini API free-tier compatibility with Gemini CLI after the consumer transition is unverified. [Enterprise schedule](https://docs.cloud.google.com/gemini/docs/codeassist/sunset) · [Google's transition announcement](https://developers.googleblog.com/an-important-update-transitioning-gemini-cli-to-antigravity-cli/) · [Gemini CLI authentication](https://geminicli.com/docs/get-started/authentication/)

1. Install [Gemini CLI](https://geminicli.com/docs/get-started/installation/), Node.js 22.13+ and Xournal++ on the same Windows PC. Use the extracted v0.6.1 MCP ZIP, which includes `setup-gemini.mjs`.
2. In the PowerShell session where you [resolved the editor path](#resolve-the-windows-editor-path), change to the extracted MCP ZIP folder. Replace the example notebook path below with the absolute path to one existing folder. Omit `--root` and its value to try only the bundled examples.

   ```powershell
   node .\setup-gemini.mjs "$editor" --root "C:\Users\Student\Documents\Lecture notes"
   cd .\gemini-project
   gemini mcp list
   ```

3. Check that `gemini mcp list` shows `xournalpp`. This local discovery check does not send a model prompt. It can show **Disabled** until you trust the generated project folder. For **Disconnected**, verify the paths in `.gemini/settings.json` and that the ZIP is fully extracted. [Gemini MCP configuration](https://geminicli.com/docs/tools/mcp-server/)
4. With supported authentication, run `gemini` from the generated folder. Trust only that folder if prompted and keep default tool approvals. Use `/mcp` to confirm that `xournalpp` is connected, then ask “Use Xournal++ to read page 1 of my notebook” (give its filename, e.g. `circuits.xopp` for the bundled examples) and then “Create Gemini practice.xopp with an editable text layer in my selected folder.” Review each requested action and choose one-time approval when prompted. Open the new file in Xournal++ to check its text. For local live edits, follow [Live editing on Windows](#live-editing-on-windows) and try Undo. To preview and confirm individual edits, use [Edit open pages](#edit-open-pages).

The helper registers exactly one notebook root. An explicit folder replaces the bundled examples. Run it again from the extracted folder to check the same setup. It stops if the project settings differ. To disconnect, close the session and remove the generated project settings. This setup uses local STDIO. Browser integration is a separate project.

### Claude Desktop

Follow the [Claude Desktop instructions in the tagged MIT v0.6.0 README](https://github.com/Eugeniouo/xournalpp-mcp/blob/v0.6.0/README.md#claude-desktop). Use the [v0.6.0 MCPB](https://github.com/Eugeniouo/xournalpp-mcp/releases/download/v0.6.0/xournalpp-mcp-0.6.0-win-x64.mcpb) for the extension, or the [v0.6.0 Windows ZIP](https://github.com/Eugeniouo/xournalpp-mcp/releases/download/v0.6.0/xournalpp-mcp-0.6.0-win-x64.zip) for manual `claude_desktop_config.json` registration. For manual registration, use `dist\cli.js` from that ZIP. In either Claude Desktop setup, use the [resolved editor path](#resolve-the-windows-editor-path) for the executable. For live editing, this is the wrapper in the portable folder. The same ZIP provides the examples and `install-plugin.ps1`. Use its installer for the editor plugin, including [live editing](https://github.com/Eugeniouo/xournalpp-mcp/blob/v0.6.0/README.md#live-editing-on-windows).

### Check the connection

In Codex, type `/mcp` to check the connection. In Claude Desktop, open **+ → Connectors** from the chat box. If you chose `examples` as your notebook folder, ask either client to “Find `circuits.xopp` and show me page 1.” This checks both notebook access and rendering through Xournal++.

### Edit open pages

Install the Lua plugin if you want to share an open page or apply edits in Xournal++. In PowerShell, run `.\install-plugin.ps1` from the extracted ZIP folder for the release you registered. You can also copy `plugin\XournalppMcp` into `%LOCALAPPDATA%\xournalpp\plugins`. In Xournal++, open **Plugin → Plugin Manager**, enable **XournalppMcp**, and restart the editor. [Xournal++ plugin guide](https://xournalpp.github.io/guide/plugins/plugins/#plugin-manager)

### Live editing on Windows

Use the [Xournal++ 1.3.8 AMD64 portable editor](#install-on-windows) and the [resolved portable wrapper path](#resolve-the-windows-editor-path). Run `.\install-plugin.ps1` from the Windows ZIP for the same release as the registered MCP server or bundle. Register one existing notebook root and point the client at the portable editor's `xournalpp-wrapper.exe`. Open a saved notebook by its canonical drive-letter path. Request live editing in the client, then approve the displayed file, root and linked PDF path if present in **Plugin → Xournal++ MCP: Start live editing**. The local session stays active until Stop or client disconnection. See [Using a live session](#using-a-live-session) and [bridge path requirements](docs/editor-session.md#windows-setup).

### Optional build from source

With Node.js 22.13 or newer installed, run the following from the repository checkout in PowerShell.

```powershell
npm.cmd ci
npm.cmd run build
.\scripts\install-plugin.ps1
```

In Xournal++ enable the plugin if needed and restart the editor. Use the Codex setup above with `dist\cli.js` and your notebook folder from the checkout. Restart the client after updating its settings.

## Install on Linux

For x86-64 Linux with glibc, install x64 Node.js **22.13 or newer** and Xournal++ (tested with 1.3.8). The archive includes the compiled server, runtime packages, public examples and optional Lua plugin. Installation runs offline with Bash and standard GNU utilities. Debian trixie and Ubuntu are the tested configurations. Other distributions, musl and ARM builds remain unverified.

Debian 13 (trixie) ships Node.js 20.19.x. Follow [the user-local Node.js LTS setup](#use-a-user-local-nodejs-lts) before running the installer on a stock Debian 13 system.

For Claude Code, follow the [tagged MIT v0.6.0 Linux instructions](https://github.com/Eugeniouo/xournalpp-mcp/blob/v0.6.0/README.md#install-on-linux) with the [v0.6.0 Linux archive](https://github.com/Eugeniouo/xournalpp-mcp/releases/download/v0.6.0/xournalpp-mcp-0.6.0-linux-x64.tar.gz) and its [checksum](https://github.com/Eugeniouo/xournalpp-mcp/releases/download/v0.6.0/xournalpp-mcp-0.6.0-linux-x64.tar.gz.sha256). That archive includes the matching examples and plugin.

1. For Codex, download the v0.6.1 Linux archive and matching checksum from the [v0.6.1 assets](https://github.com/Eugeniouo/xournalpp-mcp/releases/tag/v0.6.1#assets) into an empty folder.
2. From the folder containing the two downloaded files, run:

   ```bash
   sha256sum -c xournalpp-mcp-0.6.1-linux-x64.tar.gz.sha256
   tar -xzf xournalpp-mcp-0.6.1-linux-x64.tar.gz
   cd xournalpp-mcp-0.6.1-linux-x64/
   ./install.sh
   ```

3. For client setup, run the installer again with one **existing absolute notebook directory** of your choice. For a first test with public data, make a scratch copy:

   ```bash
   notes=$(mktemp -d "$HOME/xournalpp-demo.XXXXXXXX")
   cp app/examples/circuits.xopp "$notes/"
   ./install.sh --client codex --root "$notes" --plugin
   ```

   For an AppImage outside PATH, set `XOURNALPP_EXECUTABLE` to its absolute executable path first. Run the printed registration command in Bash from your client project and check `codex mcp get xournalpp`. For an existing registration, inspect it first and preserve any custom roots and bridge settings when updating its server path. Ask the connected client to show page 1 of `circuits.xopp`.

4. For manual editing, enable **XournalppMcp** in **Plugin → Plugin Manager**, restart Xournal++, open the scratch notebook and choose **Share current page**. The client can now prepare a preview for you to confirm in the editor. Omit `--plugin` for notebook-only use.

**Upgrade and removal.** Each version installs under `${XDG_DATA_HOME:-$HOME/.local/share}/xournalpp-mcp/<version>/`. Repeating an identical install is safe. Install a new version alongside the old one and update the client to use its printed command and your chosen root. To roll back, point the client back to the previous version. If the plugin differs, move its existing directory aside before installing the new one. Restore that copy when rolling back.

To remove a version, disconnect its client registration and run `./install.sh --uninstall` from the matching extracted archive. It moves the matching server to the backup path it prints and stops on conflicts. Delete the backup after checking it. For full plugin removal, disable it, restart Xournal++ and move `${XDG_CONFIG_HOME:-$HOME/.config}/xournalpp/plugins/XournalppMcp` aside. Notebook folders and bridge state stay in place.

### Use a user-local Node.js LTS

In Bash, use the latest 24.x LTS version listed in the [official Node.js downloads](https://nodejs.org/en/download). Replace the example version below if needed. Run this in a download directory with `curl`, `tar` and `sha256sum` available.

```bash
node_version=v24.24.0
node_archive="node-$node_version-linux-x64.tar.gz"
node_url="https://nodejs.org/dist/$node_version"
node_dir="$HOME/.local/opt/node-$node_version-linux-x64"

curl -fsSLO "$node_url/$node_archive" &&
  curl -fsSLO "$node_url/SHASUMS256.txt" &&
  awk -v name="$node_archive" '$2 == name' SHASUMS256.txt | sha256sum -c - &&
  mkdir -p "$node_dir" &&
  tar -xzf "$node_archive" -C "$node_dir" --strip-components=1 &&
  export PATH="$node_dir/bin:$PATH" &&
  command -v node &&
  node --version
```

After the checksum passes and `node --version` shows the LTS version, run `./install.sh` from the extracted Xournal++ MCP archive in the same shell. The `PATH` change applies to that shell. For a later installer run, export the same `PATH` again. The printed registration command uses the absolute path to Node.js, so keep that directory while the client uses it.

## Linux source setup

Use Node.js 22.13 or newer, npm, Git and Xournal++ with its native renderer. For Codex, follow the steps below. If you already have an `xournalpp` registration, inspect it with `codex mcp get xournalpp` and keep your existing notebook roots and bridge settings.

For Claude Code from source, clone with `git clone --branch v0.6.0 https://github.com/Eugeniouo/xournalpp-mcp.git`, then build and register from that checkout using the [tagged v0.6.0 source instructions](https://github.com/Eugeniouo/xournalpp-mcp/blob/v0.6.0/README.md#linux-source-setup).

```sh
git clone https://github.com/Eugeniouo/xournalpp-mcp.git
cd xournalpp-mcp
npm ci
npm run build
renderer=$(command -v xournalpp)  # or set renderer to an absolute AppImage executable path
notes="$PWD/examples"
bridge="${XOURNALPP_MCP_BRIDGE:-${XDG_STATE_HOME:-$HOME/.local/state}/xournalpp-mcp}"
```

The default root contains only public examples. To use your own notebooks, set `notes="/absolute/path/to/My Notebooks"` to one existing directory before registering. Run the Codex commands from the checkout in the same shell.

**Codex CLI**

```sh
codex mcp add xournalpp --env "XOURNALPP_MCP_BRIDGE=$bridge" -- \
  "$(command -v node)" "$PWD/dist/cli.js" --root "$notes" --xournal "$renderer"
node scripts/check-codex-tools.mjs
```

The check lists three write tools.

With the examples root selected, open a fresh client session and ask “Find `circuits.xopp` and show me page 1.” The public example has a sentence about Kirchhoff’s current law and a blue stroke. Keep the checkout at the registered path.

For live editing, run `scripts/install-plugin.sh --dry-run` to see the destination, then `scripts/install-plugin.sh` as your normal user. The helper copies the two plugin files to `${XDG_CONFIG_HOME:-$HOME/.config}/xournalpp/plugins/XournalppMcp/`. An identical installation can be reused. For a conflict, review and move the existing plugin directory aside before retrying. Enable **XournalppMcp** in **Plugin → Plugin Manager** and restart Xournal++. [Xournal++ plugin guide](https://xournalpp.github.io/guide/plugins/plugins/#installation-folder) · [File locations](https://xournalpp.github.io/guide/file-locations/)

Start the MCP server before sharing. It initializes `${XDG_STATE_HOME:-$HOME/.local/state}/xournalpp-mcp`. If you use `XOURNALPP_MCP_BRIDGE`, set the same absolute directory in the editor environment and the MCP registration.

Open a saved scratch copy of `circuits.xopp`. Choose **Plugin → Xournal++ MCP: Share current page**, request a preview of a text label, then choose **Apply drawing** and confirm the page and layer. Use **Edit → Undo** to remove the label. Each capture accepts one draft. Choose **Share updated page** in the success dialog to continue drawing on the same page. Ask the assistant to read the updated shared page before preparing the next edit. **Done** finishes without sharing again. After Undo, share again for a preview of the reverted page. For an untitled page, save the notebook, share again and prepare a fresh draft before applying.

### Live editing on Linux

For Claude Code, use the v0.6.0 archive and follow its [tagged Flatpak setup](https://github.com/Eugeniouo/xournalpp-mcp/blob/v0.6.0/README.md#live-editing-on-linux).

The v0.6.1 Linux archive can use the official Xournal++ Flatpak, which includes LuaGObject for its own Lua runtime. The installer still needs x64 Node.js 22.13 or newer. On stock Debian 13, follow [the user-local Node.js LTS setup](#use-a-user-local-nodejs-lts) first. With Flathub configured, run the following from the extracted Linux archive, using one existing notebook directory:

```bash
flatpak install --user flathub com.github.xournalpp.xournalpp
./install.sh --flatpak --client codex --root "$HOME/Notes"
```

Run the printed registration in your client project, then restart the editor and open a saved notebook from that directory in the **Flatpak**. Ask the client to start live editing the file. Choose **Plugin → Xournal++ MCP: Start live editing** and approve the displayed file, root and linked PDF path if present. The plugin starts enabled on a fresh install. If you previously disabled it, enable it in Plugin Manager. Choose a notebook directory visible at the same path on the host and in the editor, such as `$HOME/Notes`. The installer checks directory identity and uses the Flatpak desktop profile. With an existing registration, preserve your chosen root and use the printed bridge, renderer and temporary directory. [Official Flatpak installation](https://xournalpp.github.io/installation/linux/) · [Flathub package manifest](https://github.com/flathub/com.github.xournalpp.xournalpp/blob/8b53b53f33d42e074bed5965b68de13cfb543ff3/com.github.xournalpp.xournalpp.yaml)

For a native editor with LuaGObject already installed for its Lua ABI, use the existing `--plugin` installer. **Live editing status** in the plugin checks the binding inside the editor process.

### Using a live session

On Windows x64 or Linux, until you stop live editing or the client disconnects, the local stdio client can read the current page and add native drawings to that file in the approving window. For example, ask “Label the junction,” then “Add an arrow beside that label.” Each edit uses a fresh page capture. Use **Edit → Undo**, **Live editing status** or **Stop live editing** in the editor. Opening B pauses access; returning to the approved path A resumes it while the connection remains active. Starting a new MCP connection requires fresh approval. Saving remains a separate editor action. Linked PDF pages can be annotated in the same live grant when a regular PDF file inside the chosen root is displayed and approved. Unverifiable PDF or image backgrounds and full-page insertion use the manual workflow. For an untitled notebook, save it first and share a fresh capture before applying an edit. [Runtime requirements and verification](docs/editor-session.md)

Without LuaGObject, **Apply drawing and share updated page** combines acceptance and the next capture in one editor action. **Stop sharing** revokes that manual capture.

## Use a browser chat manually

For direct connections, see the [browser account requirements and source-only Linux/X11 experiment](docs/browser-connectors.md). The v0.6.1 installers provide the manual browser workflow below.

The v0.6.1 Windows ZIP and Linux archive include a local handoff helper for chats that accept images. This workflow runs without an MCP client registration. Choose the plugin install that matches your editor.

- **Windows** — run `.\install-plugin.ps1` from the extracted ZIP.
- **Native Linux editor** — run `./install.sh --plugin` from the extracted Linux archive.
- **Flathub Xournal++ on Linux** — run `./install.sh --flatpak` from the extracted Linux archive. Copy the absolute path printed after `Flatpak bridge:`. In the host Bash shell where you run the handoff commands, set `export XOURNALPP_MCP_BRIDGE="/absolute/path/from-the-installer"` using that exact path. Use the same value for `init`, `export`, and `import`, including in any new terminal. Keep the saved notebook in a folder the Flatpak editor can already open.

Enable **XournalppMcp** in **Plugin → Plugin Manager** if needed and restart Xournal++. Run the handoff commands from the folder containing `dist`. On Linux, use the directory before `/dist/cli.js` in the installer’s **Installed server** line. On Windows it is the extracted ZIP folder.

1. Run `node dist/handoff.js init` once. Open a saved notebook, select the page and choose **Plugin → Xournal++ MCP: Share current page**.
2. Run `node dist/handoff.js export "scratch"`, replacing `scratch` with an existing private folder. Open the capture folder printed by the command. Review **page.png**, manually attach that image to your chosen chat, and paste **prompt.txt** together with your question.
3. Save the raw JSON reply as **reply.json**. Run `node dist/handoff.js import "capture-folder" "path/to/reply.json"` using the printed capture folder and your reply file. Open **preview.png** in the capture folder.
4. In Xournal++ choose **Plugin → Xournal++ MCP: Apply drawing**. Check the notebook, page, layer and object counts, then choose **Apply** or **Cancel**. Use **Edit → Undo** to remove the inserted text and ink batches.

Only native text labels and straight pen strokes are accepted (up to 32 items, 32 KiB of JSON). The helper operates offline. You choose what to send to the chat and can remove the scratch folder afterward. If the capture expires after 15 minutes, you change the target, or a different draft is already pending, share again and generate a response for the new capture. Chat image support and response quality depend on the provider and plan.

## Work from chat

| Task | How it works |
| --- | --- |
| Create a notebook | `create_notebook` saves a new `.xopp` with editable text, strokes, filled polygons and named layers. It reports a conflict if a different file already uses the name. |
| Find and read notes | Search filenames or typed note text. Read page images to interpret handwriting and PDF backgrounds. |
| Live edit a saved page | Approve one saved notebook in a local stdio session, then use `read_live_page` and `apply_live_drawing` for native annotations without separate editor confirmation. Use Stop and Undo in the editor. |
| Manually edit an open page | Choose **Plugin → Xournal++ MCP: Share current page**. Ask the assistant for a drawing, then choose **Apply drawing** in Xournal++ to confirm the named page and layer. Use the editor's Undo to remove the inserted batches. |
| Insert a full page | Share a page in the target notebook. Ask for a new page or import a vector example with `prepare_insert_page`. Review the PNG, then choose **Plugin → Xournal++ MCP: Insert prepared page** and confirm. The page goes immediately after the shared page. |

Try asking “Insert page 1 of `energy.xopp` after the page I shared.” The source notebook must be inside a configured root. Preparing a preview also works with an untitled notebook. To apply it, save the notebook, share it again, and request the draft for the new capture.

If **Insert** opens a background chooser or reports an interrupted edit, dismiss the message, cancel the chooser, and inspect the notebook. In Xournal++ 1.3.8, open **Journal → Configure Page Template**, clear **Copy current page background instead**, and choose **Plain**. Return to the intended page, choose **Share current page** again, and prepare a fresh draft before using **Insert prepared page → Insert**. This works between linked PDF pages and keeps their backgrounds. To remove the entire inserted page, use **Edit → Undo** through the layer and size changes until **Undo: Page inserted** has run. [Automatic live page insertion is tracked in #43.](https://github.com/Eugeniouo/xournalpp-mcp/issues/43)

Page insertion supports 24 content layers, 6,000 elements and 200,000 stroke points within a 4 MiB draft. Imported pages support plain solid paper, solid pen strokes with fills or pressure data, and positioned text. The editor adds a bottom layer for the paper color. Page and layer changes have separate native Undo steps.

The pilot reads standard gzip `.xopp` files. The assistant receives the pages it requests. Its model provider can process those pages in the cloud when your client uses a cloud model.

## Verification

| Surface | Verification |
| --- | --- |
| Xournal++ 1.3.8 on Windows x64 | Native previews, manual capture and drawing. The official portable editor on Windows Server 2025 x64 passed two-editor local stdio live editing, clean and hard disconnect, linked-PDF annotation, stale-page rejection, manual Save, Undo, Pause and Stop. Windows 11 live editing remains unverified. [Test scope](docs/editor-session.md#verification) |
| Codex | Tool discovery verified through the local app server. |
| Gemini CLI 0.73.0 | Local discovery verified on Linux and Windows x64, including the bundled v0.4.0 and v0.5.0 helpers with a Unicode vault path. An independent MCP SDK client created and read an editable notebook. Authenticated Gemini chat and its approval dialog remain unverified. |
| Obsidian on Windows x64 | With Obsidian 1.15.1, the independent Xournalpp plugin 1.2.1 and the v0.3.0 ZIP, an open PDF embed refreshed after a confirmed page insertion and native Undo. [Synthetic vault setup and checks](test/obsidian-windows.md) |
| Claude Desktop | The Windows MCPB manifest and the server extracted from the bundle are tested. Interactive verification remains open. |
| Debian trixie, X11 | Xournal++ 1.3.8 (official x86_64 AppImage), Node 24.22.3. Both native rendering tests passed. Codex discovered the write tools. The GUI applied a text label to a shared public notebook. Its saved XML contained a native text element, and Undo removed it. |
| Community Linux report | On Debian trixie, Openbox/X11, Xournal++ 1.3.5+dev (GTK4) and Node 20.19, cou645 (stemsee) reported 13/13 tests, reading handwriting with Claude Code and applying editable text. [Original report](https://github.com/xournalpp/xournalpp/discussions/7976#discussioncomment-20315163) |
| Other environments | Server tests run in macOS and Ubuntu CI. CI verifies Flatpak live editing and linked-PDF annotation with Xournal++ 1.3.8 on X11 and virtual Weston/Wayland. macOS live editing, physical Wayland desktops, tablet input and Snap live editing remain unverified. [Test scope](docs/editor-session.md#verification) |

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

[Architecture](docs/architecture.md) · [Contributing](CONTRIBUTING.md) · [MITNC-1.0](LICENSE)

An independent project for the official Xournal++ editor.
