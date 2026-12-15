const assert = require('node:assert/strict');
const fs = require('node:fs');
const vscode = require('vscode');

exports.run = async () => {
  const id = 'kokaExample.currentFileLabel';
  const root = vscode.workspace.workspaceFolders[0].uri;
  const extension = vscode.extensions.getExtension('stella-koka.editor-effect-example');
  assert.ok(extension);
  if (process.env.KOKA_INSTALLED_ROOT) {
    const path = require('node:path');
    assert.equal(path.relative(fs.realpathSync.native(process.env.KOKA_INSTALLED_ROOT), path.dirname(fs.realpathSync.native(extension.extensionPath))), '');
  }
  const doc = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root,'lesson.kk'));
  await vscode.window.showTextDocument(doc);
  assert.equal(await vscode.commands.executeCommand(id), 'lesson.kk');
  await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  assert.equal(await vscode.commands.executeCommand(id), 'Нет открытого файла');
  if (process.env.KOKA_TEST_RECEIPT) fs.writeFileSync(process.env.KOKA_TEST_RECEIPT,
    JSON.stringify({version:vscode.version, platform:process.platform,checks:['active-document','no-editor']}));
};
