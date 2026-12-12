'use strict';

const vscode = require('vscode');
const {LanguageClient, TransportKind} = require('vscode-languageclient/node');
const {activateOwned, createDocumentScope, createWorkbench} = require('@koka-vscode/sdk');

let client;

async function activate(context) {
  const current = activateOwned(context, owner => {
    const workbench = createWorkbench(vscode, owner, createDocumentScope(vscode.window, owner));
    workbench.command('kokaTerms.openGuide', () => undefined, async () => {
      const guide = vscode.Uri.joinPath(context.extensionUri, 'README.md');
      await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(guide));
    });
    const server = {
      module: context.asAbsolutePath('dist/main.cjs'),
      transport: TransportKind.stdio,
      options: {execArgv: []},
    };
    return new LanguageClient('kokaTerms', 'Terms', server, {
      documentSelector: [{language: 'koka-terms', scheme: 'file'}],
      markdown: {isTrusted: false, supportHtml: false},
    });
  });
  client = current;
  try {
    await current.start();
    return {ready: () => current.isRunning()};
  } catch (error) {
    await current.dispose();
    if (client === current) client = undefined;
    throw error;
  }
}

async function deactivate() {
  const active = client;
  client = undefined;
  if (active) await active.dispose();
}

module.exports = {activate, deactivate};
