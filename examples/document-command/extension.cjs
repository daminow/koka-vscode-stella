const { pathToFileURL } = require('node:url');
const vscode = require('vscode');
const { activateOwned, createDocumentScope, createWorkbench, promiseOperation, runKoka } = require('./sdk/host.cjs');

async function activate(context) {
  const modulePath = context.asAbsolutePath('generated/document_dash_report.mjs');
  const { describe_active } = await import(pathToFileURL(modulePath).href);
  if (typeof describe_active !== 'function') {
    throw new TypeError('Compiled Koka module must export describe-active');
  }

  return activateOwned(context, (owner) => {
    const documents = createDocumentScope(vscode.window, owner);
    const workbench = createWorkbench(vscode, owner, documents);
    async function run({ signal = owner.signal, beforeReport } = {}) {
      const snapshot = documents.capture();
      const prepare = promiseOperation(
        beforeReport ?? (() => vscode.workspace.openTextDocument(vscode.Uri.parse(snapshot.uri, true))),
        () => undefined
      );
      const result = await runKoka((cancellation, resolve, reject) => {
        describe_active(snapshot, cancellation, prepare, resolve, reject);
      }, {signal});
      documents.current(snapshot);
      return result;
    }
    workbench.command('local-pilot.documentReport', () => undefined, () => run());
    return {run};
  });
}

module.exports = { activate };
