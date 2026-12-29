'use strict';

const vscode = require('vscode');
const {LanguageClient, TransportKind} = require('vscode-languageclient/node');
const {activateOwned, createDocumentScope, createWorkbench, createEditorHost, runKoka} = require('@koka-vscode/sdk');

let client;

async function activate(context) {
  const {pathToFileURL} = require('node:url');
  const guide = await import(pathToFileURL(context.asAbsolutePath('dist/koka/guide_dash_command.mjs')).href);
  return activateOwned(context, async owner => {
    const workbench = createWorkbench(vscode, owner, createDocumentScope(vscode.window, owner));
    const guideHost = createEditorHost(vscode, context, owner, 'Terms');
    workbench.command('kokaTerms.openGuide', () => undefined, () =>
      runKoka((signal, resolve, reject) => {
        guide.run(guideHost, signal, resolve, reject);
      }, {signal:owner.signal}));
    const server = {
      module: context.asAbsolutePath('dist/main.cjs'),
      transport: TransportKind.stdio,
      options: {execArgv: []},
    };
    const current = new LanguageClient('kokaTerms', 'Terms', server, {
      documentSelector: [{language: 'koka-terms', scheme: 'file'}],
      markdown: {isTrusted: false, supportHtml: false},
    });
    client = current;
    try {
      await current.start();
      if (owner.signal.aborted) throw Error('Terms activation cancelled.');
      return {ready: () => current.isRunning()};
    } catch (error) {
      if (client === current) {
        client = undefined;
        await current.dispose();
      }
      throw error;
    }
  });
}

async function deactivate() {
  const active = client;
  client = undefined;
  if (active) await active.dispose();
}

module.exports = {activate, deactivate};
