# Runtime and test audit after scoped live editing

Baseline: `28132b2f293e5ad6bbc78dedcc964c57d49b7cf2`. The most important gaps were in the tests for a running editor session and for the actual content a drawing places on the page.

## Measurements

Physical lines include comments and blank lines. Counts use tracked files. The four public XOPP examples, documentation images, lockfile, generated JavaScript, installed dependencies and built archives are separate from the source counts.

| Area | Baseline | After |
| --- | ---: | ---: |
| TypeScript runtime, 12 modules | 1,409 | 1,408 |
| Lua editor plugin | 596 | 596 |
| Executable tests and fixture helpers, including Lua and Python | 795 | 880 |
| Packaging, installation, verification and example scripts | 465 | 470 |
| GitHub workflows | 269 | 269 |
| Example source under examples/source | 347 | 347 |
| Node tests with the native renderer available | 18 passed, 0 skipped | 19 passed, 0 skipped |
| Runtime lines / branches / functions executed | 91.85 / 78.78 / 87.42% | 93.84 / 79.88 / 88.74% |
| live.js lines / branches | 71.70 / 80.65% | 98.99 / 91.89% |
| handoff.js lines / branches | 96.34 / 46.15% | 98.78 / 58.33% |

Measured on Linux with Node 24.22.3 and TypeScript 5.9.3. Both revisions built and typechecked. The compiler checks unused locals and parameters. The project has no separate lint command. V8 coverage below measures emitted runtime JavaScript, including child processes. Lua callbacks, shell, PowerShell and the native editor need separate checks.

```sh
npm ci
npm run check
npm run build
XOURNALPP_TEST_EXECUTABLE=/absolute/path/to/xournalpp \
  node --experimental-test-coverage --test-coverage-include='dist/**/*.js' --test test/*.test.mjs
XOURNALPP_MCP_BRIDGE="$(mktemp -d)" lua5.4 test/plugin-continuation.lua
```

## Findings and changes

| Priority | Before | Change and evidence |
| --- | --- | --- |
| High | The Linux live test exercised offers, containment, consent, lock contention and Stop. It finished before acknowledging a single editor command. | A filesystem peer now checks the operation, deadline and uniqueness of each request ID, returns a specific capture and PNG, inspects the native label before reporting an applied outcome, and revokes consent while servicing a read. The client must reject that read even with an OK reply. |
| High | Handoff assertions accepted any draft containing the words “stroke” and “text”, and any preview different from the source PNG. | The real handoff CLI must produce the entire v1 draft with the correct capture, width, order, asymmetric coordinates and UTF-8 label. The test samples a painted pixel inside the line and a white pixel beyond it. It also preserves a conflicting protocol marker and preview file through retries. |
| Medium | The bridge owned both v1 geometry serialization and filesystem publication. Missing-file and conflict checks were repeated in four modules, some with unchecked casts. | Drawing serialization now sits beside its geometry and preview. Bridge still owns freshness, pending status, size limits and atomic publication. Bounded optional reads share one missing-file rule. Capture text retains fatal UTF-8 decoding and the live mailbox retains its existing string decoding. |
| Medium | The path resolver returned the input reference alongside the resolved file. The decoder copied it into every notebook. No consumer read that copy. | Traced every resolver and decoder use, including tests. Search constructs its own reference and read/open tools return the validated request reference. The resolver now returns the checked path directly. Scoped live requests use the same root and realpath checks. Module-only config and native types and the PNG byte limit have private visibility. |
| Medium | The package smoke test accepted any nonempty search response. | The extracted package must find the bundled energy notebook by filename and return the exact page number, notebook reference and Kirchhoff passage for a typed-text search through stdio. |

**Mutation check.** In isolated build copies, transpose the two label coordinates in the v1 serializer and run the handoff and live tests. On the baseline both tests passed. On the revised build two tests failed with the displaced native text: (8,5) instead of (5,8) in handoff and (27,11) instead of (11,27) in live editing. All three focused tests pass with the original implementation. The mutation is absent from the PR.

## Architecture and reachability

- **MCP and notebooks.** The stdio CLI owns the public schemas, annotations and client-facing errors. Configuration resolves roots. The library parses bounded gzip/XML and finds saved pages. Preview staging rewrites checked background references in a private copy. The editor adapter invokes Xournal++ for rendering and opening. Isolated baseline and revised stdio clients returned identical definitions for all 12 tools, identical page 2 data from circuits.xopp, and the same canonical path on a live request.
- **Native data.** Authoring compiles bounded layers, text and ink into native XML. Page insertion also imports existing native items and preserves their order, fills and pressure. Its v2 serializer handles layers and element batches. Drawing v1 has a smaller contract. The pilot tests inspect interleaved items, dense imported pages, linked backgrounds, retries and competing drafts. Two tests run real Xournal++ exports when the renderer is configured.
- **Editor and exchange.** Manual handoff prepares through Bridge. Live editing adds per-connection serialization, a single-file offer, short-lived commands and editor acknowledgements. Lua owns the last target and pixel checks and editor mutations. Its eight menu registrations name callbacks by string. Confirmation and continuation dialogs do the same, and GLib retains the timer closure. The host calls initUi. These are active entry points. Lua tests use a synthetic editor to cover Save As, cancellation, another window's capture, replay, symlink changes and expiry. They cannot establish actual editor rendering or Undo behavior.
- **Installers and release.** The shell scripts separate the app install from the opt-in plugin copy. The archive smoke test checks Unicode paths, a repeat install, a foreign-file conflict, uninstall and restore, stdio and an official native render. PowerShell packages the Windows ZIP and MCPB, with the plugin helper inside both. PR workflows extract the Windows packages, exercise the Linux tarball at the minimum Node version, and verify assembled checksums. Publishing and registry updates are gated separately. The catalog checker, example generators and PDF export checker are standalone developer entry points.

## Native acceptance

On Linux/X11, the official Xournal++ 1.3.8 trixie amd64 build with LuaGObject 0.10.5 opened a disposable copy of the public circuits notebook. One Start dialog named the saved file and root. A local SDK client used stdio to read, apply, read and apply. Xournal++ displayed both labels without another editor click. Saving produced native Sans text at (100,232) and (100,254). After native Undo and Save, only the first label remained. An apply using the pre-Undo capture was rejected. Stop prevented the next live read.

The same editor shared page 1 for manual handoff. A synthetic JSON response specified one label and one line. Cancel left the page unchanged. Apply on the same draft displayed both objects. The saved XOPP contained `Audit Ω` at (180,300) and a pen stroke of width 3 and color `#c12742ff` from (120,320) to (260,340). No authenticated chat was involved. The separate native PDF export check also verified the displayed page sequence across three synthetic saves.

## Remaining priorities

1. **Interrupted live requests.** Add a deterministic test for a command deadline with a late editor acknowledgement before changing timeout or retry behavior. A lost reply may follow a successful native mutation. Automatic replay would risk duplicating it. Also test a simultaneous hard exit of editor and server. Graceful shutdown cleans up the grant, but startup pruning skips directories and can leave an abandoned live capture on disk.
2. **Installer and editor coverage.** The Windows plugin helper uses Copy-Item -Force for its two plugin files. Linux refuses a differing installed copy. Windows packaging checks copied hashes in a clean destination. Add a test with a modified installed plugin before choosing a Windows upgrade or conflict policy. Windows package extraction and macOS Node CI exercise different paths from editor UI acceptance. Windows/macOS GUI, Wayland and authenticated clients were outside this run. Track live runtime deployment and platform work in [#28](https://github.com/Eugeniouo/xournalpp-mcp/issues/28).
3. **Bridge initialization.** Handoff init refuses conflicting markers, whereas server startup rewrites its protocol markers. Consolidating those paths would change recovery and conflict semantics. Decide on a migration policy and cover older directories before combining them.
