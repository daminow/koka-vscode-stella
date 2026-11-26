# Boundary review

## Async operation versus event stream

A request settles at most once. A subscription may emit many events until disposed. Do not apply the request's single-settlement guard to all events or retain a request continuation forever as an event listener.

Test both Promise to Koka and Koka to Promise. Koka's async entry point must not be assumed to return a JavaScript Promise; inspect its signature on the selected release. On 3.2.9 the main async handler returns unit.

Use a state machine with a cleanup handoff: setup may call back, throw, or observe cancellation before returning its dispose function. If cleanup was already requested, dispose the subsequently returned resource once. Dispose success, failure and cancellation paths; suppress late callbacks. Catch errors thrown while handling completion, not just errors from registration.

Cancel and dispose are distinct. Check a token that was already cancelled and cancellation during listener registration. Do not promise that cancellation rolls back external side effects. Retrying a read may be safe; retrying a write with unknown outcome requires an explicit idempotency contract.

Bound queues. Coalescing UI refreshes is different from dropping incremental document patches. Do not interfere with LanguageClient's synchronization stream.

## Server and document lifecycle

Await successful initialization before reporting running. A stop during start prevents a late start result from resurrecting the session. Distinguish stop/restart from terminal disposal. Never operate two independent retry loops.

Tie requests to client session, document URI, document-open generation and snapshot. Versions may repeat after reopening a document. A digest must be computed over the exact text with agreed encoding and no normalization. Server-side version checking must guard the parsed snapshot, not just the response envelope.

Diagnostics have their own contract. LSP publishDiagnostics.version is optional; client implementations differ. In client 9.0.1 versionSupport is false and the ordinary diagnostics middleware does not receive that version. Check the selected source before promising strict freshness. Do not register a competing diagnostics pipeline without replacing the original one deliberately.

UTF-16 positions are not Unicode code-point counts. Validate range order and bounds against the corresponding text. Keep file, untitled and remote schemes separate. For AST navigation use the validated stored URI/range, not arbitrary command arguments.

## Untrusted data and release tests

Validate response schemas and limit size, depth, nodes and work before further processing where possible. A post-receipt JSON check cannot prevent all IPC deserialization memory exhaustion. Keep this limitation explicit. Do not merge untrusted keys into options/prototypes or trust Markdown command links.

Audit server logs and LSP traces as well as application output; server messages may expose document paths or text. Preserve license notices. The release test must verify the exact VSIX, declared minimum VS Code and target runtime.

Sources: [LSP diagnostics](https://microsoft.github.io/language-server-protocol/specifications/lsp/3.17/specification/), [VS Code language servers](https://code.visualstudio.com/api/language-extensions/language-server-extension-guide), [client 9.0.1 source](https://github.com/microsoft/vscode-languageserver-node/blob/release/client/9.0.1/client/src/common/client.ts).

