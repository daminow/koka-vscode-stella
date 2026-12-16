# Stella server SDK 0.1.0

This prototype connects a synchronous Koka hover handler to a standard LSP client over stdio. The SDK includes the public `stella/server/hover` Koka module and a Node.js transport. It works with Koka 3.2.9 on `jsnode` and Node.js 22 or later.

Import `stella/server/hover` and implement an exported `hover(line : string, column : int) : string` function in your own Koka module. Compile it as a library with the extracted SDK directory on the include path. Import the compiler's `.mjs` output in a small Node.js entry point and pass the exported function to `serve({ hover })`. When the entry point owns default stdio, set `process.exitCode` to the resolved value and close `process.stdin` in `finally` so the process can exit while the client still has the pipe open.

The column uses UTF-16 units. `word-at` extracts an ASCII identifier under the given column. A handler returns plain hover text or the empty string for no result. Documents are held in memory for full-text synchronization, and shutdown or transport closure releases them. Write diagnostics to stderr to keep stdout available for LSP.
