# Markdown Tools

Select text in a Markdown document. Open the command palette and type `Markdown:`. Each command replaces each nonempty selection independently. An empty cursor adds no text. Press Esc to cancel the heading prompt.

| Command | What to select | Result |
| --- | --- | --- |
| `strong` | One word or phrase without surrounding spaces | `hello` becomes `**hello**`. Select the complete marked phrase to remove the markers. |
| `code` | A single line of code | Wraps it in backticks. A longer delimiter protects any backticks inside. |
| `quote` | One or more full lines | Adds `> ` to each line and preserves a final newline. Run again for a nested quote. |
| `heading` | A full title line without its newline | Adds or changes the heading level. Choose 1 through 6. The default is 2. |

Only the selected text changes. For headings and quotes, start at the beginning of a line. Strong, code and heading leave blank or multiline selections unchanged. The prompt and CLI reject levels outside 1 through 6. All replacements share one undo step. These are plain text transformations. They do not parse surrounding Markdown.

## Try it in a terminal

Use Node.js 22 and Koka 3.2.9. In the source archive, open the folder containing `command.kk` and the SDK directory `package`. If starting from the repository, extract `koka-vscode-sdk-0.5.0.tgz` into that folder first.

```sh
node package/command.mjs --list
node package/command.mjs --command strong --selection "Hello"
node package/command.mjs --command heading --arg 3 --selection "## Overview"
node package/command.mjs --test
node package/command.mjs --pack
```

The two previews return `**Hello**` and `### Overview`. The last command builds `markdown-tools-0.1.0.vsix`. Install it using **Extensions → … → Install from VSIX**.

## Customize a command

To change the default heading level, edit `level.default` in the heading argument in `command.json`. Update the expected result for `Overview` in `cases.json`. Run the tests and pack again.

Each command sets `"edit": true`. The SDK passes the selection as the first argument to a pure Koka function in `command.kk`. Other arguments follow in the order listed in `command.json`. Return the new text to replace the selection, or the original text to skip the edit.
