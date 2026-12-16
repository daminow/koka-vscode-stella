const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const vscode = require('vscode');
const {
  activateOwned, callbackOperation, createDocumentScope, createOwner, createWorkbench, runKoka, subscribe,
} = require('./sdk/host.cjs');

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((pass, fail) => { resolve = pass; reject = fail; });
  return {promise, resolve, reject};
}

async function staleAfter(run, mutate) {
  const gate = deferred();
  const started = deferred();
  const operation = run({beforeReport() { started.resolve(); return gate.promise; }});
  const rejected = assert.rejects(operation, {name: 'StaleResultError', code: 'STALE_DOCUMENT'});
  await started.promise;
  await mutate();
  gate.resolve();
  await rejected;
}

async function verifyResourceLifecycle() {
  const command = 'local-pilot.documentReport.registration-test';
  const context = {subscriptions: []};
  let calls = 0;
  assert.throws(() => activateOwned(context, (owner) => {
    owner.use(vscode.commands.registerCommand(command, () => { calls += 10; }));
    owner.use(vscode.commands.registerCommand(command, () => {}));
  }), /already exists/);
  assert.equal(context.subscriptions.length, 0);
  assert.equal((await vscode.commands.getCommands()).includes(command), false);
  activateOwned(context, (owner) => {
    owner.use(vscode.commands.registerCommand(command, () => { calls += 1; }));
  });
  try {
    await vscode.commands.executeCommand(command);
    assert.equal(calls, 1);
  } finally {
    context.subscriptions[0].dispose();
    context.subscriptions[0].dispose();
  }
  assert.equal((await vscode.commands.getCommands()).includes(command), false);

  const owner = createOwner();
  let cleared = 0;
  const failure = new Error('cleanup failure');
  owner.use(() => { cleared += 1; });
  owner.use(() => { throw failure; });
  const pending = runKoka(() => () => { cleared += 1; }, {signal: owner.signal});
  const rejected = assert.rejects(pending, {code: 'CANCELLED'});
  assert.throws(() => owner.dispose(), (error) => error.errors[0] === failure);
  owner.dispose();
  await rejected;
  assert.equal(cleared, 2);

  const events = new vscode.EventEmitter();
  const eventsOwner = createOwner();
  const seen = [];
  const errors = [];
  const subscription = subscribe(eventsOwner, events.event, (value) => { seen.push(value); },
                                 (error) => { errors.push(error); });
  events.fire('first');
  events.fire('second');
  subscription.dispose();
  events.fire('disposed');
  eventsOwner.dispose();
  events.dispose();
  assert.deepEqual(seen, ['first', 'second']);
  assert.deepEqual(errors, []);
}

async function verifySettlement() {
  let cleaned = 0;
  const first = await runKoka((_signal, resolve) => {
    resolve('first');
    resolve('second');
    return () => { cleaned += 1; };
  });
  assert.equal(first, 'first');
  assert.equal(cleaned, 1);
  const controller = new AbortController();
  const aborted = runKoka((_signal, resolve) => {
    controller.abort();
    resolve('late');
    return () => { cleaned += 1; };
  }, {signal: controller.signal});
  await assert.rejects(aborted, {code: 'CANCELLED'});
  assert.equal(cleaned, 2);
  await assert.rejects(runKoka(() => assert.fail('pre-cancelled setup ran'),
                             {signal: controller.signal}), {code: 'CANCELLED'});
  const completed = new AbortController();
  const won = await runKoka((_signal, resolve) => {
    resolve('first');
    completed.abort();
  }, {signal: completed.signal});
  assert.equal(won, 'first');
  const error = new Error('resume failure');
  await assert.rejects(runKoka((signal, resolve, reject) => {
    callbackOperation((_signal, pass) => { pass('success'); })(signal, () => { throw error; }, reject);
  }), (actual) => actual === error);
}

async function verifyWorkbench(document) {
  const owner = createOwner();
  const documents = createDocumentScope(vscode.window, owner);
  const workbench = createWorkbench(vscode, owner, documents);
  const command = 'local-pilot.documentReport.argument-test';
  let calls = 0;
  const registration = workbench.stringCommand(command, (args) => {
    calls += 1;
    return args.join(' ');
  });
  const output = workbench.output('Document report test');
  const status = workbench.status();
  const highlight = workbench.highlight({opacity: '0.75'});
  try {
    assert.equal(await vscode.commands.executeCommand(command, 'first', 'second'), 'first second');
    await assert.rejects(vscode.commands.executeCommand(command, 42));
    assert.equal(calls, 1);
    const scope = 'kokaDocumentReportTest';
    assert.equal(workbench.stringSetting(scope, 'missing'), undefined);
    output.appendLine('Report prepared');
    status.setText('Report prepared');
    status.hide();
    assert.equal(document.getText(highlight.set(documents.capture(), 0, 2)), 'fn');
    highlight.clear();
    assert.throws(() => highlight.set(documents.capture(), 0, 1.2), {code: 'INVALID_RANGE'});
    assert.throws(() => highlight.set(documents.capture(), 0, document.getText().length + 1),
                  {code: 'INVALID_RANGE'});
    output.dispose();
    assert.throws(() => output.appendLine('closed'), {code: 'RESOURCE_CLOSED'});
    registration.dispose();
    assert.equal((await vscode.commands.getCommands()).includes(command), false);
  } finally {
    owner.dispose();
  }
}

async function run() {
  const command = 'local-pilot.documentReport';
  const fixture = vscode.Uri.file(path.join(__dirname, 'sample.stella'));
  const otherFixture = vscode.Uri.file(path.join(__dirname, 'other.stella'));
  const report = { vscode: vscode.version, node: process.versions.node };
  try {
    const document = await vscode.workspace.openTextDocument(fixture);
    await vscode.window.showTextDocument(document);
    assert.equal(vscode.window.activeTextEditor?.document.uri.toString(), fixture.toString());
    report.positive = await vscode.commands.executeCommand(command);
    const extension = vscode.extensions.getExtension('local-pilot.document-report-pilot');
    assert.ok(extension);
    const { run: runReport } = await extension.activate();

    const thenable = {then(resolve) { assert.equal(this, thenable); setImmediate(resolve); }};
    assert.equal(await runReport({beforeReport: () => thenable}), report.positive);
    const failure = new Error('controlled host failure');
    await assert.rejects(runReport({beforeReport() { throw failure; }}), (error) => error === failure);
    await assert.rejects(runReport({beforeReport: () => Promise.reject(failure)}),
                         (error) => error === failure);
    report.thenableReceiverAndErrors = 'passed';

    const cancellation = new AbortController();
    const started = deferred();
    const late = deferred();
    const pending = runReport({signal: cancellation.signal, beforeReport() {
      started.resolve();
      return late.promise;
    }});
    const cancelled = assert.rejects(pending, {name: 'AbortError', code: 'CANCELLED'});
    await started.promise;
    cancellation.abort();
    await cancelled;
    late.reject(new Error('late rejection'));
    await new Promise((resolve) => setImmediate(resolve));
    report.cancellation = 'passed';

    await staleAfter(runReport, async () => {
      const version = document.version;
      const edit = new vscode.WorkspaceEdit();
      edit.insert(document.uri, document.positionAt(document.getText().length), '// edited\n');
      assert.equal(await vscode.workspace.applyEdit(edit), true);
      assert.ok(document.version > version);
    });
    await vscode.commands.executeCommand('workbench.action.files.revert');
    assert.equal(document.isDirty, false);
    report.staleAfterEdit = 'passed';

    await staleAfter(runReport, async () => {
      await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(otherFixture));
      assert.equal(vscode.window.activeTextEditor?.document.uri.toString(), otherFixture.toString());
    });
    report.staleAfterEditorSwitch = 'passed';

    await vscode.window.showTextDocument(document);
    await staleAfter(runReport, async () => {
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
      const reopened = await vscode.workspace.openTextDocument(fixture);
      await vscode.window.showTextDocument(reopened);
      assert.equal(reopened.uri.toString(), document.uri.toString());
    });
    report.staleAfterReopen = 'passed';

    await verifySettlement();
    await verifyResourceLifecycle();
    report.oneShotAndResources = 'passed';
    await verifyWorkbench(vscode.window.activeTextEditor.document);
    report.workbench = 'passed';

    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    assert.equal(vscode.window.activeTextEditor, undefined);
    await assert.rejects(async () => vscode.commands.executeCommand(command), (error) => {
      report.negative = error.message;
      return /\bNO_ACTIVE_DOCUMENT\b/.test(error.message);
    });
    report.status = 'passed';
  } catch (error) {
    report.status = 'failed';
    report.error = String(error.message);
    throw error;
  } finally {
    await fs.writeFile(path.join(__dirname, 'host-result.json'), JSON.stringify(report), { flag: 'wx' });
  }
}

module.exports = { run };
