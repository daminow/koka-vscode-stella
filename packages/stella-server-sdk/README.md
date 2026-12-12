# Stella server SDK 0.2.0

This prototype connects a synchronous Koka hover handler to a standard LSP client over stdio. The SDK includes the public `stella/server/hover` Koka module and a Node.js transport. It works with Koka 3.2.9 on `jsnode` and Node.js 22 or later.

Import `stella/server/hover` and implement an exported `hover(line : string, column : int) : string` function in your own Koka module. Compile it as a library with the extracted SDK directory on the include path. Import the compiler's `.mjs` output in a small Node.js entry point and pass the exported function to `serve({ hover })`. When the entry point owns default stdio, set `process.exitCode` to the resolved value and close `process.stdin` in `finally` so the process can exit while the client still has the pipe open.

The column uses UTF-16 units. `word-at` extracts an ASCII identifier under the given column. A handler returns plain hover text or the empty string for no result. Documents are held in memory for full-text synchronization, and shutdown or transport closure releases them. Write diagnostics to stderr to keep stdout available for LSP.

## Definitions and diagnostics

Version 0.2.0 adds two optional synchronous handlers to `serve({ hover, definition, diagnostics })`.

- `definition(text, line, column)` returns a same-document LSP range or `null`. The bridge validates the range against the current text and attaches the document URI. Line and column are zero-based, with UTF-16 columns.
- `diagnostics(text)` returns up to 100 items with a nonempty plain-text `message` of up to 512 characters and a valid `range`. The bridge publishes errors with the accepted snapshot version after opening or changing a document. Closing the document clears the errors.
- If a provider produces an invalid diagnostic list or throws, the bridge logs a generic error and clears the old diagnostic list. Definition requests with invalid provider results receive an LSP internal error.

The [Terms extension](https://github.com/daminow/koka-vscode-stella/tree/v0.3.0-rc.1/examples/terms) implements both providers in Koka over a small text format. Its adapter converts Koka results into validated LSP records. Existing hover handlers can still call `serve({ hover })`.
