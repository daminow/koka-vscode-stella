'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const vscode = require('vscode');

exports.run = async () => {
  const report = {vscode: vscode.version, node: process.versions.node};
  try {
    const extension = vscode.extensions.getExtension('local-pilot.document-report-pilot');
    assert.ok(extension);
    const profile = path.basename(__dirname).replace(/-driver$/, '-installed-extensions');
    const installRoot = await fs.realpath(path.join(__dirname, '..', profile));
    const installedPath = await fs.realpath(extension.extensionPath);
    assert.equal(path.dirname(installedPath), installRoot);
    const document = await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(__dirname, 'sample.stella')));
    await vscode.window.showTextDocument(document);
    report.value = await vscode.commands.executeCommand('local-pilot.documentReport');
    report.status = 'passed';
  } catch (error) {
    report.status = 'failed';
    report.error = error.message;
    throw error;
  } finally {
    await fs.writeFile(path.join(__dirname, 'installed-result.json'), JSON.stringify(report), {flag: 'wx'});
  }
};
