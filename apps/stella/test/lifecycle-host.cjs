'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const vscode = require('vscode');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const hash = (text) => createHash('sha256').update(text).digest('hex');

async function until(label, predicate, timeout = 8000) {
  const end = Date.now() + timeout;
  let failure;
  while (Date.now() < end) {
    try {
      const value = await predicate();
      if (value) return value;
    } catch (error) {
      failure = error;
    }
    await sleep(30);
  }
  throw new Error('Timed out waiting for ' + label + (failure ? ': ' + failure.message : ''));
}

function records(folder, name) {
  const file = path.join(folder, 'lifecycle-events.jsonl');
  if (!fs.existsSync(file)) return [];
  const content = fs.readFileSync(file, 'utf8');
  return content.slice(0, content.lastIndexOf('\n')).split('\n').filter(Boolean)
    .map((line) => JSON.parse(line)).filter((entry) => entry.name === name);
}

function control(folder, value) {
  const file = path.join(folder, 'lifecycle-control.json');
  const staged = file + '.new';
  fs.writeFileSync(staged, JSON.stringify(value));
  fs.renameSync(staged, file);
}

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error.code === 'ESRCH') return false;
    throw error;
  }
}

async function show(folder) {
  const document = await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(folder, 'sample.stella')));
  const editor = await vscode.window.showTextDocument(document);
  return {document, editor};
}

async function replace(editor, text) {
  const limit = editor.document.positionAt(editor.document.getText().length);
  assert.ok(await editor.edit((edit) => edit.replace(new vscode.Range(new vscode.Position(0, 0), limit), text)));
}

async function verifyEncodingAndLimits(api, primary) {
  const fixture = path.join(primary, 'диалект с пробелом 🦷.stella');
  const short = 'language core;\r\n// кириллица 🦷 e\u0301\r\n';
  fs.writeFileSync(fixture, short);
  const document = await vscode.workspace.openTextDocument(vscode.Uri.file(fixture));
  const editor = await vscode.window.showTextDocument(document);
  assert.equal(document.getText(), short);
  const term = 'кириллица 🦷 e\u0301';
  const start = short.indexOf(term);
  control(primary, {span: {start, end: start + term.length}});
  const unicode = await api.refresh();
  assert.equal(unicode.uri, document.uri.toString());
  assert.equal(unicode.digest, hash(short));
  assert.equal(await api.select(unicode.tree), term);
  assert.equal(document.getText(editor.selection), term);

  control(primary, {span: {start: short.length, end: short.length}});
  const empty = await api.refresh();
  assert.equal(await api.select(empty.tree), '');
  assert.equal(document.offsetAt(editor.selection.start), short.length);
  const broken = short.indexOf('\r\n') + 1;
  control(primary, {span: {start: broken, end: broken}});
  const split = await api.refresh();
  await assert.rejects(api.select(split.tree), {code: 'INVALID_RANGE'});
  assert.equal(document.offsetAt(editor.selection.start), short.length);

  control(primary, {nodes: 10000});
  const startWide = performance.now();
  const wide = await api.refresh();
  const wideRoundTripMs = performance.now() - startWide;
  assert.equal(wide.tree.children.length + 1, 10000);
  control(primary, {nodes: 10001});
  await assert.rejects(api.refresh(), {code: 'INVALID_TREE'});
  control(primary, {depth: 128});
  let node = (await api.refresh()).tree;
  for (let depth = 0; depth < 128; depth += 1) node = node.children[0];
  assert.equal(node.children.length, 0);
  control(primary, {depth: 129});
  await assert.rejects(api.refresh(), {code: 'INVALID_TREE'});
  control(primary, {extraField: true});
  await assert.rejects(api.refresh(), {code: 'INVALID_TREE'});
  control(primary, {nodes: 10000, wireBytes: 2097152});
  assert.equal((await api.refresh()).tree.children.length + 1, 10000);
  control(primary, {nodes: 10000, wireBytes: 2097153});
  await assert.rejects(api.refresh(), {code: 'INVALID_TREE'});

  control(primary, {});
  const limit = 1048576;
  const prefix = short + '// ';
  const available = limit - Buffer.byteLength(prefix, 'utf8');
  const maximum = prefix + '界'.repeat(Math.floor(available / 3)) + 'a'.repeat(available % 3);
  await replace(editor, maximum);
  assert.equal(Buffer.byteLength(document.getText(), 'utf8'), limit);
  assert.equal((await api.refresh()).digest, hash(maximum));
  const sends = records(primary, 'tree').length;
  await replace(editor, maximum + 'a');
  await assert.rejects(api.refresh(), {code: 'UNSUPPORTED_TEXT'});
  assert.equal(records(primary, 'tree').length, sends);
  await vscode.commands.executeCommand('workbench.action.files.revert');
  return {textUtf8: limit, responseBytes: 2097152, nodes: 10000, depth: 128,
    wideRoundTripMs: Math.round(wideRoundTripMs)};
}

async function verifySelectionRaces(api, primary, holdReveal) {
  control(primary, {});
  let current = await show(primary);
  const original = current.document.getText();
  current.editor.selection = new vscode.Selection(0, 1, 0, 2);
  await holdReveal(current.document, async () => {
    const edit = new vscode.WorkspaceEdit();
    edit.insert(current.document.uri, new vscode.Position(0, 0), '// changed\n');
    assert.equal(await vscode.workspace.applyEdit(edit), true);
    return current;
  });
  assert.notEqual(current.document.getText(current.editor.selection), current.document.getText());
  assert.equal(await api.select((await api.refresh()).tree), current.document.getText());
  await vscode.commands.executeCommand('workbench.action.files.revert');
  assert.equal(current.document.getText(), original);

  const beforeClose = await api.refresh();
  const previousEditor = current.editor;
  current = await holdReveal(current.document, async () => {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    await until('closed editor', () => !vscode.window.activeTextEditor);
    return show(primary);
  });
  assert.notEqual(current.editor, previousEditor);
  await assert.rejects(api.select(beforeClose.tree), {code: 'STALE_DOCUMENT'});
  assert.equal(await api.select((await api.refresh()).tree), original);

  control(primary, {delayContentModified: 230});
  const requests = records(primary, 'tree').length;
  const pending = api.refresh();
  const cancelled = assert.rejects(pending, {code: 'CANCELLED'});
  await until('delayed content-modified request', () => records(primary, 'tree').length > requests);
  await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  await cancelled;
  await sleep(420);
  assert.equal(records(primary, 'tree').length, requests + 1);
  control(primary, {});
}

async function verifyDiagnostics(api, primary) {
  const {document, editor} = await show(primary);
  await api.ready();
  control(primary, {diagnosticSequence: true});
  const held = records(primary, 'diagnosticHeld').length;
  const observed = [];
  const listener = vscode.languages.onDidChangeDiagnostics(({uris}) => {
    if (uris.some((uri) => uri.toString() === document.uri.toString())) {
      observed.push(vscode.languages.getDiagnostics(document.uri).map((value) => value.message).join(','));
    }
  });
  try {
    await replace(editor, 'language core;\n// diagnostic-old\n');
    await until('older diagnostics staged', () => records(primary, 'diagnosticHeld').length > held);
    await replace(editor, 'language core;\n// diagnostic-new\n');
    await until('authoritative diagnostic after delayed old publication', () => {
      const first = observed.indexOf('current diagnostic');
      const old = observed.indexOf('obsolete diagnostic', first + 1);
      return first >= 0 && old > first && observed.indexOf('current diagnostic', old + 1) > old;
    });
    assert.deepEqual(vscode.languages.getDiagnostics(document.uri).map((value) => value.message), ['current diagnostic']);
    await replace(editor, 'language core;\n');
    await until('empty diagnostic replacement', () => vscode.languages.getDiagnostics(document.uri).length === 0);
  } finally {
    listener.dispose();
    await vscode.commands.executeCommand('workbench.action.files.revert');
    control(primary, {});
  }
}

async function updateFolders(predicate, ...args) {
  let changed = false;
  const event = vscode.workspace.onDidChangeWorkspaceFolders((update) => {
    if (predicate(update)) changed = true;
  });
  try {
    assert.ok(vscode.workspace.updateWorkspaceFolders(...args));
    await until('workspace folder change event', () => changed);
  } finally {
    event.dispose();
  }
}

exports.run = async () => {
  const primary = vscode.workspace.workspaceFolders[0].uri.fsPath;
  const secondary = path.join(path.dirname(primary), 'secondary');
  const result = {vscode: vscode.version, node: process.versions.node, checks: {}};
  try {
    const extension = vscode.extensions.getExtension('stella-koka.stella-koka');
    assert.ok(extension);
    const api = await extension.activate();
    let a = await show(primary);
    await api.ready();
    const initial = await api.refresh();
    assert.equal(initial.digest, hash(a.document.getText()));
    assert.equal(initial.partial, false);
    assert.equal(records(primary, 'initialize')[0].inheritedParentMarker, false);
    result.checks.initializationAndEnvironment = 'passed';

    const secondFolder = vscode.Uri.file(secondary);
    await updateFolders((event) => event.added.some((folder) => folder.uri.toString() === secondFolder.toString()),
                        1, 0, {uri: secondFolder});
    const b = await show(secondary);
    await assert.rejects(api.refresh(), {code: 'UNSUPPORTED_DOCUMENT'});
    assert.equal(records(primary, 'document').some((entry) => entry.uri === b.document.uri.toString()), false);
    a = await show(primary);
    assert.equal((await api.refresh()).session, initial.session);
    await assert.rejects(api.selectWorkspaceFolder(vscode.Uri.file(path.dirname(primary)).toString()),
                         {code: 'NO_WORKSPACE_SELECTED'});
    await api.selectWorkspaceFolder(vscode.Uri.file(secondary).toString());
    await show(secondary);
    assert.notEqual((await api.refresh()).session, initial.session);
    await updateFolders((event) => event.removed.some((folder) => folder.uri.toString() === secondFolder.toString()),
                        1, 1);
    await until('selected server stop', () => records(secondary, 'initialize').every((entry) => !alive(entry.pid)));
    await assert.rejects(api.ready(), {code: 'SERVER_UNAVAILABLE'});
    a = await show(primary);
    await api.restart();
    result.checks.workspaceScope = 'passed';

    control(primary, {contentModifiedOnce: true, partialTree: true});
    const beforePartial = records(primary, 'tree').length;
    const partial = await api.refresh();
    assert.equal(partial.partial, true);
    assert.equal(records(primary, 'tree').length - beforePartial, 2);
    assert.equal(partial.digest, hash(a.document.getText()));
    result.checks.contentModifiedRetryAndPartialTree = 'passed';

    const originalSelection = new vscode.Selection(0, 1, 0, 2);
    a.editor.selection = originalSelection;
    const selecting = assert.rejects(api.select(partial.tree), {code: 'STALE_DOCUMENT'});
    control(primary, {});
    const restarting = api.restart();
    await selecting;
    await restarting;
    assert.ok(a.editor.selection.isEqual(originalSelection));
    result.checks.staleDuringAsyncSelection = 'passed';

    control(primary, {delayTree: 220});
    const beforeBatch = records(primary, 'tree').length;
    const batch = await Promise.all(Array.from({length: 100}, () => api.refresh()));
    assert.equal(new Set(batch.map((tree) => tree.tree.id)).size, 1);
    assert.equal(records(primary, 'tree').length - beforeBatch, 1);
    result.checks.coalescedRefreshes = batch.length;

    const old = batch[0];
    const beforeCancel = records(primary, 'cancel').length;
    const beforeStale = records(primary, 'tree').length;
    const pending = api.refresh();
    const rejected = assert.rejects(pending, (error) => ['CANCELLED', 'STALE_DOCUMENT'].includes(error.code));
    await until('delayed tree request', () => records(primary, 'tree').length > beforeStale);
    assert.ok(await a.editor.edit((builder) => builder.insert(new vscode.Position(0, 0), '// unsaved 🦷\r\n')));
    await rejected;
    await assert.rejects(api.select(old.tree), {code: 'STALE_DOCUMENT'});
    await until('IPC cancellation', () => records(primary, 'cancel').length > beforeCancel);
    control(primary, {});
    const newer = await api.refresh();
    assert.equal(newer.digest, hash(a.document.getText()));
    const sends = records(primary, 'tree');
    const prior = sends.at(-2);
    const completions = records(primary, 'treeComplete');
    assert.ok(completions.some((event) => event.id === prior.id && event.session === prior.session));
    assert.notEqual(newer.digest, old.digest);
    result.checks.cancelStaleRefresh = 'passed';

    control(primary, {invalidTree: true});
    await assert.rejects(api.refresh(), {code: 'INVALID_TREE'});
    control(primary, {requestEdit: true});
    const version = a.document.version;
    await api.refresh();
    const edit = records(primary, 'serverEditResult').at(-1);
    assert.equal(edit?.applied, false);
    assert.equal(a.document.version, version);
    result.checks.invalidTreeAndServerEdit = 'passed';

    control(primary, {delayTree: 6500});
    const beforeTimeout = records(primary, 'initialize').length;
    await assert.rejects(api.refresh(), {code: 'TREE_TIMEOUT'});
    control(primary, {});
    await until('server recovery after request timeout', async () => {
      await api.ready();
      return records(primary, 'initialize').length > beforeTimeout;
    });
    const afterTimeout = await api.refresh();
    assert.notEqual(afterTimeout.session, newer.session);
    assert.equal(afterTimeout.digest, hash(a.document.getText()));
    result.checks.timeoutRecovery = 'passed';

    control(primary, {crashOnTree: true});
    const beforeCrash = records(primary, 'initialize').length;
    await assert.rejects(api.refresh());
    await until('server recovery after crash', async () => {
      await api.ready();
      return records(primary, 'initialize').length > beforeCrash;
    });
    const recovered = await api.refresh();
    assert.notEqual(recovered.session, afterTimeout.session);
    assert.equal(recovered.digest, hash(a.document.getText()));
    result.checks.crashRecovery = 'passed';

    control(primary, {delayInitialize: 4000});
    const beforeInterrupt = records(primary, 'initialize').length;
    const starting = api.restart();
    const interrupted = assert.rejects(starting);
    await until('delayed initialization', () => records(primary, 'initialize').length > beforeInterrupt);
    control(primary, {});
    await api.restart();
    await interrupted;
    const interruptedPid = records(primary, 'initialize')[beforeInterrupt].pid;
    assert.equal(alive(interruptedPid), false);
    result.checks.stopDuringStart = 'passed';

    control(primary, {crashOnInitialize: true});
    const beforeBackoff = records(primary, 'initialize').length;
    await assert.rejects(api.restart());
    await until('all recovery attempts', () => records(primary, 'initialize').length - beforeBackoff === 4);
    await sleep(1250);
    assert.equal(records(primary, 'initialize').length - beforeBackoff, 4);
    await assert.rejects(api.ready(), {code: 'SERVER_UNAVAILABLE'});
    result.checks.backoffRestarts = 3;

    control(primary, {});
    await api.restart();
    const concurrentStart = records(primary, 'initialize').length;
    await Promise.all(Array.from({length: 10}, () => api.restart()));
    assert.equal(records(primary, 'initialize').length - concurrentStart, 1);
    result.checks.coalescedRestarts = 10;

    for (let i = 0; i < 20; i += 1) {
      await api.restart();
      const last = await api.refresh();
      assert.equal(last.digest, hash(a.document.getText()));
      const living = records(primary, 'initialize').filter((item) => alive(item.pid));
      assert.equal(living.length, 1);
      assert.equal(living[0].session, last.session);
    }
    assert.ok(records(primary, 'initialize').every((entry) => !entry.inheritedParentMarker));
    result.checks.cleanRestartCycles = 20;
    await vscode.commands.executeCommand('workbench.action.files.revert');
    result.checks.encodingAndLimits = await verifyEncodingAndLimits(api, primary);
    const {holdReveal} = require(path.join(extension.extensionPath, 'dist/navigation-probe.cjs'));
    await verifySelectionRaces(api, primary, holdReveal);
    result.checks.editReopenAndCloseBeforeRetry = 'passed';
    await verifyDiagnostics(api, primary);
    result.checks.baselineDiagnosticConvergence = 'passed';
    result.status = 'passed';
  } catch (error) {
    result.status = 'failed';
    result.error = error.stack;
    throw error;
  } finally {
    fs.writeFileSync(path.join(primary, 'lifecycle-result.json'), JSON.stringify(result, null, 2) + '\n');
  }
};
