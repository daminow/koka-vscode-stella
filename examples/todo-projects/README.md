# Todo Projects

Give each project one declaration and add its tag to any number of checklist tasks. Install `todo-projects-0.1.0.vsix` via **Extensions → … → Install from VSIX**. Open a workspace folder and use **Plain Text** mode for both files.

**projects.todo.txt**

```text
project +work
project +home
```

**today.todo.txt**

```text
[ ] Send the invoice +work
[x] File receipts +work +home
Note about +work
```

Place the cursor on `work` in the first task.

1. **Go to Definition** takes you to the declaration in `projects.todo.txt`.
2. **Find All References** finds both tasks. The note stays outside the results.
3. **Rename Symbol** lets you enter `office` without the plus sign. Review the edits. The declaration and both tasks should use `+office`. The note and `+home` should stay as written.

The extension searches matching files in the current workspace folder. Names are case-sensitive. Start a name with a letter or underscore, then use letters, digits, underscores or hyphens. Keep the declaration on its own line. Task lines start with `[ ]`, `[x]` or `[X]` after optional indentation. Other lines, including comments, are ignored. Use a unique declaration for each name.

## Try it in a terminal

Use Node.js 22 and Koka 3.2.9. In the source archive, open the folder containing `command.kk` and the SDK directory `package`. If starting with only the example source, extract `koka-vscode-sdk-0.9.0.tgz` there first.

Each CLI preview works on a single text argument. These shell commands pass a two-line document.

```sh
sample='project +work
[ ] Buy +work'
node package/command.mjs --definition "$sample" --row 1 --at 10
node package/command.mjs --references "$sample"
node package/command.mjs --rename "$sample" --to office
node package/command.mjs --test
node package/command.mjs --pack
```

The definition is on line 0 and the reference is on line 1. Both names start at column 9 and end before column 13. The preview of the rename prints the edited document without writing to disk. The last command builds `todo-projects-0.1.0.vsix`.

## Change the rules

In `command.kk`, change `"project"` to `"group"` to recognize `group +work` declarations. Update the example documents and expected columns in `cases.json`. Check the results with `--test` before rebuilding.

The SDK passes the text to the left of `+`, the name and the remaining line to `symbol-role`. Return `definition()`, `reference()` or `skip-symbol()`. The SDK handles positions. Rows and UTF-16 columns start at zero. The default row is 0 and the default column is the end of that row.

Workspace search includes unsaved changes in matching open documents and local files returned by VS Code file search with its default exclusions. Symlink aliases are skipped. Without a workspace folder, search stays in the current document. Disable `stella-koka.todo-projects.symbols` to pause all three providers. The SDK stops if search exceeds 128 files, 131072 UTF-16 units per file or 1048576 units in total. See the bundled SDK README for all limits.
