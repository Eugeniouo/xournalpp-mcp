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

The plugin guide suggests optional LuaGObject bindings for timers. In the tested Linux AppImage, `pcall(require, "lgi")` returned `false` with `module 'lgi' not found`. The Windows AMD64 portable archive includes Lua 5.5 and a LuaGObject DLL. Its event loop was not tested in a running Windows editor. A working timer would still need the editor to identify the authorized document at the instant of capture and mutation. [Plugin guide](https://xournalpp.github.io/guide/plugins/plugins/#using-lua-modules) · [1.3.8 packages](https://github.com/xournalpp/xournalpp/releases/tag/v1.3.8)

An upstream document-generation token scoped to the editor window, renewed on New, Open, Close and Save As, plus a cancellable main-loop callback, would allow the plugin to bind a grant to one open instance. Until then, the explicit editor action verifies the target and rendered page immediately before adding native objects. Untitled notebooks still require Save As and a fresh share before mutation.
