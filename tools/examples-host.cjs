'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const vscode = require('vscode');

exports.run = async () => {
  const {workspace, window, extensions, commands, languages, Position, Selection} = vscode;
  const root = workspace.workspaceFolders[0].uri;
  const report = {platform:process.platform, architecture:process.arch, version:vscode.version, checks:[]};
  const run = (name,...args) => commands.executeCommand(name,...args);
  const open = async name => window.showTextDocument(await workspace.openTextDocument(vscode.Uri.joinPath(root,name)));
  try {
    for (const name of ['commit-subject','git-helper','markdown-tools','todo-format','todo-doctor','todo-tags','todo-projects']) {
      const ext = extensions.getExtension('stella-koka.'+name);
      assert.ok(ext, name);
      assert.equal(ext.packageJSON.version, '0.1.0');
      assert.equal(path.relative(fs.realpathSync.native(process.env.KOKA_INSTALLED_ROOT),
        path.dirname(fs.realpathSync.native(ext.extensionPath))), '');
      await ext.activate();
    }
    await open('draft.txt');
    assert.equal(await run('stella-koka.commit-subject.run'), 'Готово · 9 из 72');
    report.checks.push('commit-subject');
    await open('draft.txt');
    assert.equal(await run('stella-koka.git-helper.check',9), 'Готово · 9 из 9');
    report.checks.push('git-helper');
    const md = await open('draft.txt');
    md.selection = new Selection(0,0,0,9);
    assert.equal(await run('stella-koka.markdown-tools.strong'), true);
    assert.equal(md.document.getText(), '**Fix login**');
    report.checks.push('markdown-tools');
    await run('workbench.action.files.revert');
    const editor = await open('sample.todo.txt');
    const doc = editor.document;
    const issues = () => languages.getDiagnostics(doc.uri).filter(d=>d.source==='Todo Doctor');
    for(let i=0;i<100 && !issues().length;i++) await new Promise(resolve=>setTimeout(resolve,100));
    assert.ok(issues().some(d=>d.range.start.line===1));
    report.checks.push('todo-doctor');
    assert.ok(await editor.edit(edit=>edit.insert(doc.lineAt(1).range.end,' +work @phone')));
    assert.ok(await doc.save());
    assert.equal(doc.lineAt(1).text,'[ ] Call Lee +work @phone');
    report.checks.push('todo-format');
    const token = new Position(1,doc.lineAt(1).text.indexOf('@phone')+3);
    const list = await run('vscode.executeCompletionItemProvider',doc.uri,token);
    assert.ok(list.items.some(i=>(i.label.label??i.label)==='phone'));
    assert.ok((await run('vscode.executeHoverProvider',doc.uri,token)).length);
    report.checks.push('todo-tags');
    const pos = new Position(1,doc.lineAt(1).text.indexOf('+work')+2);
    const [target] = await run('vscode.executeDefinitionProvider',doc.uri,pos);
    assert.equal((target.range??target.targetRange).start.line,0);
    const edit = await run('vscode.executeDocumentRenameProvider',doc.uri,pos,'office');
    assert.equal(edit.get(doc.uri).length,2);
    report.checks.push('todo-projects');
  } catch(error) {
    report.error=error.message;
    throw error;
  } finally {
    fs.writeFileSync(path.join(root.fsPath,'result.json'), JSON.stringify(report),{flag:'wx'});
  }
};
