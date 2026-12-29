'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vscode = require('vscode');

async function waitFor(name, probe) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const value = await probe();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw Error('Timed out waiting for ' + name);
}

exports.run = async () => {
  const {workspace, window, Uri, Position, Selection, languages, commands} = vscode;
  const root = workspace.workspaceFolders[0].uri;
  const output = path.join(root.fsPath, 'todo-result.json');
  const report = {platform:process.platform, architecture:process.arch, version:vscode.version, checks:[]};
  const id = 'stella-koka.todo-studio';
  const execute = (command, ...args) => commands.executeCommand(command, ...args);
  const run = (name, ...args) => execute(id + '.' + name, ...args);
  const uri = Uri.joinPath(root, 'today.todo.txt');
  const projects = Uri.joinPath(root, 'projects.todo.txt');
  const disk = file => fs.readFileSync(file.fsPath, 'utf8');
  try {
    const extension = vscode.extensions.getExtension(id);
    assert.ok(extension);
    assert.equal(path.relative(fs.realpathSync.native(process.env.KOKA_INSTALLED_ROOT),path.dirname(fs.realpathSync.native(extension.extensionPath))), '');
    assert.equal(extension.packageJSON.version, '0.1.1');
    const doc = await workspace.openTextDocument(uri);
    const editor = await window.showTextDocument(doc, {preview:false});
    assert.equal(doc.languageId, 'plaintext');
    await extension.activate();
    assert.match(await run('help'), /project \+work/);
    report.checks.push('activation');

    const line = n => doc.lineAt(n).text;
    const diagnostics = () => languages.getDiagnostics(uri).filter(item => item.source === 'Todo Studio');
    await waitFor('initial diagnostics', () => diagnostics().length === 3);
    assert.deepEqual(diagnostics().map(item => item.range.start.line).sort(), [0,1,3]);
    assert.ok(diagnostics().every(item => item.severity === vscode.DiagnosticSeverity.Error));
    report.checks.push('diagnostics');

    async function fixAt(n) {
      const actions = await execute('vscode.executeCodeActionProvider', uri, doc.lineAt(n).range, 'quickfix');
      const action = actions.find(item => item.title === 'Исправить запись задачи');
      assert.ok(action, 'Expected quick fix on line ' + n);
      const command = typeof action.command === 'string' ? action : action.command;
      assert.ok(command?.command);
      return () => execute(command.command, ...(command.arguments ?? []));
    }
    const fix = await fixAt(0);
    const stale = await fixAt(1);
    assert.equal(await fix(), true);
    assert.equal(line(0), '[ ] Позвонить +work @phone #high');
    report.checks.push('quick-fix');
    const corrected = doc.getText();
    assert.equal(await stale(), false);
    assert.equal(doc.getText(), corrected);
    report.checks.push('stale-fix');

    assert.ok(await doc.save());
    assert.equal(line(1), '[x] Отправить отчёт +work @work');
    assert.equal(disk(uri), doc.getText());
    await waitFor('remaining empty task', () => diagnostics().length === 1 && diagnostics()[0].range.start.line === 3);
    report.checks.push('format-on-save');
    const saved = disk(uri);
    const originalProjects = disk(projects);

    assert.ok(await editor.edit(edit => edit.replace(doc.lineAt(3).range, 'Чай 🍵 +work')));
    const select = (...lines) => {
      editor.selections = lines.map(n => new Selection(n, 0, n, line(n).length));
    };
    select(3);
    assert.equal(await run('task', 1, false), true);
    assert.equal(line(3), '[ ] Чай 🍵 +work #high');
    select(3);
    assert.equal(await run('tag', 'phone'), true);
    assert.equal(line(3), '[ ] Чай 🍵 +work #high @phone');
    await waitFor('diagnostics cleared', () => !diagnostics().length);
    report.checks.push('commands');
    select(2, 3);
    assert.equal(await run('toggle'), true);
    assert.equal(line(2), '[x] Купить чай +home');
    assert.equal(line(3), '[x] Чай 🍵 +work #high @phone');
    report.checks.push('multi-selection');

    const phone = line(3).indexOf('@phone');
    const cursor = new Position(3, phone + 3);
    const list = await execute('vscode.executeCompletionItemProvider', uri, cursor, undefined, 100);
    const item = list.items.find(i => (i.label.label ?? i.label) === 'phone' &&
      (i.documentation?.value ?? i.documentation ?? '').includes('позвонить'));
    assert.ok(item);
    const replacement = item.textEdit?.range ?? item.range?.replacing ?? item.range;
    assert.equal(doc.getText(replacement), 'phone');
    report.checks.push('completion');
    const hovers = await execute('vscode.executeHoverProvider', uri, cursor);
    assert.ok(hovers.some(hover => hover.contents.some(content =>
      (typeof content === 'string' ? content : content.value).includes('позвонить'))));
    report.checks.push('hover');

    const position = new Position(3, line(3).indexOf('+work') + 2);
    const definitions = await execute('vscode.executeDefinitionProvider', uri, position);
    assert.equal(definitions.length, 1);
    const target = definitions[0];
    assert.equal((target.targetUri ?? target.uri).toString(), projects.toString());
    const declarations = await workspace.openTextDocument(projects);
    const range = target.targetSelectionRange ?? target.targetRange ?? target.range;
    assert.equal(range.start.line, 0);
    assert.equal(declarations.getText(range), 'work');
    report.checks.push('definition');
    const refs = await execute('vscode.executeReferenceProvider', uri, position);
    const actual = refs.map(ref => {
      const document = ref.uri.toString() === uri.toString() ? doc : declarations;
      assert.equal(ref.uri.toString(), document.uri.toString());
      assert.equal(document.getText(ref.range), 'work');
      return path.basename(ref.uri.fsPath) + ':' + ref.range.start.line;
    });
    assert.deepEqual(actual.sort(), ['projects.todo.txt:0','today.todo.txt:0','today.todo.txt:1','today.todo.txt:3']);
    report.checks.push('references');

    const rename = await execute('vscode.executeDocumentRenameProvider', uri, position, 'office');
    assert.equal(rename.size, 2);
    assert.equal(rename.get(uri).length, 3);
    assert.equal(rename.get(projects).length, 1);
    assert.ok(await workspace.applyEdit(rename));
    assert.equal(declarations.lineAt(0).text, 'project +office');
    assert.equal(declarations.lineAt(1).text, 'project +home');
    assert.equal(line(0), '[ ] Позвонить +office @phone #high');
    assert.equal(line(1), '[x] Отправить отчёт +office @work');
    assert.equal(line(2), '[x] Купить чай +home');
    assert.equal(line(3), '[x] Чай 🍵 +office #high @phone');
    assert.equal(line(4), 'Заметка о +work');
    report.checks.push('workspace-rename');
    assert.ok(doc.isDirty && declarations.isDirty);
    assert.equal(disk(uri), saved);
    assert.equal(disk(projects), originalProjects);
    report.checks.push('unsaved-edit');
    for (const document of [doc, declarations]) {
      await window.showTextDocument(document);
      await execute('workbench.action.files.revert');
    }
  } catch (error) {
    report.error = error.message;
    throw error;
  } finally {
    fs.writeFileSync(output, JSON.stringify(report) + '\n');
  }
};
