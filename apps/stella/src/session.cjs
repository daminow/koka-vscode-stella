'use strict';

const {randomUUID} = require('node:crypto');
const {fork} = require('node:child_process');
const vscode = require('vscode');
const {
  CloseAction, ErrorAction, IPCMessageReader, IPCMessageWriter, LanguageClient, RevealOutputChannelOn,
} = require('vscode-languageclient/node');
const {HostError, createLanguageSession} = require('@koka-vscode/sdk');
const {lessonCodes} = require('./diagnostics.cjs');
const {workspaceScope} = require('./scope.cjs');

function matchesDocument(scope, document) {
  return document.languageId === 'stella' && scope.contains(document.uri);
}

function clientOptions(folder, scope, signal, synced, collection) {
  const isSupported = (document) => !signal.aborted && !document.isClosed && matchesDocument(scope, document);
  const quiet = {
    name: 'Stella Language Server',
    append() {}, appendLine() {}, replace() {}, clear() {}, show() {}, hide() {}, dispose() {},
  };
  return {
    documentSelector: [{language: 'stella', scheme: 'file'}],
    workspaceFolder: folder,
    markdown: {isTrusted: false, supportHtml: false},
    outputChannel: quiet,
    traceOutputChannel: quiet,
    revealOutputChannelOn: RevealOutputChannelOn.Never,
    // The session owns cleanup. Returning false makes languageclient 9 call
    // stop() while still starting, which rejects outside its startup promise.
    initializationFailedHandler(error) { throw error; },
    errorHandler: {
      error: () => ({action: ErrorAction.Shutdown, handled: true}),
      async closed() {
        // Let pending initialize settle before languageclient clears its shared
        // startup promise when the child exits during initialization.
        await new Promise(resolve => setImmediate(resolve));
        return {action: CloseAction.DoNotRestart, handled: true};
      },
    },
    middleware: {
      async didOpen(document, next) {
        if (isSupported(document)) {
          synced.set(document.uri.toString(), {document, opening: randomUUID()});
          await next(document);
        }
      },
      async didChange(event, next) {
        if (synced.get(event.document.uri.toString())?.document !== event.document) return;
        collection.delete(event.document.uri);
        if (isSupported(event.document)) await next(event);
      },
      async didSave(document, next) {
        if (isSupported(document) && synced.has(document.uri.toString())) await next(document);
      },
      async didClose(document, next) {
        const key = document.uri.toString();
        if (synced.get(key)?.document !== document || signal.aborted) return;
        synced.delete(key);
        collection.delete(document.uri);
        await next(document);
      },
      // Only the scoped channel below may publish editor diagnostics.
      handleDiagnostics() {},
      async provideHover(document, position, token, next) {
        if (!isSupported(document)) return undefined;
        const version = document.version;
        const hover = await next(document, position, token);
        if (isSupported(document) && !token.isCancellationRequested && document.version === version) return hover;
      },
      async provideDefinition(document, position, token, next) {
        if (!isSupported(document)) return undefined;
        const version = document.version;
        const result = await next(document, position, token);
        if (!isSupported(document) || token.isCancellationRequested || document.version !== version) return undefined;
        const allowed = (entry) => scope.contains(entry?.targetUri ?? entry?.uri);
        if (Array.isArray(result)) return result.filter(allowed);
        return allowed(result) ? result : undefined;
      },
      async provideReferences(document, position, context, token, next) {
        if (!isSupported(document)) return undefined;
        const version = document.version;
        const result = await next(document, position, context, token);
        if (!isSupported(document) || token.isCancellationRequested || document.version !== version) return undefined;
        return result?.filter(entry => entry.uri.toString() === document.uri.toString());
      },
      async provideCodeActions(document, range, context, token, next) {
        if (!isSupported(document)) return undefined;
        const version = document.version;
        const result = await next(document, range, context, token);
        if (!isSupported(document) || token.isCancellationRequested || document.version !== version) return undefined;
        return result;
      },
      workspace: {
        didChangeWorkspaceFolders: async () => {},
      },
      window: {
        showDocument: async () => ({success: false}),
      },
    },
  };
}

function createSessionManager(serverPath, onState, recoveryDelay, errorsUri) {
  return createLanguageSession({onState, recoveryDelay, bind(folder, owner, onClose) {
    const scope = workspaceScope(folder.uri.fsPath);
    const synced = new Map();
    const collection = vscode.languages.createDiagnosticCollection();
    owner.signal.addEventListener('abort', () => { synced.clear(); collection.dispose(); }, {once: true});
    let child;
    let exited;
    const client = new LanguageClient('stellaKoka', 'Stella', async () => {
      if (owner.signal.aborted) throw new HostError('SERVER_STOPPED', 'The Stella server was stopped.');
      const env = {ELECTRON_RUN_AS_NODE: '1', STELLA_WORKSPACE_ROOT: scope.root};
      if (process.platform === 'win32') {
        env.SystemRoot = process.env.SystemRoot;
        env.TEMP = process.env.TEMP;
        env.TMP = process.env.TMP;
      }
      if (vscode.workspace.getConfiguration('stellaKoka').get('definitionEngine') === 'reference-0.1.3') {
        env.STELLA_DEFINITIONS = 'reference-0.1.3';
      }
      child = fork(serverPath, ['--node-ipc'], {
        cwd: scope.root,
        windowsHide: true,
        env,
        execArgv: [],
        stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      });
      exited = new Promise((resolve) => child.once('close', resolve));
      child.once('close', onClose);
      const writer = new IPCMessageWriter(child);
      const write = writer.write.bind(writer);
      writer.write = message => {
        if (message.method === 'textDocument/didOpen') {
          const key = vscode.Uri.parse(message.params.textDocument.uri).toString();
          message = {...message, params: {...message.params, opening: synced.get(key)?.opening}};
        }
        return write(message);
      };
      return {reader: new IPCMessageReader(child), writer};
    }, clientOptions(folder, scope, owner.signal, synced, collection));
    client.onNotification('kokaStella/diagnostics', async message => {
      if (!message || typeof message.uri !== 'string' || !Array.isArray(message.diagnostics)) return;
      const uri = vscode.Uri.parse(message.uri);
      const key = uri.toString();
      const entry = synced.get(key);
      const current = () => entry && !owner.signal.aborted && synced.get(key) === entry &&
        entry.opening === message.opening && !entry.document.isClosed &&
        entry.document.version === message.version && scope.contains(uri);
      if (!current()) return;
      const revision = entry.revision = Symbol();
      const diagnostics = await client.protocol2CodeConverter.asDiagnostics(message.diagnostics);
      if (!current() || entry.revision !== revision) return;
      for (const diagnostic of diagnostics) {
        if (lessonCodes.has(diagnostic.code)) diagnostic.code = {value: diagnostic.code, target: errorsUri};
      }
      collection.set(uri, diagnostics);
    });
    client.onRequest('workspace/applyEdit', () => ({
      applied: false, failureReason: 'Stella does not apply server-initiated workspace edits.',
    }));
    // LanguageClient 9 implements dispose via stop, which rejects after a
    // failed initialize. The session still terminates and awaits the child.
    let failedBeforeRunning = false;
    function runningChild() {
      return child && child.exitCode === null && child.signalCode === null;
    }
    return {
      value: {client, scope, serverIdentity: undefined},
      async start() {
        try {
          await client.start();
        } catch (error) {
          failedBeforeRunning = !client.needsStop();
          throw error;
        }
      },
      stop(timeout) { if (!failedBeforeRunning) return client.stop(timeout); },
      dispose(timeout) { if (!failedBeforeRunning) return client.dispose(timeout); },
      terminate() { if (runningChild()) child.kill('SIGKILL'); },
      async waitForExit() { if (runningChild()) await exited; },
    };
  }});
}

module.exports = {createSessionManager, matchesDocument};
