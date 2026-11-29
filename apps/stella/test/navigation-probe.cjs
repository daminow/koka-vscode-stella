'use strict';

const assert = require('node:assert/strict');
const vscode = require('vscode');
const {createDocumentScope, createOwner, createWorkbench} = require('@koka-vscode/sdk');
const {selectCurrentRange} = require('../src/navigation.cjs');

function deferred() {
  let resolve;
  const promise = new Promise((pass) => { resolve = pass; });
  return {promise, resolve};
}

async function holdReveal(document, change) {
  const owner = createOwner();
  const documents = createDocumentScope(vscode.window, owner);
  const decoration = createWorkbench(vscode, owner, documents).highlight({opacity: '0.75'});
  const entry = {document, snapshot: documents.capture(), request: {uri: document.uri.toString()}};
  const node = {start: 0, end: document.getText().length};
  const revealed = deferred();
  const release = deferred();
  const window = {
    get activeTextEditor() { return vscode.window.activeTextEditor; },
    async showTextDocument(target, options) {
      const editor = await vscode.window.showTextDocument(target, options);
      revealed.resolve();
      await release.promise;
      return editor;
    },
  };
  const pending = selectCurrentRange(entry, node, decoration, () => documents.current(entry.snapshot), window);
  const settled = pending.then((value) => ({value}), (error) => ({error}));
  try {
    await Promise.race([revealed.promise, settled.then(({error}) => {
      throw error ?? new Error('Navigation completed before the reveal gate.');
    })]);
    const current = await change();
    const selection = current.editor.selection;
    release.resolve();
    assert.equal((await settled).error?.code, 'STALE_DOCUMENT');
    assert.ok(current.editor.selection.isEqual(selection));
    return current;
  } finally {
    release.resolve();
    await settled;
    owner.dispose();
  }
}

module.exports = {holdReveal};
