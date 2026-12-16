# Koka VS Code SDK 0.1.0

This package supplies the Koka modules and JavaScript adapter used to build desktop VS Code extensions. It targets Koka 3.2.9 on `jsnode`. The editor provides `vscode` at runtime. Each extension supplies its own manifest and declares the minimum VS Code version required by its features.

## Build a consumer

1. Verify the SDK archive's SHA-256 against the release manifest and extract it in your build directory. The npm archive extracts into `package/`.
2. Add the extracted directory to the Koka compiler's include path. Keep the emitted ES modules and runtime imports together.
3. In your trusted JavaScript activation entry, import the compiled application with dynamic `import()`. Bundle the SDK's `host.cjs` or copy it and `language-session.cjs` into your extension at the path the entry requires. Keep the Koka runtime as emitted ES modules.
4. Package the extension and load it in a desktop Extension Host. Change the formatting expression in your `.kk` entry, rebuild from the same SDK archive and check the changed command result.

```sh
mkdir -p build/sdk
tar -xzf koka-vscode-sdk-0.1.0.tgz -C build/sdk
koka --target=jsnode -j1 -O2 --library \
  --include=src --include=build/sdk/package --outputdir=dist/koka \
  src/document-report.kk
```

The release's `examples/document-command` directory provides the application, minimal manifest, activation entry and native-host test. Pass the release archive to its runner as `--sdk-archive`. It uses the same bytes for the original and changed application builds.

## Koka API

| Module | Use |
| --- | --- |
| `vscode/document` | Read URI, filename, first line and version from an opaque, immutable document snapshot. |
| `vscode/bridge` | Await a typed JavaScript operation using `await-host`, or convert a void result with `await-void`. Start each exported asynchronous entry with `finish`. |
| `vscode/session` | Create typed host operations for starting, awaiting readiness, stopping and disposing a managed language session. Compute a bounded recovery schedule using `retry-delay`. |
| `vscode/workbench` | Register a string-argument command, subscribe to active-document changes, read a string setting, create output and status handles, publish a tree, or highlight a bounded document range. |

Koka host effects are explicit. A synchronous callback registered by `register-string-command` receives a vector of strings and returns a string. An asynchronous command uses `runKoka` in the host entry and calls your Koka export with the resolve and reject callbacks. `finish` installs the asynchronous and exception handlers for each invocation. If it catches a Koka exception it rejects with a JavaScript `Error` containing the message. `await-host` carries JavaScript rejection values through `Failed` without converting them to strings.

The successful `promiseOperation` callback runs a decoder supplied by the adapter before passing data into Koka. The decoder must produce the exact type expected by the Koka operation. Use `await-void` with an `undefined` decoder for a void result. This converts host void into Koka unit. Optional strings and documents convert to `Nothing` when absent. A host `null` string setting also counts as absent. Strings and booleans keep their primitive representation. The command and tree interfaces use vectors backed by arrays. Document versions are positive 32-bit values converted to Koka integers. Highlight offsets are nonnegative 32-bit values in UTF-16 units with an exclusive end.

## Host API and ownership

- `activateOwned(context, install)` installs synchronous resources, associates their owner with the extension context, and rolls back registrations if installation throws. `createOwner()` provides `signal`, `use(disposable)` and `dispose()` for other lifetimes. Dispose cancels pending work and attempts every cleanup. Release of an individual handle is idempotent.
- `runKoka(start, {signal})` returns the host Promise. The start callback accepts the operation signal, resolve and reject callbacks, and may return a JavaScript cleanup function. Use a block callback when invoking the Koka export so the Koka unit return remains internal. Cancelling an already cancelled request skips setup.
- `promiseOperation(start, decode)` assimilates Promise and Thenable results. `callbackOperation(setup)` covers host callbacks and accepts a cleanup function returned by setup. Both settle once, release resources before resuming and suppress late results. The host setup receives the signal, so it can cancel its own transport when supported.
- `createDocumentScope(vscode.window, owner)` creates `capture()` and `current(snapshot)`. The latter compares editor, document, opening and version identity. Use it after each asynchronous boundary before applying a document result or selecting a range. The scope invalidates a snapshot if the active editor changed and then returned.
- `createWorkbench(vscode, owner, documents)` supplies the host methods wrapped by `vscode/workbench`. `command(id, decode, run)` accepts a custom argument decoder. `stringCommand` accepts up to 32 arguments of at most 4,096 UTF-16 units each. `activeDocument` and `subscribe` can deliver repeated events while open and report callback failures to a non-throwing error handler. Output, status, tree and highlight handles reject use after disposal. Tree labels and IDs are text. The SDK tree limits depth to 64 and total nodes to 2,000.
- `createLanguageSession({bind, onState, recoveryDelay})` owns one transport per target. Its `bind(target, owner, onUnexpectedClose)` callback returns the private client value and the transport's `start`, `stop(timeout)`, `dispose(timeout)`, `terminate` and `waitForExit` operations. The consumer installs the transport and chooses the workspace or other target before binding. The manager serializes target changes, cancels older requests on stop, waits for initialization and bounds transport teardown. `recoveryDelay(attempt)` produces a delay in milliseconds or a negative value to stop recovery. State notifications use `starting`, `running`, `stopped`, `recovering` and `failed`. Provide synchronous, non-throwing state and policy callbacks. Cancelling a Koka wait detaches its callback. The manager still owns the session until it stops or changes target.

The host error codes include `NO_ACTIVE_DOCUMENT`, `STALE_DOCUMENT`, `CANCELLED`, `RESOURCE_CLOSED`, `INVALID_COMMAND_ARGUMENTS`, `INVALID_CONFIGURATION`, `INVALID_TREE` and `INVALID_RANGE`. For VS Code's public command UI, the host may wrap rejection objects. A trusted extension API or callback receives the original rejection value. A cleanup error can reject a successful operation or be aggregated with the primary failure.

An extension owns timeouts and policy decisions such as which workspace, URI scheme, file path or server is supported. Cancellation detaches the listener and suppresses late results. A host operation with irreversible effects must provide its own outcome and retry contract.
