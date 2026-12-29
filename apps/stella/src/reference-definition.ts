import { fork } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { URI } from 'langium';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createMessageConnection, IPCMessageReader, IPCMessageWriter } from 'vscode-jsonrpc/node';
import { LSPErrorCodes, Position, Range, ResponseError, type CancellationToken, type DefinitionLink } from 'vscode-languageserver/node';
import type { TextDocument } from 'vscode-languageserver-textdocument';

const maximumBytes = 1024 * 1024;
const maximumDuration = 6000;
let active = 0;

function validPosition(snapshot: TextDocument, position: Position): boolean {
  if (!Position.is(position)) return false;
  const actual = snapshot.positionAt(snapshot.offsetAt(position));
  return actual.line === position.line && actual.character === position.character;
}

function validRange(snapshot: TextDocument, range: Range): boolean {
  return Range.is(range) && validPosition(snapshot, range.start) && validPosition(snapshot, range.end)
    && snapshot.offsetAt(range.start) <= snapshot.offsetAt(range.end);
}

export async function referenceDefinition(
  snapshot: TextDocument, position: Position, cancel: CancellationToken
): Promise<DefinitionLink[] | null> {
  if (cancel.isCancellationRequested) throw new ResponseError(LSPErrorCodes.RequestCancelled, 'Cancelled');
  if (!validPosition(snapshot, position)) return null;
  const text = snapshot.getText();
  if (Buffer.byteLength(text, 'utf8') > maximumBytes || active >= 2) {
    throw new ResponseError(-32001, 'The Stella reference definition budget was exceeded');
  }
  active++;
  let directory: string | undefined;
  let child: ReturnType<typeof fork> | undefined;
  let closed: Promise<void> | undefined;
  let connection: ReturnType<typeof createMessageConnection> | undefined;
  let timer: NodeJS.Timeout | undefined;
  let cancelListener: { dispose(): void } | undefined;
  const clean = () => {
    if (child?.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    if (directory && process.platform !== 'win32') rmSync(directory, { recursive: true, force: true });
  };
  process.once('exit', clean);
  try {
    directory = mkdtempSync(join(tmpdir(), 'stella-reference-'));
    const file = join(directory, 'definition.stella');
    // Only the empty placeholder lives on disk. Send the snapshot over IPC.
    writeFileSync(file, '', { flag: 'wx' });
    const mirror = URI.file(file).toString();
    const rootUri = pathToFileURL(directory).href;
    child = fork(join(__dirname, 'reference-0.1.3.cjs'), ['--node-ipc'], {
      cwd: directory,
      env: { ELECTRON_RUN_AS_NODE: '1',
        ...(process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {}) },
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      execArgv: ['--max-old-space-size=128'],
    });
    closed = new Promise(resolve => child!.once('close', resolve));
    const peer = createMessageConnection(new IPCMessageReader(child), new IPCMessageWriter(child));
    connection = peer;
    const abort = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new ResponseError(-32002, 'Stella reference definition timed out')), maximumDuration);
      cancelListener = cancel.onCancellationRequested(() =>
        reject(new ResponseError(LSPErrorCodes.RequestCancelled, 'Cancelled')));
      child!.once('error', () => reject(new ResponseError(-32002, 'Stella reference server could not start')));
      peer.onClose(() => reject(new ResponseError(-32002, 'Stella reference connection closed')));
    });
    peer.onRequest('workspace/configuration', params => params.items.map(() => null));
    peer.listen();
    const definition = async () => {
      await peer.sendRequest('initialize', {
        processId: process.pid, rootUri,
        capabilities: { workspace: {}, textDocument: { definition: { linkSupport: true } } },
        workspaceFolders: [{ uri: rootUri, name: 'Stella' }],
      });
      await peer.sendNotification('initialized', {});
      await peer.sendNotification('textDocument/didOpen', {
        textDocument: { uri: mirror, languageId: 'stella', version: 1, text },
      });
      const links = await peer.sendRequest<DefinitionLink[] | null>('textDocument/definition', {
        textDocument: { uri: mirror }, position,
      }, cancel);
      await peer.sendRequest('shutdown', null);
      await peer.sendNotification('exit');
      return links;
    };
    const links = await Promise.race([definition(), abort]);
    if (!Array.isArray(links)) return null;
    return links.filter(link => link?.targetUri === mirror
      && validRange(snapshot, link.targetRange) && validRange(snapshot, link.targetSelectionRange))
      .map(link => ({
        targetUri: snapshot.uri, targetRange: link.targetRange, targetSelectionRange: link.targetSelectionRange,
        ...(link.originSelectionRange && validRange(snapshot, link.originSelectionRange)
          ? { originSelectionRange: link.originSelectionRange } : {}),
      }));
  } finally {
    clearTimeout(timer);
    cancelListener?.dispose();
    connection?.dispose();
    process.off('exit', clean);
    try {
      if (child?.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      await closed;
      if (directory) await rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
    } finally { active--; }
  }
}
