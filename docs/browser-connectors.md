# Connecting a browser chat to one open notebook

A browser chat needs a route from the provider to Xournal++. Entering a laptop’s loopback URL in a cloud connector cannot establish that route. The v0.5.0 installer options are a local MCP client or the [manual browser handoff](../README.md#use-a-browser-chat-manually). The source tree also has a Linux experiment that tests the editor side of a direct connection.

## Browser availability

Checked against the providers’ guides on 2026-12-11. None of these rows has an authenticated browser acceptance run for Xournal++.

| Browser client | Who can connect | Route and authentication |
| --- | --- | --- |
| Claude | Free includes one custom connector. Paid plans also offer custom connectors. | Anthropic connects from its cloud to public HTTPS on port 443. Its connector guide documents OAuth and a connector-specific API key sent as a Bearer header. Free account setup and key entry still need a pilot. [Claude connector guide](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp) |
| Gemini Apps | US, age 18+, personal Google Account, History enabled, English. Add the app on the web. Work and school accounts are excluded from this consumer feature. | Google documents a deployed HTTPS MCP endpoint and OAuth for user-delegated access. Gemini allows entering registered client credentials when dynamic registration is unavailable. The loopback experiment implements only the API-key method. [Gemini Apps Help](https://support.google.com/gemini/answer/17209137?hl=en) · [Developer guide](https://developers.google.com/connected-apps/mcp) |
| ChatGPT web | Full custom MCP write tools require Business, Enterprise or Edu. Business admins/owners can create connections. Enterprise/Edu can delegate testing. A ChatGPT Free user has no documented full custom write path. | Use a reachable remote server with workspace-approved authentication, or associate a private Secure MCP Tunnel with the workspace. A Platform tunnel ID, a restricted runtime API key, tunnel permissions and a machine running the tunnel client are required. [ChatGPT custom MCP](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) · [Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels) |

OpenAI’s Responses API also accepts remote MCP servers. An API integration needs its own application and Platform credentials and incurs model usage charges. It does not install a connector into a student’s ChatGPT account. [Remote MCP tools](https://developers.openai.com/api/docs/guides/tools-connectors-mcp) · [API pricing](https://openai.com/api/pricing/)

## What the local experiment exercises

A standard MCP SDK client connects to a stateless Streamable HTTP resource on a random IPv4 loopback port. Both ends stay inside one test run. Each request requires a fresh session’s 256-bit connector key in the HTTP Authorization header. The harness keeps the key in memory. The resource accepts its exact Host and rejects requests carrying a browser Origin. This exercises the connector API-key option. An OAuth login, token issuer and client registration would be separate work. [MCP transport used by the SDK](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) · [MCP authorization](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization)

The local operator selects a saved file in one canonical root. The acceptance run selects a disposable copy of the bundled example. In that specific notebook, **Plugin → Xournal++ MCP: Start live editing** asks for one 15-minute grant. The client can then call two tools:

- `read_live_page` returns the displayed page as PNG with its capture ID, page number and dimensions. A remote provider would receive everything visible in that image.
- `add_label` inserts one bounded native text object at page coordinates from a fresh capture. It takes no path, notebook selector or save command. The editor checks the current file, page, layer and revision before inserting.

Switching notebooks pauses operations on the authorized file. Returning to that file can resume them. **Stop live editing** blocks both tools until the user grants a new local session. Native **Undo** removes the last insert. Disconnecting the harness closes its listener and discards its grant. Neither Stop nor disconnect recalls page images a recipient already received. The experiment is source-only and has no installer or externally reachable address.

## Reproduce the checks

With Node 22.13+ on Linux, run from the checkout:

```sh
npm ci
npm run build
node --test test/browser-session.test.mjs
```

For the editor acceptance, use a disposable Ubuntu 24.04 desktop profile with Xvfb, AT-SPI, python3-pyatspi and the user-installed Flathub Xournal++. From the same checkout run:

```sh
scripts/package-linux.sh
GDK_BACKEND=x11 xvfb-run -a -s '-screen 0 1280x1024x24' dbus-run-session -- scripts/check-flatpak.sh artifacts/*.tar.gz
```

The script installs the archive into that profile, opens two synthetic notebooks in separate editor processes, then runs the existing STDIO checks on A. With X11 explicitly selected, a fresh HTTP grant targets B. The harness checks that A’s saved bytes stay unchanged during those edits. The HTTP check exercises consent, two native labels, stale input, a user Save, Undo and Stop. It checks native text in the saved file and the rendered PNG after Undo. The [Linux archive workflow](https://github.com/Eugeniouo/xournalpp-mcp/blob/main/.github/workflows/linux-archive.yml) provides the OS setup. HTTP editor acceptance covers Linux/X11. The separate Wayland job exercises the two-instance STDIO path.

## Smallest next pilot

For a **Claude Free student**, a hosted HTTPS route is the missing component. Before a pilot, agree who will operate and pay for a stable HTTPS endpoint, TLS, availability and data handling. A single-owner outbound agent could route just these two tools to an active local grant. The relay must authenticate the agent and the connector separately, bind them to the same owner, and drop pending requests on revocation or disconnection. Keep page images, keys and request bodies out of relay logs. A student's laptop must be online with Xournal++ running. A persistent connector identity should survive successive short editor grants so the student need only connect their account once. Check the exact Free account setup before committing to this route.

For an **existing eligible ChatGPT workspace**, the official outbound tunnel avoids operating an inbound relay. The operator needs Platform Tunnels Read + Manage to provision it and Read + Use to run it. The local machine and tunnel client must stay online. Workspace subscription and admin time still apply; verify tunnel pricing and quotas with the organization. A required OAuth authorization server must itself be reachable. For Gemini, budget for the HTTPS endpoint plus a supported OAuth deployment. [OpenAI tunnel prerequisites and OAuth](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels) · [Google deployment guide](https://developers.google.com/connected-apps/mcp)

A separately authorized pilot should pair one person and one disposable notebook, show the provider and page-data disclosure before Start, and use that provider’s actual web UI to read a known page and insert two labels. Verify native Undo, Stop, reconnect isolation and rejection of a second owner before packaging the connector. A relay must expose only the approved tools. The existing full STDIO server also has notebook discovery and file operations and is unsuitable for forwarding wholesale.
