'use strict';

const vscode = require('vscode');
const {StaleResultError} = require('@koka-vscode/sdk');

async function selectCurrentRange(entry, stored, decoration, assertCurrent, window = vscode.window) {
  const open = vscode.Uri.parse(entry.request.uri, true);
  assertCurrent();
  const document = await vscode.workspace.openTextDocument(open);
  if (document !== entry.document) throw new StaleResultError();
  assertCurrent();
  const editor = await window.showTextDocument(document, {preserveFocus: false});
  if (editor !== window.activeTextEditor || editor.document !== document) throw new StaleResultError();
  assertCurrent();
  const range = decoration.set(entry.snapshot, stored.start, stored.end);
  editor.selection = new vscode.Selection(range.start, range.end);
  editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
  return document.getText(range);
}

module.exports = {selectCurrentRange};
