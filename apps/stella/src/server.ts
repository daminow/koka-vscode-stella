import { AstUtils, URI, type AstNode } from 'langium';
import { startLanguageServer } from 'langium/lsp';
import { NodeFileSystemProvider } from 'langium/node';
import { createConnection, ProposedFeatures, ResponseError, LSPErrorCodes } from 'vscode-languageserver/node';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { realpathSync } from 'node:fs';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { Range, type Diagnostic } from 'vscode-languageserver-types';
import { createAnalyzer, maximumDocumentBytes } from './analyzer.js';
import { workspaceScope } from './scope.cjs';
import { referenceDefinition } from './reference-definition.js';

const scope = workspaceScope(process.env.STELLA_WORKSPACE_ROOT);
const session = randomUUID();
const connection = createConnection(ProposedFeatures.all);
const rootUri = pathToFileURL(scope.root).href;
const registerInitialize = connection.onInitialize.bind(connection);
connection.onInitialize = handler => registerInitialize((params, token, progress, result) =>
  handler({...params, rootPath: scope.root, rootUri, workspaceFolders: [{name: 'Stella', uri: rootUri}]}, token, progress, result));

// The server receives the same document boundary as the language client, including
// documents already open in another folder when a session starts or reconnects.
const openings = new Map<string, string>();
const registerClose = connection.onDidCloseTextDocument.bind(connection);
connection.onDidCloseTextDocument = handler => registerClose(params => {
  openings.delete(URI.parse(params.textDocument.uri).toString());
  return handler(params);
});
const registerOpen = connection.onDidOpenTextDocument.bind(connection);
connection.onDidOpenTextDocument = handler => registerOpen(params => {
  const doc = params.textDocument;
  if (doc.languageId === 'stella' && scope.contains(doc.uri)) {
    const opening = (params as {opening?: string}).opening;
    if (typeof opening === 'string') openings.set(URI.parse(doc.uri).toString(), opening);
    return handler(params);
  }
});
const registerChange = connection.onDidChangeTextDocument.bind(connection);
connection.onDidChangeTextDocument = handler => registerChange(params => {
  if (scope.contains(params.textDocument.uri)) return handler(params);
});

class ScopedFiles extends NodeFileSystemProvider {
  private check(uri: URI, directories = false) {
    if (!scope.contains(uri, directories)) throw new Error('Outside Stella workspace');
  }
  override async stat(uri: URI) { this.check(uri, true); return super.stat(uri); }
  override statSync(uri: URI) { this.check(uri, true); return super.statSync(uri); }
  override async exists(uri: URI) { return this.existsSync(uri); }
  override existsSync(uri: URI) { return scope.contains(uri, true); }
  override async readFile(uri: URI) { this.check(uri); return super.readFile(uri); }
  override readFileSync(uri: URI) { this.check(uri); return super.readFileSync(uri); }
  override async readBinary(uri: URI) { this.check(uri); return super.readBinary(uri); }
  override readBinarySync(uri: URI) { this.check(uri); return super.readBinarySync(uri); }
  override async readDirectory(uri: URI) {
    this.check(uri, true);
    return (await super.readDirectory(uri)).filter(entry => !entry.dirent.isSymbolicLink() && scope.contains(entry.uri, true));
  }
  override readDirectorySync(uri: URI) {
    this.check(uri, true);
    return super.readDirectorySync(uri).filter(entry => !entry.dirent.isSymbolicLink() && scope.contains(entry.uri, true));
  }
}

const {shared, Stella, overBudget} = createAnalyzer({connection, fileSystemProvider: () => new ScopedFiles()});
// Keep the identity captured before asynchronous validation, never relabel an old result.
const validator = Stella.validation.DocumentValidator;
const validate = validator.validateDocument.bind(validator);
const validated = new WeakMap<object, {open: TextDocument, version: number}>();
validator.validateDocument = async (...args) => {
  const doc = args[0];
  const open = shared.workspace.TextDocuments.get(doc.uri.toString());
  const version = open?.version;
  const parsed = doc.parseResult;
  const matches = open && (overBudget.has(parsed) || parsed.value.$cstNode?.root.fullText === open.getText());
  const result = await validate(...args);
  if (matches && version !== undefined && open && doc.parseResult === parsed) {
    validated.set(result, {open, version});
  }
  return result;
};
const publish = connection.sendDiagnostics.bind(connection);
connection.sendDiagnostics = params => {
  const snapshot = validated.get(params.diagnostics);
  const open = shared.workspace.TextDocuments.get(params.uri);
  const opening = openings.get(params.uri);
  if (!open) return publish({...params, diagnostics: []});
  if (!snapshot || snapshot.open !== open || snapshot.version !== open.version) return Promise.resolve();
  const message = {...params, version: snapshot.version};
  return opening ? connection.sendNotification('kokaStella/diagnostics', {...message, opening}) : publish(message);
};
const modified = () => new ResponseError(LSPErrorCodes.ContentModified, 'Content modified');
if (process.env.STELLA_DEFINITIONS === 'reference-0.1.3') {
  const registerDefinition = connection.onDefinition.bind(connection);
  connection.onDefinition = () => registerDefinition(async (params, cancel) => {
    const uri = params.textDocument.uri;
    if (!scope.contains(uri)) return null;
    const doc = shared.workspace.TextDocuments.get(uri);
    if (!doc) return null;
    const snapshot = TextDocument.create(uri, doc.languageId, doc.version, doc.getText());
    const result = await referenceDefinition(snapshot, params.position, cancel);
    const latest = shared.workspace.TextDocuments.get(uri);
    if (latest !== doc || latest.version !== snapshot.version || latest.getText() !== snapshot.getText()) throw modified();
    return result;
  });
}
// Stella treats each file as a separate program. Keep reference results tied
// to the open snapshot that supplied the position.
const registerReferences = connection.onReferences.bind(connection);
connection.onReferences = handler => registerReferences(async (params, cancel, progress, partial) => {
  const uri = params.textDocument?.uri;
  if (typeof uri !== 'string' || !scope.contains(uri)) return [];
  const documents = shared.workspace.TextDocuments;
  const document = documents.get(uri);
  if (!document) return [];
  const version = document.version;
  const position = params.position;
  if (!position || !Number.isSafeInteger(position.line) || !Number.isSafeInteger(position.character)) return [];
  const actual = document.positionAt(document.offsetAt(position));
  if (actual.line !== position.line || actual.character !== position.character) return [];
  const locations = await handler(params, cancel, progress, partial);
  if (cancel.isCancellationRequested) throw new ResponseError(LSPErrorCodes.RequestCancelled, 'Cancelled');
  if (documents.get(uri) !== document || document.version !== version) throw modified();
  const normalized = URI.parse(uri).toString();
  return Array.isArray(locations) ? locations.filter(location =>
    location.uri === normalized && scope.contains(location.uri)) : locations;
});

// Recompute the set of available fixes from diagnostics for the current text.
const registerCodeAction = connection.onCodeAction.bind(connection);
connection.onCodeAction = handler => registerCodeAction(async (params, cancel, progress, partial) => {
  const uri = params.textDocument?.uri;
  if (typeof uri !== 'string' || !scope.contains(uri) || !Range.is(params.range)) return [];
  const open = shared.workspace.TextDocuments.get(uri);
  const normalized = URI.parse(uri).toString();
  const parsed = shared.workspace.LangiumDocuments.getDocument(URI.parse(normalized));
  if (!open || !parsed || parsed.parseResult.value.$cstNode?.root.fullText !== open.getText()) return [];
  const version = open.version;
  const reported = params.context?.diagnostics;
  if (!Array.isArray(reported) || reported.length > 50) return [];

  const key = (item: Diagnostic) => JSON.stringify([item.code, item.range.start.line, item.range.start.character,
    item.range.end.line, item.range.end.character]);
  const requested = new Set(reported.filter(item => item && Range.is(item.range)).map(key));
  const diagnostics = (parsed.diagnostics ?? []).filter(item => requested.has(key(item)));
  const replies = await handler({...params, context:{...params.context, diagnostics}}, cancel, progress, partial);
  if (cancel.isCancellationRequested) throw new ResponseError(LSPErrorCodes.RequestCancelled, 'Cancelled');
  if (shared.workspace.TextDocuments.get(uri) !== open || open.version !== version) throw modified();
  if (!Array.isArray(replies)) return replies;

  const valid = ({line, character}) => {
    const actual = open.positionAt(open.offsetAt({line, character}));
    return actual.line === line && actual.character === character;
  };
  return replies.flatMap(action => {
    if (!('edit' in action) || !action.edit?.changes || action.command ||
        action.edit.documentChanges || Object.keys(action.edit.changes).length !== 1) return [];
    const edits = action.edit.changes[normalized];
    if (!Array.isArray(edits) || edits.length === 0 || edits.length > 20 || !edits.every(edit =>
      Range.is(edit.range) && valid(edit.range.start) && valid(edit.range.end) &&
      open.offsetAt(edit.range.start) <= open.offsetAt(edit.range.end) &&
      typeof edit.newText === 'string' && edit.newText.length <= 2048)) return [];
    return [{...action, edit:{changes:{[normalized]:edits}}}];
  });
});

const limits = {inputBytes: maximumDocumentBytes, outputBytes: 2 * 1024 * 1024, nodes: 10000, depth: 128};
const activeTrees = new Set<string>();

interface TreeNode {
  kind: string;
  name: string;
  start: number;
  end: number;
  children: TreeNode[];
}

async function syntaxTree(params, cancel) {
  if (params?.schema !== 1 || typeof params.uri !== 'string' || params.uri.length > 8192 || !Number.isSafeInteger(params.version) ||
      typeof params.digest !== 'string' || !/^[a-f0-9]{64}$/.test(params.digest) || !scope.contains(params.uri)) {
    throw new ResponseError(-32602, 'Invalid syntax tree request');
  }
  const parsed = shared.workspace.LangiumDocuments.getDocument(URI.parse(params.uri));
  const open = shared.workspace.TextDocuments.get(params.uri);
  if (open?.version === params.version && Buffer.byteLength(open.getText(), 'utf8') > limits.inputBytes) {
    throw new ResponseError(-32001, 'Syntax tree input exceeds limits');
  }
  if (parsed && open?.version === params.version && overBudget.get(parsed.parseResult) === open.getText() &&
      createHash('sha256').update(open.getText(), 'utf8').digest('hex') === params.digest) {
    throw new ResponseError(-32001, 'Document exceeds the Stella parser budget');
  }
  const root = parsed?.parseResult.value;
  const text = root?.$cstNode?.root.fullText;
  if (!open || !root || typeof text !== 'string' || open.version !== params.version || text !== open.getText()) throw modified();
  if (/[\uD800-\uDFFF]/u.test(text)) throw new ResponseError(-32602, 'Unsupported document encoding');
  const digest = createHash('sha256').update(text, 'utf8').digest('hex');
  if (digest !== params.digest) throw modified();
  const parse = parsed.parseResult;
  const partial = parse.parserErrors.length !== 0 || parse.lexerErrors.length !== 0;
  const envelope = {schema: 1, uri: params.uri, version: open.version, digest, session, partial};
  let bytes = Buffer.byteLength(JSON.stringify({...envelope, tree: null}), 'utf8') - 4;
  let count = 0;
  async function visit(node: AstNode, depth: number): Promise<TreeNode> {
    if (++count > limits.nodes || depth > limits.depth) throw new ResponseError(-32001, 'Syntax tree exceeds limits');
    if (count % 64 === 0) await new Promise<void>(resolve => setImmediate(resolve));
    if (cancel.isCancellationRequested) throw new ResponseError(LSPErrorCodes.RequestCancelled, 'Cancelled');
    const cst = node.$cstNode;
    if (!cst) throw modified();
    const name = 'name' in node && typeof node.name === 'string' ? node.name.slice(0, 80) : '';
    const children: TreeNode[] = [];
    const record = {kind: node.$type, name, start: cst.offset, end: cst.end, children};
    bytes += Buffer.byteLength(JSON.stringify(record), 'utf8');
    if (bytes > limits.outputBytes) throw new ResponseError(-32001, 'Syntax tree output exceeds limits');
    for (const child of AstUtils.streamContents(node)) {
      if (children.length) bytes++;
      children.push(await visit(child, depth + 1));
    }
    return record;
  }
  const tree = await visit(root, 0);
  const latest = shared.workspace.TextDocuments.get(params.uri);
  if (latest !== open || latest.version !== params.version || parsed?.parseResult.value !== root) throw modified();
  return {...envelope, tree};
}

connection.onRequest('kokaStella/syntaxTree', async (params, cancel) => {
  const uri = params?.uri;
  if (typeof uri !== 'string' || uri.length > 8192 || !scope.contains(uri)) throw new ResponseError(-32602, 'Invalid syntax tree URI');
  const key = realpathSync.native(fileURLToPath(uri));
  if (activeTrees.has(key) || activeTrees.size >= 2) throw new ResponseError(-32002, 'A syntax tree request is already in progress');
  activeTrees.add(key);
  try { return await syntaxTree(params, cancel); }
  finally { activeTrees.delete(key); }
});
startLanguageServer(shared);
