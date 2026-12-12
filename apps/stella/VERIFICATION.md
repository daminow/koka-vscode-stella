# Stella workspace scope and verification

## Workspace and failure behavior

The extension launches the bundled Stella server in a child process. Each session allows one selected local workspace. The client filters synchronized documents and definition targets. The server enforces its own file boundary and rejects paths that resolve outside that workspace. The server reads the current editor text for unsaved documents. A syntax tree response carries the negotiated schema, document URI/version, content digest, server-session ID, and whether syntax recovery was necessary.

The tree uses UTF-16 offsets for selections and SHA-256 of the exact UTF-8 buffer for identity. Each tree operation permits at most 1 MiB of UTF-8 input, 2 MiB of serialized output, 10,000 nodes, and depth 128. The server admits one active tree per file and at most two overall. The parser also guards extreme delimiter nesting to protect the recursive upstream implementation. Syntax recovery yields a partial tree. A stale tree, unavailable server or exceeded budget is visible in the view. Restart the server from the command palette after repeated startup failures.

## Verify the release

Run `python3 scripts/host_matrix.py --help` for the two installed-editor checks, restricted profiles and reference-server check. Each run installs the VSIX from disk and activates it with a separate test driver. The original-server control substitutes the SHA-verified old binary in its own disposable profile. The installed reference mode uses the binary in the VSIX for F12 and checks the bundled type features in the same session. Both editor versions also resolve a reference in the unsaved buffer after restart. Then run `python3 scripts/verify_release.py` to compare archive hashes with the host receipts and exercise the server extracted from the VSIX.

Package generation publishes a completed build after compilation, license collection and a Koka runtime import check. A failed build leaves the prior generation available. Updating a dependency requires rebuilding both SDK consumers and repeating the host tests for the resulting bytes.
