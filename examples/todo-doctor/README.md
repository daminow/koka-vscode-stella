# Todo Doctor

Todo Doctor checks plain-text checklists as you type. Open a file such as `shopping.todo.txt` in **Plain Text** mode. Try these three lines.

```text
[]Buy tea
[x]Call Sam
[ ]
```

Open **Problems** to see the three messages. Place the cursor on the first marker and choose **Quick Fix** from the lightbulb menu. The result is `[ ] Buy tea`. The second fix inserts a space after `[x]`. For the last line, type a description yourself. A fix is applied only when you choose it.

## Try it in a terminal

Use Node.js 22 and Koka 3.2.9. In the source archive, open the folder containing `command.kk` and the SDK directory `package`. If starting with only the example source, extract `koka-vscode-sdk-0.7.0.tgz` there first.

```sh
node package/command.mjs --check "[]Buy tea"
node package/command.mjs --test
node package/command.mjs --pack
```

The preview points to the first two characters and suggests replacing them with `[ ] `, including a trailing space. Install `todo-doctor-0.1.0.vsix` via **Extensions → … → Install from VSIX**.

## Rules and customization

The first non-whitespace characters on a line must be a recognized checkbox for the rule to run. Notes, embedded examples and unknown status markers are ignored.

- Use `[ ]` for an open task and `[x]` for a completed task. The checker recognizes empty brackets, double spaces inside brackets, uppercase X and Cyrillic х or Х.
- Separate a checkbox from its description with a space or tab. A single fix can correct both the marker and a missing separator. Indentation and task text stay intact.
- A missing description takes priority. Add the task text first, then correct the marker if needed.

To support another marker, add a branch to `check-line` in `command.kk` and a matching test in `cases.json`. Use `fix` for an exact replacement or `problem` for a message that needs a user's decision. Expected line and column numbers start at zero. Columns count UTF-16 units and exclude the end position.

Use the `stella-koka.todo-doctor.diagnostics` setting to pause the checker. It checks matching local files after 120 ms of inactivity. It reports up to 200 issues per document and skips files larger than 131072 UTF-16 units. If you also installed Todo Format, that separate extension may normalize markers when you save.
