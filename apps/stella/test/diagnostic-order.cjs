'use strict';

const assert = require('node:assert/strict');
const {fork} = require('node:child_process');
const {createHash} = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {pathToFileURL} = require('node:url');

const valid = 'language core;\nfn main(flag : Bool) -> Bool { return flag }\n';
const invalid = 'language core;\nfn main(flag : Bool) -> Nat { return flag }\n';
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');

async function until(check) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const found = await check();
    if (found) return found;
    await wait(35);
  }
  throw new Error('Stella diagnostics did not settle in the observation window.');
}

async function probe(server) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stella-diagnostic-order-'));
  const file = path.join(root, 'sample.stella');
  fs.writeFileSync(file, valid);
  const uri = pathToFileURL(file).href;
  const child = fork(path.resolve(server), ['--node-ipc'], {
    cwd: root, env: {STELLA_WORKSPACE_ROOT: root}, execArgv: [], stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  });
  const exited = new Promise((resolve) => child.once('close', resolve));
  const timeout = setTimeout(() => child.kill('SIGKILL'), 25000);
  const pending = new Map();
  const received = [];
  let stderr = '';
  child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-1000); });
  let requestId = 0;
  child.on('message', (message) => {
    const {id, method, params} = message;
    if (method === 'textDocument/publishDiagnostics') {
      if (params.uri === uri) received.push({version: params.version ?? null, count: params.diagnostics.length});
    } else if (method && id !== undefined) {
      const result = method === 'workspace/configuration' ? params.items.map(() => null) : null;
      child.send({jsonrpc: '2.0', id, result});
    } else if (pending.has(id)) {
      pending.get(id)(message);
    }
  });
  function send(message) {
    return new Promise((resolve, reject) => child.send({jsonrpc: '2.0', ...message},
      (error) => error ? reject(error) : resolve()));
  }
  function request(method, params) {
    return new Promise((resolve, reject) => {
      const id = ++requestId;
      const timer = setTimeout(() => fail(new Error(
        'Stella IPC did not answer ' + method + ' (' + received.length + ' diagnostics received) ' + stderr
      )), 5000);
      function done() {
        pending.delete(id);
        clearTimeout(timer);
      }
      function fail(error) {
        done();
        reject(error);
      }
      pending.set(id, (reply) => {
        done();
        if (reply.error) reject(Object.assign(new Error(reply.error.message), {code: reply.error.code}));
        else resolve(reply.result);
      });
      send({id, method, params}).catch(fail);
    });
  }
  let version = 1;
  const update = (text) => send({method: 'textDocument/didChange', params: {
    textDocument: {uri, version: ++version}, contentChanges: [{text}],
  }});
  try {
    const rootUri = pathToFileURL(root).href;
    await request('initialize', {
      rootUri, processId: process.pid, capabilities: {}, workspaceFolders: [{uri: rootUri, name: 'fixture'}],
    });
    await send({method: 'initialized', params: {}});
    await send({method: 'textDocument/didOpen', params: {
      textDocument: {uri, version, languageId: 'stella', text: valid},
    }});
    await until(() => received.some(({count}) => count === 0));
    const changes = 48;
    const cycles = [];
    for (let round = 0; round < 3; round += 1) {
      const beforeBad = received.length;
      await update(invalid);
      await until(() => received.slice(beforeBad).some(({count}) => count > 0));
      const initial = received.length;
      const start = performance.now();
      for (let index = 0; index < changes; index += 1) {
        await update(index % 2 === 0 ? invalid : valid);
      }
      await until(() => received.length > initial && received.at(-1).count === 0);
      const snapshot = {schema: 1, uri, version, digest: hash(valid)};
      const response = await until(async () => {
        try { return await request('kokaStella/syntaxTree', snapshot); }
        catch (error) { if (error.code === -32801) return undefined; throw error; }
      });
      assert.equal(response.version, version);
      assert.equal(response.digest, snapshot.digest);
      let publications = received.length;
      let stableSince = Date.now();
      await until(() => {
        if (received.length !== publications) {
          publications = received.length;
          stableSince = Date.now();
        }
        return received.at(-1).count === 0 && Date.now() - stableSince >= 350;
      });
      assert.equal(received.at(-1).count, 0);
      assert.equal(received.at(-1).version, version);
      assert.ok(received.every((row, i) => Number.isInteger(row.version) &&
        (!i || row.version >= received[i - 1].version)));
      cycles.push({version, publicationCount: publications - initial, elapsedMs: Math.round(performance.now() - start)});
    }
    await request('shutdown', null);
    await send({method: 'exit'});
    assert.equal(await exited, 0);
    return {status: 'passed', serverSha256: hash(fs.readFileSync(server)), changesPerBurst: changes, cycles};
  } catch (error) {
    const details = [error.message, 'version ' + version, received.length + ' diagnostic publications',
                     'server exit ' + child.exitCode, stderr].filter(Boolean).join('\n');
    throw new Error(details, {cause: error});
  } finally {
    clearTimeout(timeout);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await exited;
    fs.rmSync(root, {recursive: true, force: true});
  }
}

if (require.main === module) {
  probe(process.argv[2]).then((result) => console.log(JSON.stringify(result, null, 2)))
    .catch((error) => { console.error(error.message); process.exitCode = 1; });
}

module.exports = {probe};
