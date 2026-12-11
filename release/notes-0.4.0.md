### Continue editing a shared page

After confirming a drawing in Xournal++, choose **Share updated page** to capture the result for your next edit. Choose **Done** to finish. Each draft still requires confirmation. For an untitled notebook, use **Save As**, then share the saved page.

### Bring one page to a browser chat

The Windows ZIP and Linux archive include an offline helper for chats that accept images. Share a saved page, export it to a private folder, then manually attach the PNG and paste the supplied prompt into your chat. Save the JSON reply and import it locally. Review the preview and confirm **Apply drawing** in Xournal++. Native Undo removes the inserted text and ink batches. [Commands and setup](https://github.com/Eugeniouo/xournalpp-mcp/blob/v0.4.0/README.md#use-a-browser-chat-manually)

The helper makes no network calls. It validates the capture identity and accepts 1–32 text labels or straight pen strokes in at most 32 KiB of JSON. The browser workflow uses manual file transfer and requires no MCP connection to the chat.

Tested in Xournal++ 1.3.8 on Linux/X11 with a synthetic notebook and a hand-authored response, including Cancel, native text and ink, and Undo. Windows and macOS editor UI and authenticated browser-model sessions were not tested for these features.
