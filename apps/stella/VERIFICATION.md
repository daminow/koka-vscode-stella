# Stella workspace scope and verification

## Workspace and failure behavior

The extension launches the bundled Stella server in a child process. Each session allows one selected local workspace. The client filters synchronized documents and definition targets. The server enforces its own file boundary and rejects paths that resolve outside that workspace. The server reads the current editor text for unsaved documents. A syntax tree response carries the negotiated schema, document URI/version, content digest, server-session ID, and whether syntax recovery was necessary.

The tree uses UTF-16 offsets for selections and SHA-256 of the exact UTF-8 buffer for identity. Each tree operation permits at most 1 MiB of UTF-8 input, 2 MiB of serialized output, 10,000 nodes, and depth 128. The server admits one active tree per file and at most two overall. The parser also guards extreme delimiter nesting to protect the recursive upstream implementation. Syntax recovery yields a partial tree. A stale tree, unavailable server or exceeded budget is visible in the view. Restart the server from the command palette after repeated startup failures.

## Verify the release

Run `python3 scripts/host_matrix.py --help` for the two installed-editor checks, restricted profiles and reference-server check. Each run installs the VSIX from disk and activates it with a separate test driver. The original-server control substitutes the SHA-verified old binary in its own disposable profile. The installed reference mode uses the binary in the VSIX for F12 and checks the bundled type features in the same session. Both editor versions also resolve a reference in the unsaved buffer after restart. Then run `python3 scripts/verify_release.py --macos-only` to verify the macOS matrix for this candidate and compare archive hashes with the host receipts and exercise the server extracted from the VSIX.

The Windows workflow is available through **Run workflow** in GitHub Actions. It installs the same VSIX on Windows x64, with a pinned editor archive for each VS Code version. It runs the trusted bundled, restricted and reference definition profiles. The trusted profiles verify exact reference ranges for a shared parameter name in two functions, then repeat the lookup with a changed unsaved buffer. The IPC check also covers declaration inclusion, a closed document, an unused symbol, and invalid or out-of-scope requests.

Package generation publishes a completed build after compilation, license collection and a Koka runtime import check. A failed build leaves the prior generation available. Updating a dependency requires rebuilding both SDK consumers and repeating the host tests for the resulting bytes.

Run `node test/teaching.cjs` after building. It checks the three lesson programs, the corrected lesson, the exact range of each supported teaching error, a valid conditional, broken inputs and local lesson links. Installed profiles also check the first lesson's hover, the diagnostic help link and the guide command. Host timings record the installed test flow to its first successful hover and the edit-to-clear interval.
