'use strict';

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

function clientOptions(folder, scope, signal, errorsUri) {
  const synced = new Set();
  const isSupported = (document) => !signal.aborted && matchesDocument(scope, document);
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
    initializationFailedHandler: () => false,
    errorHandler: {
      error: () => ({action: ErrorAction.Shutdown, handled: true}),
      closed: () => ({action: CloseAction.DoNotRestart, handled: true}),
    },
    middleware: {
      async didOpen(document, next) {
        if (isSupported(document)) {
          synced.add(document.uri.toString());
          await next(document);
        }
      },
      async didChange(event, next) {
        if (isSupported(event.document) && synced.has(event.document.uri.toString())) await next(event);
      },
      async didSave(document, next) {
        if (isSupported(document) && synced.has(document.uri.toString())) await next(document);
      },
      async didClose(document, next) {
        if (synced.delete(document.uri.toString()) && !signal.aborted) await next(document);
      },
      handleDiagnostics(uri, diagnostics, next) {
        if (signal.aborted || !scope.contains(uri)) return;
        for (const diagnostic of diagnostics) {
          if (typeof diagnostic.code === 'string' && lessonCodes.has(diagnostic.code)) {
            diagnostic.code = {value: diagnostic.code, target: errorsUri};
          }
        }
        next(uri, diagnostics);
      },
      provideHover(document, position, token, next) {
        if (isSupported(document)) return next(document, position, token);
      },
      async provideDefinition(document, position, token, next) {
        if (!isSupported(document)) return undefined;
        const result = await next(document, position, token);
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
      return {reader: new IPCMessageReader(child), writer: new IPCMessageWriter(child)};
    }, clientOptions(folder, scope, owner.signal, errorsUri));
    client.onRequest('workspace/applyEdit', () => ({
      applied: false, failureReason: 'Stella does not apply server-initiated workspace edits.',
    }));
    function runningChild() {
      return child && child.exitCode === null && child.signalCode === null;
    }
    return {
      value: {client, scope, serverIdentity: undefined},
      start: () => client.start(),
      stop: (timeout) => client.stop(timeout),
      dispose: (timeout) => client.dispose(timeout),
      terminate() { if (runningChild()) child.kill('SIGKILL'); },
      async waitForExit() { if (runningChild()) await exited; },
    };
  }});
}

module.exports = {createSessionManager, matchesDocument};
