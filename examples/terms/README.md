# Terms for VS Code

Terms is a small example for writing a second language extension with the Koka SDKs. Install the Terms VSIX and open `sample.terms` from a trusted local folder.

- Hover over `planet` to see its name.
- Use F12 from `use planet` to jump to `let planet`.
- Read the problem under `comet`. Insert `let comet` before the use and watch the problem clear.

The example language has two commands. `let NAME` declares a name. `use NAME` looks for the nearest earlier declaration. Names use ASCII letters, digits and underscores. Use one space between the command and name, and keep the sample at most 200 lines.

The rules are in [model.kk](model.kk). The adapter sends snapshots over stdio using the [server SDK](../../packages/stella-server-sdk/README.md). The client bundles the archive of the [VS Code SDK](../../packages/vscode-sdk/README.md).

From the repository root, build with Koka 3.2.9, Python 3.12 or later and the locked Stella npm dependencies:

```sh
python3 examples/terms/build.py \
  --client-sdk outputs/release/koka-vscode-sdk-0.1.0.tgz \
  --server-sdk outputs/release/stella-server-sdk-0.2.0.tar.gz \
  --out /path/to/empty/output
```
