# Editing the current page in Xournal++ 1.3.8

After the first Share, **Apply drawing and share updated page** accepts one prepared drawing and publishes a fresh capture. Each use is a deliberate editor action. The MCP client can request the updated PNG and prepare the next draft. **Stop sharing** invalidates this window’s current capture for future reads and applies. A client that already received an image retains its copy.

## Why a background session needs editor support

A persistent grant must end when the user closes the authorized document, including when they immediately reopen the same file. A filename can identify the file on disk, but both opens have the same filename. A plugin-local token identifies the plugin instance, which can survive document replacement.

On Linux/X11, a diagnostic callback in the official x86-64 AppImage recorded these results from the same plugin instance. The counter lived in a local Lua variable. Each call returned the top-level keys `currentPage`, `pages`, `pdfBackgroundFilename` and `xoppFilename`.

| Callback | Editor action | `xoppFilename` |
| --- | --- | --- |
| 1 | Open the synthetic notebook | `/workspace/probe25/notes/test.xopp` |
| 2 | File → New | Empty |
| 3 | File → New again | Empty |
| 4 | Open the original file again | `/workspace/probe25/notes/test.xopp` |

The editor has a C++ document lifecycle listener, but 1.3.8 exposes neither a document-generation token nor a replacement callback in its Lua API. Two changes between timer ticks can leave exactly the same observable state. The API also returns the same empty filename for distinct untitled documents. [Tagged Lua API](https://github.com/xournalpp/xournalpp/blob/v1.3.8/plugins/luapi_application.def.lua) · [Editor lifecycle implementation](https://github.com/xournalpp/xournalpp/blob/v1.3.8/src/core/control/Control.cpp)

LuaGObject supports nonblocking GLib timers. The plugin guide also mentions the older `lgi` module. Separate runtime probes in the official Linux AppImage returned “module not found” for both `require("LuaGObject")` and `require("lgi")` on this host. The official Windows AMD64 portable ZIP contains `LuaGObject.lua`, the Lua 5.5 native binding and GLib overrides. Upstream also reports bundling LuaGObject on macOS. We did not run a Windows or macOS timer. A timer alone cannot detect a document replaced between callbacks. [Plugin guide](https://xournalpp.github.io/guide/plugins/plugins/#using-lua-modules) · [LuaGObject discussion](https://github.com/xournalpp/xournalpp/discussions/6875) · [1.3.8 packages](https://github.com/xournalpp/xournalpp/releases/tag/v1.3.8)

Upstream has proposed document, page, undo/redo and quit notifications. Those changes are still in a draft PR and absent from the tagged 1.3.8 plugin interface. [Proposed signal API](https://github.com/xournalpp/xournalpp/pull/4703) · [Hook design discussion](https://github.com/xournalpp/xournalpp/discussions/7067)

An upstream document-generation token scoped to the editor window, renewed on New, Open, Close and Save As, plus a cancellable main-loop callback, would allow the plugin to bind a grant to one open instance. Until then, the explicit editor action verifies the target and rendered page immediately before adding native objects. Untitled notebooks still require Save As and a fresh share before mutation.
