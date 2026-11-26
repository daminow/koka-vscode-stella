---
name: koka-vscode-interop
description: Build or review the Koka to JavaScript boundary for VS Code extensions, including callbacks, resource ownership, LanguageClient integration and packaging. Use when those boundaries are involved, not for ordinary Koka algorithms or unrelated VS Code settings.
---
# Koka and VS Code integration

Keep application decisions in Koka and host mechanics in a small JS/TypeScript adapter. Use a verified compiler/backend pair. For toolchain work, apply the available koka-current-development skill; do not assume a static version from this file.

Read [boundary-contracts.md](references/boundary-contracts.md) for asynchronous or LSP changes. Implement the smallest real host scenario before expanding the wrapper API.

## Contracts that must be explicit

- Which values cross the boundary, their conversion, optional/null meanings, integer bounds, and malformed-input behavior.
- Which side owns a handle, when it closes, and what use after close does.
- Whether a callback returns synchronously, is one-shot, or is a repeated event.
- Where Koka handlers are installed for every external entry point.
- How exceptions, rejection, cancellation, timeouts and cleanup reach the caller.

A Koka record is not automatically a compatible JS object. Preserve method receivers. Return validated domain values, not unverified casts. Do not change global process behavior or generated runtime internals to hide an integration failure.

## Host integration

Use a supported LanguageClient for standard LSP features instead of duplicating document synchronization. Verify the exact client/server versions and capabilities. One component owns restart policy. A server process is not a security sandbox.

Check the actual package's minimum VS Code requirement; do not inherit the old extension manifest. Treat URI schemes, Workspace Trust, host location and filesystem access as an explicit support profile.

For custom AST requests, require a snapshot identity tied to the text actually parsed. A local request counter or a server echo of the requested version does not prove freshness. A legacy response without sufficient identity must not silently gain a strict freshness guarantee.

## Packaging and acceptance

Verify exports and module format from real compiler output. Externalize vscode, include required runtime assets, and test the installed VSIX without the source checkout or development tools. Do not patch generated files manually as a hidden build step.

Exercise both directions of the bridge, success and failure, cancellation/setup races, repeated events, stale responses, restart and disposal in the real host. Compiler-only or Node-only checks do not establish these properties. Report unresolved host tests instead of replacing them with mocks.

