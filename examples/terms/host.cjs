'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vscode = require('vscode');

async function waitFor(name, probe) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await probe()) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw Error('Timed out waiting for ' + name);
}

exports.run = async () => {
  const root = vscode.workspace.workspaceFolders[0].uri;
  const output = path.join(root.fsPath, 'terms-result.json');
  const report = {platform: process.platform, architecture: process.arch, version: vscode.version, checks: []};
  try {
    const extension = vscode.extensions.getExtension('stella-koka.koka-terms');
    assert.ok(extension);
    assert.ok(extension.extensionPath.includes(path.sep + 'ext' + path.sep));
    const uri = vscode.Uri.joinPath(root, 'sample.terms');
    const document = await vscode.workspace.openTextDocument(uri);
    const editor = await vscode.window.showTextDocument(document);
    assert.equal(document.languageId, 'koka-terms');
    await extension.activate();
    const position = new vscode.Position(1, 5);
    await waitFor('hover', async () => {
      const hovers = await vscode.commands.executeCommand('vscode.executeHoverProvider', uri, position);
      return hovers.some(value => value.contents.some(content => (typeof content === 'string' ? content : content.value).replaceAll('&nbsp;', ' ').includes('Term: planet')));
    });
    report.checks.push('hover');
    const locations = await vscode.commands.executeCommand('vscode.executeDefinitionProvider', uri, position);
    assert.deepEqual(locations.map(location => [(location.targetUri ?? location.uri).toString(),
      (location.targetSelectionRange ?? location.range).start.line,
      document.getText(location.targetSelectionRange ?? location.range)]), [[uri.toString(), 0, 'planet']]);
    report.checks.push('definition');
    await waitFor('undeclared term', () => vscode.languages.getDiagnostics(uri).some(item =>
      item.severity === vscode.DiagnosticSeverity.Error && document.getText(item.range) === 'comet' && /Declare comet/.test(item.message)));
    report.checks.push('diagnostics');
    assert.ok(await editor.edit(edit => edit.insert(new vscode.Position(2, 0), 'let comet\n')));
    await waitFor('diagnostics clear', () => vscode.languages.getDiagnostics(uri).length === 0);
    assert.ok(document.isDirty && !fs.readFileSync(uri.fsPath, 'utf8').includes('let comet'));
    report.checks.push('unsaved-edit');
    const end = document.lineAt(document.lineCount - 1).range.end;
    await editor.edit(edit => edit.insert(end, '\n'.repeat(201 - document.lineCount)));
    await waitFor('limit at 201', () => vscode.languages.getDiagnostics(uri).some(item => /200 lines/.test(item.message)));
    const last = document.lineAt(200);
    await editor.edit(edit => edit.delete(new vscode.Range(document.lineAt(199).range.end,last.range.end)));
    await waitFor('resume at 200', () => vscode.languages.getDiagnostics(uri).length === 0);
    report.checks.push('limit-and-recovery');
    await vscode.commands.executeCommand('workbench.action.files.revert');
    await vscode.commands.executeCommand('kokaTerms.openGuide');
    assert.equal(vscode.window.activeTextEditor.document.uri.toString(), vscode.Uri.joinPath(extension.extensionUri, 'README.md').toString());
    report.checks.push('packaged-guide');
  } catch (error) {
    report.error = error.message;
    throw error;
  } finally {
    fs.writeFileSync(output, JSON.stringify(report) + '\n');
  }
};
