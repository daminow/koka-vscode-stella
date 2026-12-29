'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {createHash, randomUUID} = require('node:crypto');

const root = process.env.STELLA_WORKSPACE_ROOT;
const session = randomUUID();
const controls = path.join(root, 'lifecycle-control.json');
const events = path.join(root, 'lifecycle-events.jsonl');
const documents = new Map();
const serverRequests = new Map();
const attemptedSnapshots = new Set();
let pendingDiagnostic;
const hash = (text) => createHash('sha256').update(text, 'utf8').digest('hex');

function event(name, extra = {}) {
  fs.appendFileSync(events, JSON.stringify({name, session, pid: process.pid, ...extra}) + '\n');
}

function send(message) {
  if (process.connected) process.send({jsonrpc: '2.0', ...message});
}

function result(id, value) {
  send({id, result: value});
}

function error(id, code, message) {
  send({id, error: {code, message}});
}

function control() {
  return JSON.parse(fs.readFileSync(controls, 'utf8'));
}

function updateDocument(document) {
  documents.set(document.uri, document);
  event('document', {uri: document.uri, version: document.version});
  if (!control().diagnosticSequence) return;
  const diagnostic = (message) => ({
    range: {start: {line: 0, character: 0}, end: {line: 0, character: 8}}, severity: 1, message,
  });
  const publication = (diagnostics, version = document.version) => ({
    method: 'kokaStella/diagnostics', params: {uri: document.uri, opening: document.opening, version, diagnostics},
  });
  if (document.text.includes('diagnostic-old')) {
    pendingDiagnostic = publication([diagnostic('obsolete diagnostic')]);
    event('diagnosticHeld', {version: document.version});
  } else if (document.text.includes('diagnostic-new')) {
    const current = publication([diagnostic('current diagnostic')]);
    const old = pendingDiagnostic;
    pendingDiagnostic = undefined;
    send(current);
    if (old) {
      setTimeout(() => send(old), 160);
      setTimeout(() => send({...old, params: {...old.params, version: document.version, opening: 'previous-open'}}), 230);
      setTimeout(() => send(current), 320);
    }
  } else {
    send(publication([]));
  }
}

function syntaxTree(id, request) {
  const settings = control();
  event('tree', {id, version: request.version});
  if (settings.crashOnTree) {
    fs.writeFileSync(controls, '{}');
    process.exit(22);
  }
  if (settings.contentModifiedOnce && !attemptedSnapshots.has(request.digest)) {
    attemptedSnapshots.add(request.digest);
    error(id, -32801, 'Content modified');
    return;
  }
  const open = documents.get(request.uri);
  if (open?.version !== request.version || hash(open.text) !== request.digest) {
    error(id, -32801, 'Content modified');
    return;
  }
  const complete = () => {
    if (settings.invalidTree) {
      result(id, {...request, session, partial: false,
        tree: {kind: 'Program', name: '', start: 0, end: 2 ** 32, children: []}});
      return;
    }
    const {start = 0, end = open.text.length} = settings.span ?? {};
    const tree = {kind: 'Program', name: '', start, end, children: []};
    if (settings.nodes) {
      tree.children = Array.from({length: settings.nodes - 1}, () => ({...tree, children: []}));
    }
    if (settings.depth) {
      let tail = tree;
      for (let depth = 0; depth < settings.depth; depth += 1) {
        const child = {...tail, children: []};
        tail.children.push(child);
        tail = child;
      }
    }
    const response = {...request, session, partial: !!settings.partialTree, tree};
    if (settings.extraField) response.extra = 'irrelevant';
    if (settings.wireBytes) {
      let remaining = settings.wireBytes - Buffer.byteLength(JSON.stringify(response), 'utf8');
      for (const node of tree.children) {
        const triples = Math.min(80, Math.floor(remaining / 3));
        const singles = Math.min(80 - triples, remaining - 3 * triples);
        node.name = '界'.repeat(triples) + 'a'.repeat(singles);
        remaining -= 3 * triples + singles;
      }
      if (remaining !== 0 || Buffer.byteLength(JSON.stringify(response), 'utf8') !== settings.wireBytes) {
        throw new Error('Could not build exact wire-size fixture');
      }
    }
    result(id, response);
    event('treeComplete', {id});
  };
  if (settings.requestEdit) {
    const editId = 'edit-' + id;
    serverRequests.set(editId, (reply) => {
      event('serverEditResult', {applied: reply.result?.applied});
      complete();
    });
    send({id: editId, method: 'workspace/applyEdit', params: {edit: {changes: {
      [request.uri]: [{range: {start: {line: 0, character: 0}, end: {line: 0, character: 0}}, newText: 'EDIT'}],
    }}}});
  } else if (settings.delayContentModified) {
    setTimeout(() => error(id, -32801, 'Content modified'), settings.delayContentModified);
  } else if (settings.delayTree) {
    setTimeout(complete, settings.delayTree);
  } else {
    complete();
  }
}

process.on('message', ({id, method, params, ...response}) => {
  switch (method) {
    case 'initialize': {
      const settings = control();
      event('initialize', {inheritedParentMarker: 'STELLA_LIFECYCLE_PARENT_MARKER' in process.env});
      if (settings.crashOnInitialize) process.exit(21);
      const initialize = () => result(id, {capabilities: {textDocumentSync: 1}});
      if (settings.delayInitialize) setTimeout(initialize, settings.delayInitialize);
      else initialize();
      break;
    }
    case 'shutdown':
      result(id, null);
      break;
    case 'exit':
      process.exit(0);
      break;
    case 'textDocument/didOpen':
      updateDocument({...params.textDocument, opening: params.opening});
      break;
    case 'textDocument/didChange':
      updateDocument({...documents.get(params.textDocument.uri), ...params.textDocument, text: params.contentChanges.at(-1).text});
      break;
    case 'textDocument/didClose':
      documents.delete(params.textDocument.uri);
      break;
    case 'kokaStella/syntaxTree':
      syntaxTree(id, params);
      break;
    case '$/cancelRequest':
      event('cancel', {id: params.id});
      break;
    case undefined: {
      const handler = serverRequests.get(id);
      if (handler) {
        serverRequests.delete(id);
        handler(response);
      }
      break;
    }
    default:
      if (id !== undefined) error(id, -32601, 'Unknown lifecycle fixture request');
  }
});
