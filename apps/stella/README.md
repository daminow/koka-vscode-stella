# Stella for VS Code

Install the Stella VSIX with **Extensions → … → Install from VSIX**. Open a local folder containing a `.stella` file. In a trusted folder the extension starts its bundled language server. Hover over a variable to see its type, press F12 on a reference to open its declaration, or open **Stella syntax tree** in Explorer. Select a tree node to highlight its source. With multiple folders, use **Stella: Restart Language Server** and select the folder to analyze.

The grammar and snippets work in restricted mode. Semantic features require a trusted local desktop workspace. The coverage follows the bundled Stella implementation. The server checks the version and content digest of the active document before returning a tree. A change invalidates previous selections. Use **Stella: Refresh Syntax Tree** to request the current version.

## Learn Stella

Run **Stella: Open Learning Guide** from the Command Palette for three short lessons and the error guide. Error codes in **Problems** open the included explanations. The status item opens actions for a missing folder, Restricted Mode or a server failure.

## Find All References

Right-click a function or binding name and select **Find All References**. Stella resolves usages within the open file, including unsaved edits. Each Stella file is a separate program. Identical names in other functions do not contribute results.

## Use the historical definition server

Set **Stella › Definition Engine** to `reference-0.1.3` in User Settings and run **Stella: Restart Language Server**. F12 in an open Stella document uses the original Stella 0.1.3 binary shipped in the VSIX. The bundled analyzer provides type hover, type diagnostics, and the syntax tree. The reference request receives the current buffer, including unsaved edits, in a short-lived process with a private temporary directory.

## Build

Use Koka 3.2.9, a build Node satisfying the locked packages' engines, and the distributed `@koka-vscode/sdk` archive. In this directory run:

```sh
npm ci --ignore-scripts
STELLA_SDK_ARCHIVE=/path/to/koka-vscode-sdk-0.1.0.tgz npm run build
npm run test:ipc
npm run package
```

Set `KOKA_COMPILER` if the compiler is outside PATH. The build downloads a pinned Stella source archive and verifies SHA-256. For an offline build with installed dependencies, set `STELLA_SOURCE_ARCHIVE` to that same archive. The VSIX lands in the repository's `outputs/release` directory. It contains the Koka runtime, SDK host adapter, server, grammar, and snippets. The installed extension runs without a compiler.

The language implementation and editor assets are adapted from [stella-experiment](https://github.com/aabounegm/stella-experiment/tree/313051f622fefa8512c21ce1c7d1a4adfbaddd2c). The associated MIT license and bundled dependency notices are in `assets` inside the VSIX.
