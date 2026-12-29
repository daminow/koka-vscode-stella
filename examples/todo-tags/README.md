# Todo Tags

Install `todo-tags-0.1.0.vsix` via **Extensions → … → Install from VSIX**. Open a file such as `weekly.todo.txt` in **Plain Text** mode. Type `[ ] Call Sam @` and choose `phone`. Add a space, type `#` and choose `high`. Hover over either tag to read its explanation in Russian.

```text
[ ] Call Sam @phone #high
[x] Pick up tea @errands #normal
```

- Contexts include `@work`, `@waiting`, `@home`, `@phone` and `@errands`.
- Priorities include `#high`, `#normal` and `#low`.
- Only lines beginning with `[ ]`, `[x]` or `[X]` after optional indentation get suggestions. Notes and email addresses stay quiet.
- Matching ignores case. Completion accepts a partial name. Hover requires a complete tag.

## Try it in a terminal

Use Node.js 22 and Koka 3.2.9. In the source archive, open the folder containing `command.kk` and the SDK directory `package`. If starting with only the example source, extract `koka-vscode-sdk-0.8.0.tgz` there first.

```sh
node package/command.mjs --complete "[ ] Call @w"
node package/command.mjs --hover "[ ] Call @work"
node package/command.mjs --hover "[ ] Call @phone #high" --at 12
node package/command.mjs --test
node package/command.mjs --pack
```

The first preview suggests `work` and `waiting`. The next two explain `@work` and `@phone`. The cursor defaults to the end of the line. Use `--at` for a zero-based UTF-16 column inside the line.

## Add a tag

In `command.kk`, add `suggest("office", "Нужно быть в офисе.")` to the list for `@`, separating items with commas. The label omits the trigger. The same description appears in completion and on hover. Update the complete list for `@` in `cases.json` and add a hover case for `@office`. Run the tests and package again.

Use **Trigger Suggest** to open the list manually. The `stella-koka.todo-tags.assist` setting controls both completions and hover. Only local files in Plain Text mode with a `.todo.txt` suffix match. Lines over 16384 UTF-16 units are skipped.
