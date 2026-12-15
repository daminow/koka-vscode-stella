'use strict';

const {pathToFileURL} = require('node:url');
const vscode = require('vscode');
const {activateOwned, createDocumentScope, createWorkbench, StaleResultError, createEditorHost, runKoka} = require('./sdk/host.cjs');
const {signatureFromHovers, explainSignature} = require('./signature.cjs');

async function activate(context) {
  const notes = await import(pathToFileURL(context.asAbsolutePath('koka/notes.mjs')).href);
  return activateOwned(context, owner => {
    const documents = createDocumentScope(vscode.window, owner);
    const workbench = createWorkbench(vscode, owner, documents);
    const output = vscode.window.createOutputChannel('Koka Learning');
    owner.use(output);
    workbench.command('kokaLearning.explain', () => undefined, async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor || editor.document.languageId !== 'koka' || editor.document.uri.scheme !== 'file') {
        void vscode.window.showInformationMessage('Открой локальный файл Koka и поставь курсор на имя.');
        return {reason:'no-koka-editor'};
      }
      const snapshot = documents.capture();
      const position = editor.selection.active;
      const result = await vscode.commands.executeCommand('vscode.executeHoverProvider', editor.document.uri, position);
      try { documents.current(snapshot); }
      catch (error) {
        if (error instanceof StaleResultError) return {reason:'document-changed'};
        throw error;
      }
      if (!editor.selection.active.isEqual(position)) return {reason:'cursor-moved'};
      const signature = signatureFromHovers(result);
      if (!signature) {
        void vscode.window.showInformationMessage('Koka пока не показала сигнатуру. Поставь курсор на имя функции и дождись подсказки.');
        return {reason:'no-signature'};
      }
      const summary = explainSignature(signature, notes.explain);
      const lines = [summary.signature];
      if (summary.result) lines.push('', 'Результат — ' + summary.result);
      if (summary.effect) lines.push('Эффект — ' + summary.effect);
      if (summary.resultAndEffects) lines.push('', 'Эффекты и результат — ' + summary.resultAndEffects);
      if (summary.explanation) lines.push('', summary.explanation);
      output.replace(lines.join('\n') + '\n');
      output.show(true);
      return summary;
    });
    const guideHost = createEditorHost(vscode, context, owner, 'Koka Learning');
    workbench.command('kokaLearning.guide', () => undefined, () =>
      runKoka((signal, resolve, reject) => {
        notes.open_guide_command(guideHost, signal, resolve, reject);
      }, {signal:owner.signal}));

  });
}

module.exports = {activate};
