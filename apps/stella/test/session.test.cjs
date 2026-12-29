'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {runInNewContext} = require('node:vm');
const {EventEmitter} = require('node:events');

function sessionFixture() {
  const visible = [];
  const collection = {delete() {}, dispose() {}, set(_, diagnostics) {visible.push(diagnostics[0].message);}};
  const vscode = {
    Uri: {parse: uri => uri},
    languages: {createDiagnosticCollection: () => collection},
    workspace: {getConfiguration: () => ({get: () => undefined})},
  };
  class Client {
    constructor(id, name, connect, options) {
      this.connect = connect;
      this.middleware = options.middleware;
      this.protocol2CodeConverter = {asDiagnostics: async values => values};
    }
    onRequest() {}
    onNotification(name, receive) {
      assert.equal(name, 'kokaStella/diagnostics');
      this.receive = receive;
    }
  }
  const modules = {
    vscode, 'node:crypto': require('node:crypto'), 'node:child_process': {fork: () => new EventEmitter()},
    'vscode-languageclient/node': {LanguageClient: Client, RevealOutputChannelOn: {},
      IPCMessageReader: class {}, IPCMessageWriter: class { write(message) {return message.params.opening;} }},
    '@koka-vscode/sdk': {createLanguageSession: options => options},
    './scope.cjs': {workspaceScope: () => ({contains: uri => uri === 'file:///lesson.stella'})},
    './diagnostics.cjs': require('../src/diagnostics.cjs'),
  };
  const mod = {exports: {}};
  runInNewContext(readFileSync(require.resolve('../src/session.cjs'), 'utf8'),
    {module: mod, require: name => modules[name], process: {platform:'darwin'}});
  const owner = new AbortController();
  const connection = mod.exports.createSessionManager().bind({uri:{}},owner,()=>{});
  return {connection, client: connection.value.client, owner, visible};
}

test('failed initialization does not request shutdown of a non-running client', async () => {
  const {connection, client, owner} = sessionFixture();
  const calls = [];
  client.start = async () => { throw Error('interrupted'); };
  client.needsStop = () => false;
  client.stop = client.dispose = () => { calls.push('shutdown'); throw Error('not running'); };
  await assert.rejects(connection.start(), /interrupted/);
  owner.abort();
  await connection.stop(100);
  await connection.dispose(100);
  assert.deepEqual(calls, []);
});

test('successful startup keeps disposal failures observable after stop', async () => {
  const {connection, client} = sessionFixture();
  const calls = [];
  client.start = async () => {};
  client.stop = async ms => calls.push(ms);
  client.needsStop = () => false;
  client.dispose = async () => { throw Error('dispose failed'); };
  await connection.start();
  await connection.stop(100);
  await assert.rejects(connection.dispose(200), /dispose failed/);
  assert.deepEqual(calls, [100]);
});

test('stale diagnostics cannot cross edits, reopenings or shutdown', async () => {
  const {client, owner, visible} = sessionFixture();
  const {writer} = await client.connect();
  const uri = 'file:///lesson.stella';
  const document = () => ({languageId:'stella',uri,version:1});
  async function open(doc) {
    await client.middleware.didOpen(doc, async () => {});
    return writer.write({method:'textDocument/didOpen', params:{textDocument:{uri}}});
  }
  const send = (opening,version,message) => client.receive({uri,opening,version,diagnostics:[{message}]});
  const first = document();
  const old = await open(first);
  await send(old,1,'first');
  first.version++;
  await send(old,1,'old edit');
  const pending = send(old,2,'conversion in progress');
  await client.middleware.didClose(first, async () => {});
  const current = await open(document());
  await pending;
  assert.notEqual(current,old);
  await send(old,1,'old document, same URI and version');
  await send(undefined,1,'missing identity');
  await send(current,1,'current');
  owner.abort();
  await send(current,1,'closed');
  assert.deepEqual(visible,['first','current']);
});
