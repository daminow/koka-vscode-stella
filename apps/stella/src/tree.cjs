'use strict';

const {createHash, randomUUID} = require('node:crypto');
const vscode = require('vscode');
const {HostError, StaleResultError, promiseOperation, runKoka} = require('@koka-vscode/sdk');
const {matchesDocument} = require('./session.cjs');
const {selectCurrentRange} = require('./navigation.cjs');

const METHOD = 'kokaStella/syntaxTree';
const TEXT_LIMIT = 1_048_576;
const WIRE_LIMIT = 2_097_152;
const NODE_LIMIT = 10_000;
const REQUEST_TIMEOUT = 5_000;
const CONTENT_MODIFIED = -32801;
const RETRIES = [35, 75, 150, 300];
const ENVELOPE_KEYS = new Set(['schema', 'uri', 'version', 'digest', 'session', 'partial', 'tree']);
const NODE_KEYS = new Set(['kind', 'name', 'start', 'end', 'children']);

function digest(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function key(uri, version, textDigest) {
  return JSON.stringify([uri, version, textDigest]);
}

function invalidTree() {
  return new HostError('INVALID_TREE', 'The language server returned an invalid syntax tree.');
}

function hasShape(value, fields) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  let count = 0;
  for (const key in value) {
    if (!fields.has(key) || !Object.hasOwn(value, key)) return false;
    count += 1;
  }
  return count === fields.size;
}

function jsonBytes(value) {
  return Buffer.byteLength(JSON.stringify(value), 'utf8');
}

async function decodeTree(raw, request, session, text, koka, signal) {
  if (!hasShape(raw, ENVELOPE_KEYS) ||
      !Number.isInteger(raw.schema) || raw.schema < 0 || raw.schema > 2147483647 ||
      typeof raw.uri !== 'string' || raw.uri.length > 8192 ||
      !Number.isInteger(raw.version) || raw.version < 1 || raw.version > 2147483647 ||
      typeof raw.digest !== 'string' || !/^[a-f0-9]{64}$/.test(raw.digest) ||
      typeof raw.partial !== 'boolean' || typeof raw.session !== 'string' ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(raw.session) ||
      !koka.current(request, raw, session.value.serverIdentity ?? raw.session)) {
    throw invalidTree();
  }
  const treeId = randomUUID();
  const records = new Map();
  let total = 0;
  let bytes = jsonBytes({...request, session: raw.session, partial: raw.partial, tree: null}) - 4;
  async function visit(node, depth, parentStart, parentEnd) {
    total += 1;
    if (total % 128 === 0) await new Promise((resolve) => setImmediate(resolve));
    if (signal.aborted) throw new HostError('CANCELLED', 'The syntax tree request was cancelled.');
    if (!koka.within_budget(total, depth) || !hasShape(node, NODE_KEYS) ||
        typeof node.kind !== 'string' || node.kind.length > 80 || !koka.valid_kind(node.kind) ||
        typeof node.name !== 'string' || node.name.length > 80 || /[\x00-\x1f\x7f]/.test(node.name) ||
        !Number.isInteger(node.start) || !Number.isInteger(node.end) ||
        node.start < 0 || node.start > text.length || node.end < 0 || node.end > text.length ||
        !koka.valid_span(node.start, node.end, parentStart, parentEnd) ||
        !Array.isArray(node.children) || node.children.length > NODE_LIMIT - total) {
      throw invalidTree();
    }
    const item = {kind: node.kind, name: node.name, start: node.start, end: node.end, children: []};
    // Count each node with empty brackets, plus its child separators and children.
    bytes += jsonBytes(item) + Math.max(0, node.children.length - 1);
    if (bytes > WIRE_LIMIT) throw invalidTree();
    const id = treeId + ':' + total;
    for (const child of node.children) item.children.push(await visit(child, depth + 1, node.start, node.end));
    const record = Object.freeze({
      ...item,
      id,
      children: Object.freeze(item.children),
    });
    records.set(id, record);
    return record;
  }
  const tree = await visit(raw.tree, 0, 0, text.length);
  return {
    response: Object.freeze({...request, session: raw.session, partial: raw.partial, tree}),
    records,
  };
}

function wait(ms, signal) {
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    }
    if (signal.aborted) done();
    else signal.addEventListener('abort', done, {once: true});
  });
}

function createSyntaxTree({owner, documents, workbench, sessions, koka, restart}) {
  const changed = new vscode.EventEmitter();
  owner.use(changed);
  let visible;
  let job;
  let timer;
  let transportRunning = false;
  let transportPending;
  const decoration = workbench.highlight({
    backgroundColor: new vscode.ThemeColor('editor.wordHighlightTextBackground'),
  });
  const provider = {
    onDidChangeTreeData: changed.event,
    getChildren(node) {
      if (node) return visible?.records.get(node.id) === node ? node.children : [];
      return visible ? [visible.response.tree] : [];
    },
    getTreeItem(node) {
      const item = new vscode.TreeItem(koka.label(node.kind, node.name),
        node.children.length > 0 ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None);
      item.id = node.id;
      item.command = {command: 'stellaKoka.selectNode', title: 'Select Stella syntax', arguments: [node.id]};
      return item;
    },
  };
  const view = vscode.window.createTreeView('stellaKoka.tree', {treeDataProvider: provider});
  owner.use(view);
  owner.use(() => invalidate());

  function mark(state) {
    view.message = koka.view_message(state) || undefined;
    changed.fire();
  }

  function invalidate() {
    if (timer) clearTimeout(timer);
    timer = undefined;
    job?.cancel.abort();
    job = undefined;
    visible = undefined;
    decoration.clear();
    mark('');
  }

  function assertCurrent(entry) {
    if (entry.session !== sessions.current()) throw new StaleResultError();
    documents.current(entry.snapshot);
    if (digest(entry.document.getText()) !== entry.request.digest) throw new StaleResultError();
  }

  async function send(entry, signal) {
    const cancelSource = new vscode.CancellationTokenSource();
    const cancel = () => cancelSource.cancel();
    signal.addEventListener('abort', cancel, {once: true});
    if (signal.aborted) cancel();
    let deadline;
    try {
      const operation = (async () => {
        for (let attempt = 0; ; attempt += 1) {
          if (signal.aborted) throw new HostError('CANCELLED', 'The syntax tree request was cancelled.');
          assertCurrent(entry);
          try {
            return await entry.session.value.client.sendRequest(METHOD, entry.request, cancelSource.token);
          } catch (error) {
            const delay = RETRIES[attempt];
            if (error?.code !== CONTENT_MODIFIED || delay === undefined) throw error;
            await wait(delay, signal);
          }
        }
      })();
      const timeout = new Promise((_, reject) => {
        deadline = setTimeout(() => {
          cancelSource.cancel();
          reject(new HostError('TREE_TIMEOUT', 'The syntax tree request timed out.'));
        }, REQUEST_TIMEOUT);
      });
      return await Promise.race([operation, timeout]);
    } finally {
      clearTimeout(deadline);
      signal.removeEventListener('abort', cancel);
      cancelSource.dispose();
    }
  }

  async function drain() {
    if (transportRunning) return;
    transportRunning = true;
    try {
      while (transportPending) {
        const work = transportPending;
        transportPending = undefined;
        try {
          work.resolve(await send(work.entry, work.signal));
        } catch (error) {
          work.reject(error);
          if (error?.code === 'TREE_TIMEOUT') {
            // Let the typed failure settle while holding the transport slot.
            await new Promise((resolve) => setImmediate(resolve));
            if (work.entry.session === sessions.current()) await restart().catch(() => {});
          }
        }
      }
    } finally {
      transportRunning = false;
    }
  }

  function queue(entry, signal) {
    return new Promise((resolve, reject) => {
      transportPending?.reject(new HostError('CANCELLED', 'A newer syntax tree request replaced this one.'));
      transportPending = {entry, signal, resolve, reject};
      void drain();
    });
  }

  async function refresh() {
    let session;
    try {
      session = await sessions.ready();
    } catch (error) {
      mark('unavailable');
      throw error;
    }
    const editor = vscode.window.activeTextEditor;
    if (!editor || !matchesDocument(session.value.scope, editor.document)) {
      invalidate();
      mark('unsupported');
      throw new HostError('UNSUPPORTED_DOCUMENT', 'Open a Stella file from the selected local workspace.');
    }
    const snapshot = documents.capture();
    const document = editor.document;
    const text = document.getText();
    if (text.length > TEXT_LIMIT || /[\uD800-\uDFFF]/u.test(text) || Buffer.byteLength(text, 'utf8') > TEXT_LIMIT) {
      invalidate();
      mark('oversized');
      throw new HostError('UNSUPPORTED_TEXT', 'The document exceeds the syntax tree size or encoding limits.');
    }
    const request = Object.freeze({schema: 1, uri: snapshot.uri, version: snapshot.version, digest: digest(text)});
    const identity = key(request.uri, request.version, request.digest);
    if (job?.identity === identity && job.session === session) return job.promise;
    if (job) job.cancel.abort();
    const cancel = new AbortController();
    const entry = {snapshot, document, session, request, identity, cancel};
    job = entry;
    mark('loading');
    const operation = promiseOperation((signal) => queue(entry, signal),
                                       (raw) => decodeTree(raw, request, session, text, koka, cancel.signal));
    entry.promise = (async () => {
      try {
        const result = await runKoka((signal, resolve, reject) => {
          koka.request_tree(operation, signal, resolve, reject);
        }, {signal: cancel.signal});
        if (job !== entry) throw new StaleResultError();
        assertCurrent(entry);
        session.value.serverIdentity = result.response.session;
        visible = {...entry, ...result};
        mark(visible.response.partial ? 'partial' : '');
        return result.response;
      } catch (error) {
        if (job === entry) {
          visible = undefined;
          const code = error?.code;
          mark(code === 'INVALID_TREE' ? 'invalid' : code === CONTENT_MODIFIED ? 'modified' : 'failed');
        }
        throw error;
      } finally {
        if (job === entry) job = undefined;
      }
    })();
    return entry.promise;
  }

  function schedule() {
    if (!view.visible || owner.signal.aborted) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      if (view.visible) refresh().catch(() => {});
    }, 100);
  }

  async function select(node) {
    const entry = visible;
    const stored = entry?.records.get(typeof node === 'string' ? node : node?.id);
    if (!stored || typeof node !== 'string' && node !== stored) throw new StaleResultError();
    return selectCurrentRange(entry, stored, decoration, () => {
      if (visible !== entry) throw new StaleResultError();
      assertCurrent(entry);
    });
  }

  owner.use(view.onDidChangeVisibility((event) => {
    if (event.visible) schedule();
    else {
      clearTimeout(timer);
      timer = undefined;
    }
  }));
  owner.use(vscode.window.onDidChangeActiveTextEditor(() => {
    invalidate();
    schedule();
  }));
  owner.use(vscode.workspace.onDidChangeTextDocument((event) => {
    if (event.document === vscode.window.activeTextEditor?.document) {
      invalidate();
      schedule();
    }
  }));
  owner.use(vscode.workspace.onDidCloseTextDocument((document) => {
    if (job?.document === document || visible?.document === document) invalidate();
  }));
  return {invalidate, refresh, schedule, select};
}

module.exports = {createSyntaxTree, decodeTree};
