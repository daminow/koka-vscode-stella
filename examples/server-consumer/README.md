# Server SDK consumer

The example serves hover requests for an in-memory document using a Koka handler. Its smoke client speaks LSP over the real child process's stdio and verifies initialization, open, unsaved change, hover, stale change, close, shutdown and exit. It rebuilds against the same extracted SDK archive after changing the handler's prefix in `.kk` and expects the changed response.

From this example directory with Koka 3.2.9, Node.js 22 or later and Python 3.12 or later on `PATH`, run:

```sh
python3 run.py --work-dir .tmp/acceptance
```

The output directory must be new. It contains a versioned SDK archive, two isolated consumer builds and `evidence.json` with the SDK SHA-256 and observed results. Supply `--archive /path/to/stella-server-sdk-0.1.0.tar.gz` to repeat with an existing distributed archive. Run a built server manually with `node .tmp/acceptance/original/main.cjs` and connect an LSP client's stdio transport.
