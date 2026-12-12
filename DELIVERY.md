# Koka / Stella portable delivery

Open this directory as the project root. It contains the installable Stella extension, both public SDK archives, source code, examples, fixtures, the pinned Stella input archive, and verification records. The package files in `outputs/release/` retain the hashes recorded in `outputs/release/acceptance.json`.

## Install and try Stella

Start with the [student guide](docs/ru/stella/README.md) or the [teacher notes](docs/ru/teachers/README.md). The classroom ZIP brings the VSIX, lessons and offline checker together.

Install [`outputs/release/stella-koka-0.3.0.vsix`](outputs/release/stella-koka-0.3.0.vsix) through **Extensions → … → Install from VSIX** in VS Code Desktop. Open this directory as a trusted local folder, then open [`apps/stella/test/fixtures/identity.stella`](apps/stella/test/fixtures/identity.stella). Use F12 on `identity(x)`, hover over `n` for its type, and open **Stella syntax tree** in Explorer. Use **Find All References** on `value` in [`references.stella`](apps/stella/test/fixtures/references.stella) to see the locations in its own function. Open [`wrong-type.stella`](apps/stella/test/fixtures/wrong-type.stella) to see the type error.

The supported first release is macOS arm64 with VS Code 1.110.1 or 1.150.0, a local Extension Host, `file` documents, and one selected workspace folder. In an untrusted folder, language recognition, grammar, and snippets work without starting the server. The bundled server provides type hover and diagnostics on both definition engines. The separate server SDK provides a Koka hover-handler prototype over stdio LSP.

## Build from the source here

Install Koka 3.2.9 with its matching standard library and JavaScript runtime, Node.js, npm, and Python 3. The lockfile pins the Node dependencies. Run from this directory:

```sh
cd apps/stella
npm ci --ignore-scripts
STELLA_SDK_ARCHIVE="$PWD/../../outputs/release/koka-vscode-sdk-0.1.0.tgz" \
STELLA_SOURCE_ARCHIVE="$PWD/../../inputs/stella-source-313051f.tar.gz" \
KOKA_COMPILER="$(command -v koka)" npm run build
npm run test:ipc
npm run package -- --out ../../outputs/rebuild
```

The pinned source input is checked against SHA-256 `6b8d57d3e3ff187cea0d062e32738bd51a8c64aea03beb6a3341af6a2612681f`. The rebuild goes to `outputs/rebuild` so it does not replace the accepted VSIX. The compiled extension runs without Koka or npm. Repeated assembly from the verified build produced the same VSIX bytes. The check is recorded in [`verification/rebuild.json`](verification/rebuild.json).

## Check Stella from the terminal

Run the packaged checker with Node 22 or later. Each `.stella` argument is a separate program. It uses the same bounded parser and diagnostics as the editor.

```sh
node outputs/release/stella-check-0.3.0.cjs docs/ru/stella/lessons/01-first.stella
```

Use `--json` before the filenames for structured results. Exit codes are 0 for successful checks, 1 for language errors, and 2 for invalid usage or file errors.

## Use the SDKs independently

- [`packages/vscode-sdk/README.md`](packages/vscode-sdk/README.md) documents the client SDK. [`examples/document-command/README.md`](examples/document-command/README.md) shows a second extension, with its Koka application in `document-report.kk`. Its original and edited VSIX packages are in `outputs/release/`.
- [`packages/stella-server-sdk/README.md`](packages/stella-server-sdk/README.md) documents the server SDK. [`examples/server-consumer/README.md`](examples/server-consumer/README.md) shows a Koka hover handler over stdio LSP. Its changed-handler smoke result is in [`outputs/release/server-sdk.json`](outputs/release/server-sdk.json). The [Terms extension](examples/terms/README.md) uses both distributed SDKs for a second language.

The copied example runner accepts a source snapshot without Git metadata. It uses the same client SDK archive; the fresh compiler and Node result is in [`verification/client-consumer.json`](verification/client-consumer.json). The host receipts cover the packaged Stella VSIX, both definition modes, the original-server control, and both independent extension VSIX packages. Run `python3 apps/stella/scripts/verify_release.py --macos-only` for this candidate to cross-check the package hashes, host receipts, SDK evidence, and server extracted from the VSIX.

The implementation plan is [`outputs/koka-stella-implementation-plan-final.md`](outputs/koka-stella-implementation-plan-final.md). The test matrix and accepted limitations are in [`STATUS.md`](STATUS.md) and [`apps/stella/VERIFICATION.md`](apps/stella/VERIFICATION.md).

## Stella 0.1.3 compatibility

In User Settings, select `reference-0.1.3` for `stellaKoka.definitionEngine` and restart the Stella language server. Press F12 on `identity(x)` to use the original binary. Hover over the argument and open `wrong-type.stella` to verify type information and diagnostics from the bundled analyzer in the same editor session.

The original 0.1.3 binary resolves the definition but returns empty type hover and type diagnostics on the control programs when run by itself. The installed compatibility mode combines its definition provider with the bundled analyzer. Release verification checks both modes and compares the embedded reference bytes against the original archive. See [the comparison](outputs/release/acceptance.json).
