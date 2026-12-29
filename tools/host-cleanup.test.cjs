'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {activateOwned, createOwner, createWorkbench} = require('../packages/vscode-sdk/host.cjs');

test('an unused output handle does not allocate a native channel', () => {
  const owner = createOwner();
  let created = 0;
  const window = {createOutputChannel() { created++; return {dispose() {}}; }};
  const handle = createWorkbench({window}, owner).output('unused');
  owner.dispose();
  assert.throws(() => handle.appendLine('late'), {code: 'RESOURCE_CLOSED'});
  assert.equal(created, 0);
});

test('same-turn output disposal closes immediately without racing native registration', async () => {
  const owner = createOwner();
  const lines = [];
  let ready = false, disposed = 0, early = false;
  const window = {createOutputChannel() {
    setImmediate(() => { ready = true; });
    return {appendLine(s) { lines.push(s); }, dispose() { early = !ready; disposed++; }};
  }};
  const channel = createWorkbench({window}, owner).output('test');
  channel.appendLine('one');
  channel.appendLine('two');
  channel.dispose();
  owner.dispose();
  assert.throws(() => channel.appendLine('late'), {code: 'RESOURCE_CLOSED'});
  await new Promise(resolve => setTimeout(resolve, 350));
  assert.deepEqual(lines, ['one', 'two']);
  assert.equal(early, false);
  assert.equal(disposed, 1);
});

test('synchronous cancellation cannot activate a disposed extension', () => {
  const context = {subscriptions: []};
  assert.throws(() => activateOwned(context, owner => {
    owner.dispose();
    return 'ready';
  }), {code: 'RESOURCE_CLOSED'});
  assert.deepEqual(context.subscriptions, []);
});

test('queued command cannot run after its registration is closed', () => {
  let invoke;
  const commands = {registerCommand(_, callback) { invoke = callback; return {dispose() {}}; }};
  const owner = createOwner();
  let calls = 0;
  const handle = createWorkbench({commands}, owner).stringCommand('sample', () => ++calls);
  handle.dispose();
  assert.throws(() => invoke('late'), {code: 'RESOURCE_CLOSED'});
  assert.equal(calls, 0);
  owner.dispose();
});
