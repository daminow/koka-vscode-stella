# Koka / Stella portable delivery

Open this directory as the project root. It contains the installable Stella extension, both public SDK archives, source code, examples, fixtures, the pinned Stella input archive, and verification records. The package files in `outputs/release/` retain the hashes recorded in `outputs/release/acceptance.json`.

## Install and try Stella

Install [`outputs/release/stella-koka-0.1.0.vsix`](outputs/release/stella-koka-0.1.0.vsix) through **Extensions → … → Install from VSIX** in VS Code Desktop. Open this directory as a trusted local folder, then open [`apps/stella/test/fixtures/identity.stella`](apps/stella/test/fixtures/identity.stella). Use F12 on `identity(x)`, hover over `n` for its type, and open **Stella syntax tree** in Explorer. Open [`wrong-type.stella`](apps/stella/test/fixtures/wrong-type.stella) to see the type error.

The supported first release is macOS arm64 with VS Code 1.110.1 or 1.148.0, a local Extension Host, `file` documents, and one selected workspace folder. In an untrusted folder, language recognition, grammar, and snippets work without starting the server. The bundled server provides the type hover and diagnostics; the historical Stella 0.1.3 server was tested for protocol compatibility but did not provide those results on the fixtures. The separate server SDK is a small hover-handler prototype, not the full Stella language server.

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

The pinned source input is checked against SHA-256 `6b8d57d3e3ff187cea0d062e32738bd51a8c64aea03beb6a3341af6a2612681f`. The rebuild goes to `outputs/rebuild` so it does not replace the accepted VSIX. The compiled extension runs without Koka or npm. A fresh offline install and build from this copied directory passed; the rebuilt VSIX matched the accepted SHA-256 exactly. The check is recorded in [`verification/rebuild.json`](verification/rebuild.json).

## Use the SDKs independently

- [`packages/vscode-sdk/README.md`](packages/vscode-sdk/README.md) documents the client SDK. [`examples/document-command/README.md`](examples/document-command/README.md) shows a second extension, with its Koka application in `document-report.kk`. Its original and edited VSIX packages are in `outputs/release/`.
- [`packages/stella-server-sdk/README.md`](packages/stella-server-sdk/README.md) documents the server SDK. [`examples/server-consumer/README.md`](examples/server-consumer/README.md) shows a Koka hover handler over stdio LSP. Its changed-handler smoke result is in [`verification/server-consumer.json`](verification/server-consumer.json).

The copied example runner accepts a source snapshot without Git metadata. It uses the same client SDK archive; the fresh compiler and Node result is in [`verification/client-consumer.json`](verification/client-consumer.json). The existing host receipts cover the **unchanged** released VSIX and both independent extension VSIX packages; this copied source snapshot does not claim a new editor host run. Run `python3 apps/stella/scripts/verify_release.py` from this directory to cross-check the package hashes, host receipts, SDK evidence, and server extracted from the VSIX.

The implementation plan is [`outputs/koka-stella-implementation-plan-final.md`](outputs/koka-stella-implementation-plan-final.md). The test matrix and accepted limitations are in [`STATUS.md`](STATUS.md) and [`apps/stella/VERIFICATION.md`](apps/stella/VERIFICATION.md).

## Stella 0.1.3 compatibility

E1/E7 require the historical Stella 0.1.3 server from the pinned VSIX to return expression types and incompatible-type diagnostics. The original server resolves the definition. Its hover provider supports extension documentation, and its validator registers program and syntax checks. On the control programs it returns an empty response at the `Nat` and `Bool` expressions and publishes an empty diagnostics list for the incompatible return type. That requirement remains unmet for the pinned binary.

The released server returns `Nat` and `Bool` at the same positions and flags `flag` in the incompatible return. The release verifier runs both server binaries on the same corpus and checks their hashes against the corresponding editor receipts. See [the comparison](outputs/release/acceptance.json).
