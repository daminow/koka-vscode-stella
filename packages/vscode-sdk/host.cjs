'use strict';

const path = require('node:path');
const {createLanguageSession: bindLanguageSession} = require('./language-session.cjs');

class HostError extends Error {
  constructor(code, message, options) {
    super(message, options);
    this.name = 'HostError';
    this.code = code;
  }
}

class StaleResultError extends HostError {
  constructor() {
    super('STALE_DOCUMENT', 'The active document changed while the command was running.');
    this.name = 'StaleResultError';
  }
}

function cancellationError(signal) {
  const error = new HostError('CANCELLED', 'The operation was cancelled.', {cause: signal.reason});
  error.name = 'AbortError';
  return error;
}

function once(cleanup) {
  let pending = true;
  return () => {
    if (!pending) return;
    pending = false;
    cleanup();
  };
}

function createOwner() {
  const controller = new AbortController();
  const resources = new Set();
  function use(resource) {
    const cleanup = once(typeof resource === 'function' ? resource : () => resource.dispose());
    if (controller.signal.aborted) {
      cleanup();
      throw new HostError('RESOURCE_CLOSED', 'The resource owner is closed.');
    }
    const release = () => {
      resources.delete(release);
      cleanup();
    };
    resources.add(release);
    return {dispose: release};
  }
  function dispose() {
    if (controller.signal.aborted) return;
    controller.abort();
    const failures = [];
    for (const release of [...resources].reverse()) {
      try {
        release();
      } catch (error) {
        failures.push(error);
      }
    }
    if (failures.length > 0) throw new AggregateError(failures, 'Could not release all host resources.');
  }
  return {signal: controller.signal, use, dispose};
}

function activateOwned(context, install) {
  const owner = createOwner();
  function rollback(error) {
    const index = context.subscriptions.indexOf(owner);
    if (index >= 0) context.subscriptions.splice(index, 1);
    try {
      owner.dispose();
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], 'Extension activation and cleanup failed.');
    }
    throw error;
  }
  try {
    const result = install(owner);
    context.subscriptions.push(owner);
    if (result && typeof result.then === 'function') {
      return Promise.resolve(result).then(value => {
        if (owner.signal.aborted) throw new HostError('RESOURCE_CLOSED', 'Activation was disposed before startup finished.');
        return value;
      }).catch(rollback);
    }
    if (owner.signal.aborted) throw new HostError('RESOURCE_CLOSED', 'Activation was disposed before startup finished.');
    return result;
  } catch (error) {
    return rollback(error);
  }
}

// A synchronous result can be delivered before setup hands over the disposer.
function oneShot(setup, signal, deliver, cleanupFailure) {
  let disposeSetup;
  let closed = false;
  function cleanup() {
    if (!disposeSetup) return;
    const dispose = disposeSetup;
    disposeSetup = undefined;
    dispose();
  }
  function close() {
    if (closed) return;
    closed = true;
    signal.removeEventListener('abort', abort);
    cleanup();
  }
  function settle(failed, value) {
    if (closed) return;
    try {
      close();
    } catch (error) {
      if (!failed) return deliver(true, error);
      return deliver(true, new AggregateError([value, error], 'Operation and cleanup failed.'));
    }
    deliver(failed, value);
  }
  function abort() {
    settle(true, cancellationError(signal));
  }
  if (signal.aborted) abort();
  else {
    signal.addEventListener('abort', abort, {once: true});
    const wasClosed = closed;
    try {
      const dispose = wasClosed ? undefined : setup(
        (value) => settle(false, value),
        (error) => settle(true, error)
      );
      if (dispose !== undefined && typeof dispose !== 'function') {
        throw new TypeError('Host setup must return a cleanup function or undefined.');
      }
      disposeSetup = dispose;
      if (closed) cleanup();
    } catch (error) {
      if (closed) cleanupFailure(error);
      else settle(true, error);
    }
  }
  return close;
}

const runs = new WeakMap();

function runKoka(start, {signal} = {}) {
  return new Promise((resolve, reject) => {
    const controller = new AbortController();
    const operationSignal = controller.signal;
    const parent = signal ?? operationSignal;
    let result;
    let committed = false;
    const commit = () => {
      if (committed) return;
      committed = true;
      runs.delete(operationSignal);
      if (!operationSignal.aborted) controller.abort();
      if (result.failed) reject(result.value);
      else resolve(result.value);
    };
    const complete = (failed, value) => {
      result = {failed, value};
      queueMicrotask(commit);
    };
    // A synchronous setup may settle and then discover a failed cleanup.
    const cleanupFailure = (error) => {
      if (committed) return;
      if (result?.failed) {
        error = new AggregateError([result.value, error], 'Operation and cleanup failed.');
      }
      complete(true, error);
    };
    runs.set(operationSignal, {fail: (error) => dispatchFailure(error)});
    let dispatchFailure = cleanupFailure;
    oneShot((succeed, fail) => {
      dispatchFailure = fail;
      return start(operationSignal, succeed, fail);
    }, parent, complete, cleanupFailure);
  });
}

// Adapt one callback registration into a Koka foreign operation.
function callbackOperation(setup) {
  return (signal, resolve, reject) => {
    const run = runs.get(signal);
    if (!run) throw new HostError('RESOURCE_CLOSED', 'The Koka operation is closed.');
    let pending;
    let disposed = false;
    const publish = (failed, value) => {
      pending = {failed, value};
      queueMicrotask(() => {
        if (disposed || !pending) return;
        const result = pending;
        pending = undefined;
        try {
          (result.failed ? reject : resolve)(result.value);
        } catch (error) {
          run.fail(error);
        }
      });
    };
    const dispose = oneShot((pass, fail) => setup(signal, pass, fail), signal, publish, (error) => {
      const failure = pending?.failed
        ? new AggregateError([pending.value, error], 'Operation and cleanup failed.')
        : error;
      publish(true, failure);
    });
    return once(() => {
      disposed = true;
      pending = undefined;
      dispose();
    });
  };
}

function promiseOperation(start, decode) {
  return callbackOperation((signal, resolve, reject) => {
    // Promise.resolve assimilates Thenables and calls their method with its receiver.
    Promise.resolve(start(signal)).then(decode).then(resolve, reject);
  });
}

function createLanguageSession(options) {
  return bindLanguageSession(options, {HostError, createOwner, promiseOperation});
}

const snapshots = new WeakMap();

function snapshotActive(window, revision = 0) {
  const editor = window.activeTextEditor;
  if (!editor) throw new HostError('NO_ACTIVE_DOCUMENT', 'NO_ACTIVE_DOCUMENT');
  const document = editor.document;
  const version = document.version;
  const uri = document.uri.toString();
  const uriPath = document.uri.path;
  const firstLine = document.lineAt(0).text;
  if (typeof uri !== 'string' || typeof uriPath !== 'string' || typeof firstLine !== 'string' ||
      !Number.isInteger(version) || version < 1 || version > 2_147_483_647) {
    throw new HostError('INVALID_DOCUMENT', 'The editor returned an invalid document snapshot.');
  }
  const snapshot = Object.freeze({uri, name: path.posix.basename(uriPath), version, firstLine});
  snapshots.set(snapshot, {window, editor, document, revision});
  return snapshot;
}

function assertCurrent(window, snapshot, revision = 0) {
  const original = snapshots.get(snapshot);
  const editor = window.activeTextEditor;
  if (original?.window !== window || original.revision !== revision || editor !== original.editor ||
      editor.document !== original.document || editor.document.isClosed ||
      editor.document.uri.toString() !== snapshot.uri || editor.document.version !== snapshot.version) {
    throw new StaleResultError();
  }
  return snapshot;
}

function createDocumentScope(window, owner) {
  let revision = 0;
  owner.use(window.onDidChangeActiveTextEditor(() => { revision += 1; }));
  function assertOpen() {
    if (owner.signal.aborted) throw new HostError('RESOURCE_CLOSED', 'The document scope is closed.');
  }
  return {
    capture() {
      assertOpen();
      return snapshotActive(window, revision);
    },
    current(snapshot) {
      assertOpen();
      return assertCurrent(window, snapshot, revision);
    },
  };
}

// VS Code registers the channel asynchronously. It exposes no ready event.
// Close the public handle synchronously, but give a newly opened native channel
// a short registration window before teardown to avoid a DisposableStore race.
function lazyOutput(window, name) {
  let channel;
  let created;
  return {
    appendLine(line, reveal = false) {
      if (!channel) {
        channel = window.createOutputChannel(name);
        created = performance.now();
      }
      channel.appendLine(line);
      if (reveal) channel.show(true);
    },
    dispose() {
      if (!channel) return;
      const native = channel;
      channel = undefined;
      const wait = 250 - (performance.now() - created);
      if (wait <= 0) return native.dispose();
      setTimeout(() => {
        try { native.dispose(); }
        catch (error) { console.error('Output channel cleanup failed', error); }
      }, wait);
    },
  };
}

// Create document and output resources only when a command uses them.
function createEditorHost(vscode, context, owner, channelName) {
  let documents;
  let channel;
  function assertOpen() {
    if (owner.signal.aborted) throw new HostError('RESOURCE_CLOSED', 'The editor context is closed.');
  }
  return Object.freeze({
    activeDocument() {
      assertOpen();
      documents ??= createDocumentScope(vscode.window, owner);
      try {
        return documents.capture();
      } catch (error) {
        if (error instanceof HostError && error.code === 'NO_ACTIVE_DOCUMENT') return undefined;
        throw error;
      }
    },
    writeLine(text) {
      assertOpen();
      if (!channel) {
        channel = lazyOutput(vscode.window, channelName);
        owner.use(channel);
      }
      channel.appendLine(text, true);
    },
    guideOperation() {
      assertOpen();
      return openPackagedGuide(vscode, context, owner);
    },
  });
}

// The extension chooses its own packaged guide. Callers cannot supply a path.
function openPackagedGuide(vscode, context, owner) {
  return promiseOperation(async signal => {
    const assertOpen = () => {
      if (signal.aborted || owner.signal.aborted) throw cancellationError(signal.aborted ? signal : owner.signal);
    };
    assertOpen();
    const uri = vscode.Uri.joinPath(context.extensionUri, 'README.md');
    const doc = await vscode.workspace.openTextDocument(uri);
    assertOpen();
    await vscode.window.showTextDocument(doc);
  }, () => undefined);
}

function subscribe(owner, event, listener, onError) {
  let open = true;
  const resource = event((value) => {
    if (!open || owner.signal.aborted) return;
    try {
      // Observe a returned promise when a handler bridges asynchronous Koka work.
      Promise.resolve(listener(value)).catch(onError);
    } catch (error) {
      onError(error);
    }
  });
  return owner.use(() => {
    open = false;
    resource.dispose();
  });
}

function createWorkbench(vscode, owner, documents) {
  function assertOpen() {
    if (owner.signal.aborted) throw new HostError('RESOURCE_CLOSED', 'The workbench is closed.');
  }

  function manage(resource, methods) {
    let open = true;
    const {dispose} = owner.use(() => {
      open = false;
      resource.dispose();
    });
    const handle = {dispose};
    for (const [name, method] of Object.entries(methods)) {
      handle[name] = (...args) => {
        if (!open) throw new HostError('RESOURCE_CLOSED', 'The workbench resource is closed.');
        return method(...args);
      };
    }
    return Object.freeze(handle);
  }

  function command(id, decode, handler) {
    assertOpen();
    let open = true;
    function assertRegistered() {
      assertOpen();
      if (!open) throw new HostError('RESOURCE_CLOSED', 'The command registration is closed.');
    }
    const registration = vscode.commands.registerCommand(id, (...raw) => {
      assertRegistered();
      const args = decode(raw);
      assertRegistered();
      return handler(args);
    });
    return owner.use(() => {
      open = false;
      registration.dispose();
    });
  }

  function stringCommand(id, handler) {
    return command(id, (args) => {
      if (args.length > 32 || !args.every((arg) => typeof arg === 'string' && arg.length <= 4096)) {
        throw new HostError('INVALID_COMMAND_ARGUMENTS', 'Expected up to 32 short string arguments.');
      }
      return args;
    }, handler);
  }

  function stringSetting(section, key) {
    assertOpen();
    const value = vscode.workspace.getConfiguration(section).get(key);
    if (value !== undefined && value !== null && typeof value !== 'string') {
      throw new HostError('INVALID_CONFIGURATION', 'Expected a string configuration value.');
    }
    return value ?? undefined;
  }

  function activeDocument(listener, onError) {
    assertOpen();
    return subscribe(owner, (handler) => vscode.window.onDidChangeActiveTextEditor(handler),
                     (editor) => listener(editor ? documents.capture() : undefined), onError);
  }

  function output(name) {
    assertOpen();
    const channel = lazyOutput(vscode.window, name);
    return manage(channel, {appendLine: (line) => channel.appendLine(line)});
  }

  function status() {
    assertOpen();
    const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left);
    return manage(item, {
      setText(text) { item.text = text; item.show(); },
      hide() { item.hide(); },
    });
  }

  function highlight(options) {
    assertOpen();
    const decoration = vscode.window.createTextEditorDecorationType(options);
    let active;
    return manage(decoration, {
      set(snapshot, start, end) {
        documents.current(snapshot);
        const editor = vscode.window.activeTextEditor;
        const document = editor.document;
        if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start ||
            end > document.getText().length) {
          throw new HostError('INVALID_RANGE', 'The UTF-16 range is outside the current document.');
        }
        const left = document.positionAt(start);
        const right = document.positionAt(end);
        if (document.offsetAt(left) !== start || document.offsetAt(right) !== end) {
          throw new HostError('INVALID_RANGE', 'The range splits a line ending.');
        }
        if (active && active !== editor) active.setDecorations(decoration, []);
        const range = new vscode.Range(left, right);
        editor.setDecorations(decoration, [range]);
        active = editor;
        return range;
      },
      clear() {
        active?.setDecorations(decoration, []);
        active = undefined;
      },
    });
  }

  function tree(viewId, onSelection) {
    assertOpen();
    const owned = createOwner();
    const events = new vscode.EventEmitter();
    owned.use(events);
    let roots = [];
    let nodes = new Set();
    try {
      const view = vscode.window.createTreeView(viewId, {
        treeDataProvider: {
          onDidChangeTreeData: events.event,
          getChildren(node) { return node ? nodes.has(node) ? node.children : [] : roots; },
          getTreeItem(node) {
            const item = new vscode.TreeItem(node.label, node.children.length
              ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None);
            item.id = node.id;
            return item;
          },
        },
      });
      owned.use(view);
      owned.use(view.onDidChangeSelection(({selection}) => {
        const selected = selection[0];
        if (nodes.has(selected)) onSelection(selected.id);
      }));
      return manage(owned, {
        publish(items) {
          const ids = new Set();
          const next = new Set();
          function visit(items, depth) {
            if (!Array.isArray(items) || depth > 64 && items.length > 0 || items.length > 2000 - ids.size) {
              throw new HostError('INVALID_TREE', 'The workbench tree exceeds the supported limits.');
            }
            return Object.freeze(items.map((item) => {
              if (!item || typeof item.id !== 'string' || !item.id || item.id.length > 128 || ids.has(item.id) ||
                  typeof item.label !== 'string' || item.label.length > 512 || ids.size >= 2000) {
                throw new HostError('INVALID_TREE', 'The workbench tree contains an invalid item.');
              }
              ids.add(item.id);
              const node = Object.freeze({id: item.id, label: item.label, children: visit(item.children, depth + 1)});
              next.add(node);
              return node;
            }));
          }
          roots = visit(items, 0);
          nodes = next;
          events.fire();
        },
      });
    } catch (error) {
      owned.dispose();
      throw error;
    }
  }

  return Object.freeze({command, stringCommand, stringSetting, activeDocument, output, status, highlight, tree});
}

module.exports = {
  HostError, StaleResultError, createEditorHost, openPackagedGuide, activateOwned, assertCurrent, callbackOperation, createDocumentScope,
  createLanguageSession, createOwner, createWorkbench, promiseOperation, runKoka, snapshotActive, subscribe,
};
