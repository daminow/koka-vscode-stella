# Koka document command

The VS Code command captures the active document's filename and first line through the public Koka VS Code SDK. A Koka operation awaits a host Thenable and formats the report. Its completion settles the command's JavaScript Promise. Calling the command with no active editor rejects with `NO_ACTIVE_DOCUMENT`. Changing the active editor or document before completion invalidates the report.

The test checks the normal command, Thenable receiver, original failure identity, late rejection after cancellation, stale edit, editor switch, reopen, duplicate completion and registration rollback in a real Extension Development Host. It runs `-O0`, `-O2`, and an `-O2` build with one changed Koka expression. Node also verifies the emitted exports and their asynchronous result and rejection before the host starts.

## Run

Use Koka 3.2.9, Node 22, npm, Python 3.12 or newer, and a native VS Code 1.148.0 app in an interactive desktop session. On macOS, pass the app executable `Contents/MacOS/Code`. Run this command from this example's directory and substitute your local paths.

```sh
python3 -B run.py \
  --compiler /path/to/koka \
  --code '/Applications/Visual Studio Code.app/Contents/MacOS/Code' \
  --checkout /path/to/koka-vscode-stella \
  --sdk-archive /path/to/koka-vscode-sdk-0.1.0.tgz \
  --work-dir /path/to/writable-scratch \
  --evidence /path/to/new-result.json
```

Without `--sdk-archive`, the runner packs the adjacent SDK package once. It records the archive and generated-module hashes. Each variant uses a separate temporary editor profile and extensions directory, removed after the test exits. Omit `--code` for compiler and Node checks only. That mode reports `node-passed-host-unchecked`.

Add `--installed` to package and install the original and revised release variants as VSIX files in two fresh profiles. The installed host probe checks each result with the source extension absent from the profile. Add `--artifact-dir /path/to/artifacts` to retain the exact VSIX files and compare their hashes to the report.
