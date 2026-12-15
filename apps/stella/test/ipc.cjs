'use strict';
const {fork} = require('node:child_process');
const {fileURLToPath, pathToFileURL} = require('node:url');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const digest = text => createHash('sha256').update(text, 'utf8').digest('hex');

async function probe(modulePath, legacy = false, referenceDefinitions = false) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stella-ipc-'));
  const docs = {};
  for (const name of ['identity', 'boolean', 'wrong-type']) {
    const file = name === 'boolean' ? 'пример Bool 🦷.stella' : name + '.stella';
    const text = fs.readFileSync(path.join(__dirname, 'fixtures', name + '.stella'), 'utf8');
    fs.writeFileSync(path.join(root, file), text);
    docs[name] = {uri: pathToFileURL(path.join(root, file)).href, text, languageId: 'stella', version: 1};
  }
  const child = fork(path.resolve(modulePath), ['--node-ipc'], {
    cwd: root, env: {STELLA_WORKSPACE_ROOT: root,
      ...(referenceDefinitions ? {STELLA_DEFINITIONS: 'reference-0.1.3'} : {})},
    execArgv: [], stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  });
  const pending = new Map();
  const diagnostics = new Map();
  const exited = new Promise(resolve => child.once('close', resolve));
  let next = 0;
  let stderr = '';
  child.stderr.on('data', bytes => { stderr = (stderr + bytes.toString()).slice(-500); });
  child.on('message', message => {
    if (message.method && message.id !== undefined) {
      const result = message.method === 'workspace/configuration' ? message.params.items.map(() => null) : null;
      child.send({jsonrpc: '2.0', id: message.id, result});
    } else if (message.method === 'textDocument/publishDiagnostics') {
      diagnostics.set(message.params.uri, message.params.diagnostics);
    } else if (pending.has(message.id)) {
      pending.get(message.id)(message);
    }
  });
  function notify(method, params) { child.send({jsonrpc: '2.0', method, params}); }
  function request(method, params) {
    return new Promise((resolve, reject) => {
      const id = ++next;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(Error('Timed out waiting for ' + method + ' ' + stderr));
      }, 8000);
      pending.set(id, message => {
        clearTimeout(timer);
        pending.delete(id);
        if (message.error) reject(Object.assign(Error(message.error.message), {code: message.error.code}));
        else resolve(message.result);
      });
      child.send({jsonrpc: '2.0', id, method, params});
    });
  }
  const position = (doc, line, character) => ({textDocument: {uri: doc.uri}, position: {line, character}});
  const tree = params => request('kokaStella/syntaxTree', params);
  async function current(params) {
    for (let i = 0; i < 40; i++) {
      try { return await tree(params); }
      catch (error) { if (error.code !== -32801 || i === 39) throw error; await delay(60); }
    }
  }
  try {
    const rootUri = pathToFileURL(root).href;
    const init = await request('initialize', {processId: process.pid, rootUri,
      workspaceFolders: [{uri: rootUri, name: 'test'}], capabilities: {workspace: {}, textDocument: {}}});
    notify('initialized', {});
    for (const doc of Object.values(docs)) notify('textDocument/didOpen', {textDocument: doc});
    for (let i = 0; i < 120 && diagnostics.size < 3; i++) await delay(50);
    assert.ok(Object.values(docs).every(doc => diagnostics.has(doc.uri)), 'Missing diagnostics publication');
    const hover = async doc => {
      const character = doc.text.split('\n')[1].lastIndexOf('return ') + 7;
      return (await request('textDocument/hover', position(doc, 1, character)))?.contents ?? null;
    };
    const hoverNat = await hover(docs.identity);
    const hoverBool = await hover(docs.boolean);
    const definitions = await request('textDocument/definition', position(docs.identity, 2, 35));
    const target = definitions?.find(link => link.targetUri === docs.identity.uri && link.targetSelectionRange.start.line === 1);
    assert.deepEqual(target?.targetSelectionRange, {start: {line: 1, character: 3}, end: {line: 1, character: 11}});
    const result = {
      hoverNat, hoverBool, definition: {file: 'identity.stella', selection: target.targetSelectionRange},
      diagnostics: Object.fromEntries(Object.entries(docs).map(([name, doc]) =>
        [name, diagnostics.get(doc.uri).map(d => ({message:d.message, range:d.range}))])),
      capabilities: {hover: !!init.capabilities.hoverProvider, definition: !!init.capabilities.definitionProvider},
    };
    if (referenceDefinitions) {
      const location = position(docs.identity, 2, 35);
      const burst = await Promise.allSettled(Array.from({length: 3}, () => request('textDocument/definition', location)));
      assert.equal(burst.filter(item => item.status === 'fulfilled' && item.value?.length).length, 2);
      assert.equal(burst.filter(item => item.status === 'rejected' && item.reason.code === -32001).length, 1);
      const outside = pathToFileURL(path.resolve(__dirname, 'fixtures/identity.stella')).href;
      assert.equal(await request('textDocument/definition', {...location, textDocument: {uri: outside}}), null);
      result.referenceChecks = ['bounded-concurrency', 'outside-workspace-refused'];
    }
    if (!legacy) {
      assert.equal(hoverNat?.value, 'Nat');
      assert.equal(hoverBool?.value, 'Bool');
      const problem = result.diagnostics['wrong-type'].find(d => /Bool/.test(d.message) && /Nat/.test(d.message));
      assert.deepEqual(problem?.range, {start: {line: 1, character: 37}, end: {line: 1, character: 41}});
      assert.deepEqual(result.diagnostics.identity, []); assert.deepEqual(result.diagnostics.boolean, []);
      const referenceText = fs.readFileSync(path.join(__dirname, 'fixtures/references.stella'), 'utf8');
      const referencePath = path.join(root, 'references with spaces.stella');
      fs.writeFileSync(referencePath, referenceText);
      const references = {uri: pathToFileURL(referencePath).href, languageId: 'stella', version: 1, text: referenceText};
      assert.equal(init.capabilities.referencesProvider, true);
      const refs = (line, character, includeDeclaration = false) => request('textDocument/references', {
        ...position(references, line, character), context: {includeDeclaration},
      });
      const ranges = entries => entries.map(location => {
        assert.equal(path.relative(referencePath, fileURLToPath(location.uri)), '');
        return [location.range.start.line, location.range.start.character, location.range.end.character];
      }).sort(([lineA, columnA], [lineB, columnB]) => lineA - lineB || columnA - columnB);
      assert.deepEqual(await refs(2, 10), []);
      notify('textDocument/didOpen', {textDocument: references});
      const line = referenceText.split(/\r?\n/)[2];
      const declaration = line.indexOf('value');
      const use = line.lastIndexOf('value');
      for (let i = 0; i < 80 && !diagnostics.has(references.uri); i++) await delay(50);
      assert.deepEqual(ranges(await refs(2, declaration)), [[2, use, use + 5]]);
      assert.deepEqual(ranges(await refs(2, use, true)), [[2, declaration, declaration + 5], [2, use, use + 5]]);
      const completion = await request('textDocument/completion', position(references, 2, use));
      const labels = (completion.items ?? completion).map(item => item.label);
      assert.ok(labels.includes('value'), JSON.stringify(labels));
      assert.ok(!labels.includes('other'), JSON.stringify(labels));
      result.completionChecks = ['local-binding', 'excluded-binding-from-another-function'];

      assert.deepEqual(await refs(4, 10), []);
      assert.deepEqual(await refs(2, 999), []);
      assert.deepEqual(await request('textDocument/references', {
        ...position({uri: pathToFileURL(path.resolve(__dirname, 'fixtures/references.stella')).href}, 2, declaration),
        context: {includeDeclaration: true},
      }), []);
      const updatedLine = line.replaceAll('value', 'updated');
      notify('textDocument/didChange', {textDocument: {uri: references.uri, version: 2},
        contentChanges: [{text: referenceText.replace(line, updatedLine)}]});
      assert.deepEqual(ranges(await refs(2, declaration)), [[2, updatedLine.lastIndexOf('updated'), updatedLine.lastIndexOf('updated') + 7]]);
      notify('textDocument/didClose', {textDocument: {uri: references.uri}});
      assert.deepEqual(await refs(2, declaration), []);
      result.symbolReferenceChecks = ['declaration-toggle', 'separate-bindings', 'unused', 'invalid-position',
        'outside-workspace', 'unsaved-edit', 'closed'];
      const fix = {...docs.identity, uri:pathToFileURL(path.join(root, 'literal.stella')).href,
        text:'language core;\nfn main(n : Nat) -> Nat { return 12 }'};
      fs.writeFileSync(fileURLToPath(fix.uri), fix.text);
      notify('textDocument/didOpen', {textDocument: fix});
      for (let i = 0; i < 80 && !diagnostics.has(fix.uri); i++) await delay(50);
      const known = diagnostics.get(fix.uri)?.find(item => item.code === 'MISSING_EXTENSION');
      assert.ok(known, 'No extension diagnostic: ' + JSON.stringify(diagnostics.get(fix.uri)));
      const actions = (diagnostic = known) => request('textDocument/codeAction', {
        textDocument:{uri:fix.uri}, range:known.range, context:{diagnostics:[diagnostic]},
      });
      const offered = (await actions()).find(item => item.edit?.changes);
      assert.ok(offered, 'No quick fix was offered for the current diagnostic');
      const edits = Object.entries(offered.edit.changes);
      assert.equal(edits.length, 1);
      assert.equal(fileURLToPath(edits[0][0]), fileURLToPath(fix.uri));
      assert.ok(edits[0][1].some(edit => edit.newText.includes('#natural-literals')));
      assert.deepEqual(await actions({...known, code:'UNKNOWN_DIAGNOSTIC'}), []);
      notify('textDocument/didChange', {textDocument:{uri:fix.uri, version:2},
        contentChanges:[{text:fix.text.replace('return 12', 'return n')}]});
      for (let i = 0; i < 80 && diagnostics.get(fix.uri)?.length; i++) await delay(50);
      assert.deepEqual(diagnostics.get(fix.uri), []);
      assert.deepEqual(await actions(), []);
      notify('textDocument/didClose', {textDocument:{uri:fix.uri}});
      assert.deepEqual(await actions(), []);
      result.codeActionChecks = ['known-diagnostic', 'same-file-edit', 'unknown-diagnostic', 'unsaved-edit', 'closed'];
      const doc = docs.identity;
      const params = {schema: 1, uri: doc.uri, version: 1, digest: digest(doc.text)};
      const snapshot = await current(params);
      assert.equal(snapshot.partial, false);
      assert.equal(snapshot.digest, params.digest); assert.equal(snapshot.tree.kind, 'Program');
      assert.ok(snapshot.tree.children.some(node => node.name === 'identity'));
      await assert.rejects(tree({...params, version: 2}), error => error.code === -32801);
      await assert.rejects(tree({...params, digest: digest('unrelated text')}), error => error.code === -32801);
      await assert.rejects(tree({...params, digest: []}), error => error.code === -32602);
      const outside = pathToFileURL(path.join(__dirname, 'fixtures/identity.stella')).href;
      notify('textDocument/didOpen', {textDocument: {...doc, uri: outside}});
      await assert.rejects(tree({...params, uri: outside}), error => error.code === -32602);
      assert.equal(diagnostics.has(outside), false);
      const broken = 'language core;\nfn incomplete(x : Nat) -> Nat { return x\n';
      notify('textDocument/didChange', {textDocument: {uri: doc.uri, version: 2}, contentChanges: [{text: broken}]});
      const recovered = await current({...params, version: 2, digest: digest(broken)});
      assert.equal(recovered.partial, true);
      const nested = 'language core;\nfn deep(n : Nat) -> Nat { return ' + 'succ('.repeat(80) + 'n' + ')'.repeat(80) + ' }\n';
      const many = 'language core;\n' + Array.from({length: 2150}, (_, i) =>
        'fn f' + i + '(n : Nat) -> Nat { return n }\n').join('');
      let version = 2;
      for (const text of [nested, many, 'я'.repeat(550_000)]) {
        version++;
        notify('textDocument/didChange', {textDocument: {uri: doc.uri, version}, contentChanges: [{text}]});
        await assert.rejects(current({...params, version, digest: digest(text)}), error => error.code === -32001);
      }
      for (let i = 0; i < 80 &&
        !diagnostics.get(doc.uri)?.some(item => item.code === 'STELLA_INPUT_LIMIT'); i++) await delay(50);
      assert.deepEqual(diagnostics.get(doc.uri)?.map(item => item.code), ['STELLA_INPUT_LIMIT']);
      const bounded = 'language core;\n' + Array.from({length: 64}, (_, i) =>
        'fn f' + i + '(n : Nat) -> Nat { return n }\n').join('');
      version++;
      notify('textDocument/didChange', {textDocument: {uri: doc.uri, version}, contentChanges: [{text: bounded}]});
      const boundedParams = {...params, version, digest: digest(bounded)};
      await current(boundedParams);
      const timings = [];
      for (let i = 0; i < 15; i++) {
        const start = performance.now();
        const answer = await tree(boundedParams);
        assert.equal(answer.tree.children.filter(node => node.kind === 'DeclFun').length, 64);
        timings.push(performance.now() - start);
      }
      timings.sort((a, b) => a - b);
      result.boundedTree = {functions: 64, iterations: timings.length, medianMs: Math.round(timings[7]), p95Ms: Math.round(timings[14])};
      notify('textDocument/didClose', {textDocument: {uri:doc.uri}});
      await assert.rejects(tree(params), error => error.code === -32801);
      result.treeChecks = ['current', 'wrong-version', 'wrong-digest', 'malformed', 'outside-workspace', 'partial-syntax-recovery', 'max-depth', 'max-nodes', 'max-bytes-and-recovery', 'unicode-path', 'closed'];
    }
    await request('shutdown', null);
    notify('exit');
    const timeout = setTimeout(() => child.kill(), 3000);
    try { assert.equal(await exited, 0); } finally { clearTimeout(timeout); }
    result.exit = 0;
    return result;
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await exited;
    fs.rmSync(root, {recursive: true, force: true});
  }
}
if (require.main === module) {
  probe((process.argv[2] || path.join(require('../scripts/generation.cjs')(), 'dist/server.cjs')), process.argv.includes('--legacy'), process.argv.includes('--reference-definitions'))
    .then(result => console.log(JSON.stringify(result, null, 2)))
    .catch(error => { console.error(error); process.exitCode = 1; });
}
module.exports = {probe};
