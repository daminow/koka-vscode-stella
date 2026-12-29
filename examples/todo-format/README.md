# Todo Format

Keep a checklist in a local file such as `shopping.todo.txt`. Set its language mode to **Plain Text**. The extension formats the checklist automatically when VS Code sends a manual or automatic save event. You do not need a separate format command.

Before saving

```text
Shopping
[]Buy fruit
  [X]   Order tea
```

After saving

```text
Shopping
[ ] Buy fruit
  [x] Order tea
```

A task starts with `[]`, `[ ]`, `[X]` or `[x]` after optional spaces or tabs. The formatter keeps indentation and puts one space between the marker and a nonempty task. It preserves spacing inside the task, unrelated lines, blank lines, LF or CRLF line endings and the presence or absence of a final newline. Saving again leaves formatted text unchanged.

## Try it without opening VS Code

Use Node.js 22 and Koka 3.2.9. Open a terminal in the extracted folder containing `command.kk` and the SDK directory `package`. If starting with only the example source, extract `koka-vscode-sdk-0.6.0.tgz` there first.

```sh
node package/command.mjs --document "[X]   Order tea"
node package/command.mjs --test
node package/command.mjs --pack
```

The preview prints `[x] Order tea`. The tests use complete documents from `cases.json`. The last command builds `todo-format-0.1.0.vsix`. Install it using **Extensions → … → Install from VSIX**.

## Customize the formatter

In `command.kk`, change `task-line` to adjust the marker style. Add an input and expected output to `cases.json`, then test and package again. The SDK calls `format-document` with LF line endings and restores the original line ending style.

The `onSave` filters in `command.json` require both the language ID `plaintext` and the filename suffix `.todo.txt`. The extension uses `onWillSaveTextDocument` for documents with the `file` URI scheme. Ordinary `.txt` files and untitled buffers are outside its scope.

To pause formatting, disable `stella-koka.todo-format.formatOnSave` in Settings. This hook runs independently of `editor.formatOnSave`. The editor can skip save events during shutdown. Documents and results over 131072 UTF-16 units are skipped. The preview never writes to disk.
