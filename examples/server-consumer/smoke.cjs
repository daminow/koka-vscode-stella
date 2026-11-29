'use strict';

const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');

const [entry, prefix] = process.argv.slice(2);
const server = spawn(process.execPath, [entry], { stdio: ['pipe', 'pipe', 'pipe'] });
const closed = once(server, 'close');
const requests = new Map();
let buffer = Buffer.alloc(0);
let stderr = '';
let sequence = 0;

server.stderr.setEncoding('utf8').on('data', (line) => { stderr += line; });
server.stdout.on('data', (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  let boundary;
  while ((boundary = buffer.indexOf('\r\n\r\n')) !== -1) {
    const header = buffer.subarray(0, boundary).toString('ascii');
    const length = Number(/^Content-Length: (\d+)$/im.exec(header)?.[1]);
    assert.ok(Number.isInteger(length) && length > 0 && length < 10_000);
    const body = boundary + 4;
    if (buffer.length < body + length) break;
    const message = JSON.parse(buffer.subarray(body, body + length).toString('utf8'));
    buffer = buffer.subarray(body + length);
    assert.equal(message.jsonrpc, '2.0');
    const resolve = requests.get(message.id);
    assert.ok(resolve, `Unexpected response ID ${message.id}`);
    requests.delete(message.id);
    resolve(message);
  }
});

function frame(method, fields) {
  const body = Buffer.from(JSON.stringify({ jsonrpc: '2.0', method, ...fields }));
  return Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`), body]);
}

function request(method, params = {}, fragmented = false) {
  return new Promise((resolve) => {
    const id = ++sequence;
    requests.set(id, resolve);
    const message = frame(method, { id, params });
    if (fragmented) server.stdin.write(message.subarray(0, 9));
    server.stdin.write(fragmented ? message.subarray(9) : message);
  });
}

function notify(method, params = {}) {
  server.stdin.write(frame(method, { params }));
}

async function smoke() {
  const textDocument = { uri: 'file:///synthetic/hover.stella' };
  const position = { line: 1, character: 3 };
  const hover = () => request('textDocument/hover', { textDocument, position });
  assert.equal((await hover()).error.code, -32002);
  const initialize = await request('initialize', { processId: null, rootUri: null, capabilities: {} }, true);
  assert.equal(initialize.result.capabilities.hoverProvider, true);
  assert.equal(initialize.result.capabilities.textDocumentSync.change, 1);
  server.stdin.write(Buffer.concat([
    frame('initialized', { params: {} }),
    frame('textDocument/didOpen', { params: { textDocument: {
      ...textDocument, languageId: 'stella', version: 1, text: '// header\r\n😀alpha = 1',
    } } }),
  ]));
  const before = (await hover()).result.contents;
  assert.deepEqual(before, { kind: 'plaintext', value: `${prefix}alpha` });
  notify('textDocument/didChange', {
    textDocument: { ...textDocument, version: 2 }, contentChanges: [{ text: '// header\r\n😀beta = 1' }],
  });
  const after = (await hover()).result.contents;
  assert.deepEqual(after, { kind: 'plaintext', value: `${prefix}beta` });
  notify('textDocument/didChange', {
    textDocument: { ...textDocument, version: 1 }, contentChanges: [{ text: '// header\r\n😀stale = 1' }],
  });
  assert.deepEqual((await hover()).result.contents, after);
  assert.equal((await request('unsupported/request')).error.code, -32601);
  assert.equal((await request('textDocument/hover', { textDocument, position: { line: -1, character: 0 } })).error.code, -32602);
  notify('textDocument/didClose', { textDocument });
  assert.equal((await hover()).result, null);
  assert.equal((await request('shutdown')).result, null);
  notify('exit');
  const [code, signal] = await closed;
  assert.equal(signal, null);
  assert.equal(code, 0);
  assert.equal(stderr, '');
  assert.equal(buffer.length, 0);
  console.log(JSON.stringify({ before: before.value, after: after.value, code, protocol: 'stdio LSP' }));
}

const timeout = setTimeout(() => {
  console.error('Language server smoke timed out.');
  server.kill();
  process.exitCode = 1;
}, 10_000);

smoke().catch((error) => {
  console.error(error);
  server.kill();
  process.exitCode = 1;
}).finally(() => clearTimeout(timeout));
