'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vscode = require('vscode');

async function awaitHover(uri, position) {
  for (let attempt = 0; attempt < 160; attempt++) {
    const hovers = await vscode.commands.executeCommand('vscode.executeHoverProvider', uri, position);
    if (hovers.some(hover => hover.contents.some(value => /fun [\w/]+/.test(typeof value === 'string' ? value : value.value)))) return;
    await new Promise(resolve => setTimeout(resolve, 125));
  }
  throw Error('The official compiler hover was unavailable');
}

exports.run = async () => {
  const root = vscode.workspace.workspaceFolders?.[0]?.uri;
  if (!root || !fs.existsSync(path.join(root.fsPath, 'effects.kk'))) return;
  const report = {platform:process.platform, architecture:process.arch,
    editor:vscode.version, checks:[]};
  const output = path.join(__dirname, 'report.json');
  try {
    const official = vscode.extensions.getExtension('koka.language-koka');
    const learning = vscode.extensions.getExtension('stella-koka.koka-learning');
    assert.ok(official && learning);
    report.official = official.packageJSON.version;
    assert.equal(report.official, '3.2.3');
    const uri = vscode.Uri.joinPath(root, 'effects.kk');
    const document = await vscode.workspace.openTextDocument(uri);
    await vscode.window.showTextDocument(document);
    assert.equal(document.languageId, 'koka');
    await official.activate();
    await learning.activate();
    const explain = async (name) => {
      const row = document.getText().split('\n').findIndex(line => line.startsWith('pub fun ' + name + '('));
      assert.ok(row >= 0);
      const position = new vscode.Position(row, 9);
      await awaitHover(uri, position);
      const editor = await vscode.window.showTextDocument(document);
      editor.selection = new vscode.Selection(position, position);
      const explained = await vscode.commands.executeCommand('kokaLearning.explain');
      if (!explained?.signature) {
        const hovers = await vscode.commands.executeCommand('vscode.executeHoverProvider', uri, position);
        throw Error('Could not explain ' + name + ': ' + JSON.stringify({explained,
          activeLanguage:vscode.window.activeTextEditor?.document.languageId,
          hover: hovers.map(hover => hover.contents.map(content => typeof content === 'string' ? content : content.value))}));
      }
      return explained;
    };
    const pure = await explain('double');
    assert.match(pure.signature, /fun double/);
    assert.equal(pure.result, 'int');
    assert.equal(pure.effect, undefined);
    report.checks.push('official-pure-signature');
    const console = await explain('say');
    assert.match(console.effect, /(?:^|\/)console$/);
    assert.equal(console.result, '()');
    assert.match(console.explanation, /консолью/u);
    report.checks.push('compiler-console-effect');
    const custom = await explain('answer');
    assert.match(custom.effect, /(?:^|\/)ask$/);
    assert.equal(custom.result, 'int');
    report.checks.push('user-defined-effect');
    await vscode.commands.executeCommand('kokaLearning.guide');
    assert.equal(path.basename(vscode.window.activeTextEditor.document.uri.fsPath), 'README.md');
    report.checks.push('offline-guide');
  } catch (error) {
    report.error = error.message;
    throw error;
  } finally {
    const destination = report.error ? path.join(__dirname, 'error-' + process.pid + '.json') : output;
    const pending = path.join(__dirname, 'report-' + process.pid + '.tmp');
    fs.writeFileSync(pending, JSON.stringify(report) + '\n');
    fs.renameSync(pending, destination);
  }
};
