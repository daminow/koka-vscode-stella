'use strict';
const vscode = require('vscode');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const execFile = require('node:util').promisify(require('node:child_process').execFile);
const hash = text => createHash('sha256').update(text).digest('hex');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(name, check) {
  let last;
  const attempts = process.platform === 'win32' ? 200 : 65;
  for (let i = 0; i < attempts; i++) {
    try { const value = await check(); if (value) return value; } catch (e) { last = e; }
    await sleep(110);
  }
  throw Error('Timed out waiting for ' + name + (last ? ': ' + last.message : ''));
}
exports.run = async () => {
  const root = vscode.workspace.workspaceFolders[0].uri;
  const report = {version: vscode.version, node: process.versions.node, platform: process.platform,
    architecture: process.arch, trusted: vscode.workspace.isTrusted, checks: []};
  const output = path.join(root.fsPath, 'result.json');
  const passed = label => report.checks.push(label);
  try {
    const extension = vscode.extensions.getExtension('stella-koka.stella-koka');
    assert.ok(extension, 'Installed Stella extension missing');
    const installation = fs.realpathSync.native(path.join(root.fsPath, '..', 'ext'));
    assert.equal(path.relative(installation, path.dirname(fs.realpathSync.native(extension.extensionPath))), '');
    report.serverSha256 = hash(fs.readFileSync(path.join(extension.extensionPath, 'dist/server.cjs')));
    report.sdkSha256 = JSON.parse(fs.readFileSync(path.join(extension.extensionPath, 'dist/build.json'))).sdkSha256;
    passed('installed-extension');
    const openedAt = performance.now();
    const uri = vscode.Uri.joinPath(root, 'identity.stella');
    const doc = await vscode.workspace.openTextDocument(uri);
    let editor = await vscode.window.showTextDocument(doc);
    assert.equal(doc.languageId, 'stella');
    const syntax = await vscode.commands.executeCommand('_workbench.captureSyntaxTokens', uri);
    assert.ok(JSON.stringify(syntax).includes('keyword.control.stella'));
    passed('textmate-keyword');
    const position = new vscode.Position(3, 0);
    const completions = await until('snippet suggestions', async () => {
      const list = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', uri, position, undefined, 100);
      return list?.items?.find(item => item.kind === vscode.CompletionItemKind.Snippet &&
        (typeof item.label === 'string' ? item.label : item.label.label) === 'lang');
    });
    assert.ok(completions);
    const beforeSnippet = doc.getText();
    const end = doc.positionAt(beforeSnippet.length);
    editor.selection = new vscode.Selection(end, end);
    assert.equal(completions.insertText.value, 'language core;');
    assert.ok(await editor.insertSnippet(completions.insertText, end));
    await until('expanded Stella snippet', () => doc.getText() === beforeSnippet + 'language core;');
    assert.equal(doc.getText(), beforeSnippet + 'language core;');
    await vscode.commands.executeCommand('workbench.action.files.revert');
    assert.equal(doc.getText(), beforeSnippet);
    passed('stella-snippet');
    const relativeServer = path.join(path.basename(path.dirname(installation)), 'ext',
      path.basename(extension.extensionPath), 'dist', 'server.cjs');
    const serverCount = async () => {
      // Process enumeration can take seconds on a hosted Windows desktop.
      // Keep the extension host responsive to save and shutdown events.
      const windows = process.platform === 'win32';
      const options = {encoding:'utf8', windowsHide:true, timeout:90000, maxBuffer:4 * 1024 * 1024};
      const {stdout} = windows
        ? await execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
          `$ErrorActionPreference = "Stop"; Get-CimInstance Win32_Process -Filter "Name = 'Code.exe'" | ForEach-Object CommandLine | ConvertTo-Json -Compress`], options)
        : await execFile('/bin/ps', ['-axo', 'command='], options);
      const commands = windows ? JSON.parse(stdout.trim() || '[]') : stdout.split('\n');
      assert.ok(stdout.trim(), 'Expected a process list including the running editor');
      const normalize = value => windows ? value.replaceAll('\\', '/').toLowerCase() : value;
      return [commands].flat().filter(line => typeof line === 'string' && normalize(line).includes('/' + normalize(relativeServer))).length;
    };
    const api = await extension.activate();
    if (fs.existsSync(path.join(root.fsPath, 'restricted'))) {
      assert.equal(vscode.workspace.isTrusted, false);
      await assert.rejects(api.restart(), /trust/i);
      assert.equal(await serverCount(), 0); passed('restricted-start-refused'); passed('zero-server-processes'); return;
    }
    assert.ok(vscode.workspace.isTrusted);
    await api.ready();
    assert.equal(await serverCount(), 1); passed('one-server-process');
    const a = doc.getText();
    const definition = await until('identity definition', async () => {
      const results = await vscode.commands.executeCommand('vscode.executeDefinitionProvider', uri, new vscode.Position(2, 35));
      return results?.find(r => (r.targetUri ?? r.uri).toString() === uri.toString() &&
        doc.getText(r.targetSelectionRange ?? r.range) === 'identity');
    });
    assert.ok(definition); passed('definition');
    const referenceDefinitions = fs.existsSync(path.join(root.fsPath, 'reference-definitions'));
    if (referenceDefinitions) {
      assert.equal(vscode.workspace.getConfiguration('stellaKoka').get('definitionEngine'), 'reference-0.1.3');
      report.referenceServerSha256 = hash(fs.readFileSync(path.join(extension.extensionPath, 'dist/reference-0.1.3.cjs')));
      assert.equal(await serverCount(), 1);
      passed('reference-definitions-with-packaged-types');
    }
    const hover = async (line, char) => {
      const result = await vscode.commands.executeCommand('vscode.executeHoverProvider', uri, new vscode.Position(line, char));
      return result?.flatMap(r => r.contents.map(c => typeof c === 'string' ? c : c.value)).join('\n') ?? '';
    };
    if (fs.existsSync(path.join(root.fsPath, 'reference'))) {
      const observed = await hover(1, a.split('\n')[1].lastIndexOf('n'));
      report.referenceTypeHover = observed;
      const changed = await editor.edit(edit => edit.replace(new vscode.Range(new vscode.Position(0, 0),
        doc.positionAt(doc.getText().length)), 'language core;\nfn main(flag : Bool) -> Nat { return flag }\n'));
      assert.ok(changed);
      await sleep(750);
      report.referenceTypeDiagnostics = vscode.languages.getDiagnostics(uri).map(d => d.message);
      assert.equal(report.referenceTypeHover, '');
      assert.deepEqual(report.referenceTypeDiagnostics, []);
      passed('reference-server-compatibility');
      await vscode.commands.executeCommand('workbench.action.files.revert');
      return;
    }
    await until('first Nat hover', async () => /\bNat\b/.test(await hover(1, a.split('\n')[1].lastIndexOf('n'))));
    report.firstHoverMs = Math.round(performance.now() - openedAt);
    const firstLesson = vscode.Uri.joinPath(root, '01-first.stella');
    const firstDoc = await vscode.workspace.openTextDocument(firstLesson);
    await vscode.window.showTextDocument(firstDoc);
    assert.equal(firstDoc.languageId, 'stella');
    const exampleLine = firstDoc.lineAt(3).text;
    const argument = new vscode.Position(3, exampleLine.indexOf('succ(n)') + 'succ('.length);
    await until('first lesson type', async () => {
      const results = await vscode.commands.executeCommand('vscode.executeHoverProvider', firstLesson, argument);
      return results.some(result => result.contents.some(content => /\bNat\b/.test(typeof content === 'string' ? content : content.value)));
    });
    passed('first-lesson-hover');
    editor = await vscode.window.showTextDocument(doc);
    const referencesUri = vscode.Uri.joinPath(root, 'references.stella');
    const referenceDoc = await vscode.workspace.openTextDocument(referencesUri);
    const referenceEditor = await vscode.window.showTextDocument(referenceDoc);
    const references = (line, character) => vscode.commands.executeCommand('vscode.executeReferenceProvider',
      referencesUri, new vscode.Position(line, character));
    const sameRanges = (results, expected) => {
      if (!Array.isArray(results) || results.length !== expected.length) return false;
      assert.ok(results.every(item => item.uri.toString() === referencesUri.toString()));
      return JSON.stringify(results.map(item => [item.range.start.line, item.range.start.character,
        referenceDoc.getText(item.range)]).sort(([lineA, columnA], [lineB, columnB]) => lineA - lineB || columnA - columnB)) === JSON.stringify(expected);
    };
    const sourceLine = referenceDoc.lineAt(2);
    const declarationColumn = sourceLine.text.indexOf('value');
    const usageColumn = sourceLine.text.lastIndexOf('value');
    await until('references on the right binding', async () => sameRanges(await references(2, usageColumn),
      [[2, declarationColumn, 'value'], [2, usageColumn, 'value']]));
    assert.ok(await referenceEditor.edit(edit => edit.replace(sourceLine.range, sourceLine.text.replaceAll('value', 'updated'))));
    await until('references on unsaved text', async () => sameRanges(await references(2, declarationColumn),
      [[2, declarationColumn, 'updated'], [2, usageColumn + 2, 'updated']]));
    assert.ok(referenceDoc.isDirty && !fs.readFileSync(referencesUri.fsPath, 'utf8').includes('updated'));
    await vscode.commands.executeCommand('workbench.action.files.revert');
    editor = await vscode.window.showTextDocument(doc);
    passed('symbol-references');
    passed('symbol-references-unsaved');
    const first = await until('first syntax tree', () => api.refresh());
    assert.equal(first.digest, hash(a));
    const replace = async text => {
      const end = doc.positionAt(doc.getText().length);
      assert.ok(await editor.edit(edit => edit.replace(new vscode.Range(new vscode.Position(0, 0), end), text)));
    };
    await replace('language core;\nfn main(flag : Bool) -> Nat { return flag }\n');
    await until('type error', () => vscode.languages.getDiagnostics(uri).some(d =>
      d.severity === vscode.DiagnosticSeverity.Error && doc.getText(d.range) === 'flag' &&
      d.code?.value === 'STELLA_RETURN_TYPE' && d.code.target.fsPath.endsWith(path.join('learn', 'errors.md')) &&
      /Bool/.test(d.message) && /Nat/.test(d.message)));
    passed('type-error-range');
    const b = '// 🦷\r\nlanguage core;\r\nfn main(fresh : Bool) -> Bool { return fresh }\r\n';
    const fixedAt = performance.now();
    await replace(b);
    const buffer = doc.getText();
    assert.ok(doc.isDirty && buffer.includes('🦷'));
    await assert.rejects(api.select(first.tree));
    await until('diagnostics clear', () => vscode.languages.getDiagnostics(uri).length === 0);
    report.diagnosticsClearMs = Math.round(performance.now() - fixedAt);
    await api.restart();
    const second = await until('restarted tree', () => api.refresh());
    assert.notEqual(second.session, first.session);
    assert.equal(second.version, doc.version); assert.equal(second.digest, hash(buffer)); assert.equal(fs.readFileSync(uri.fsPath, 'utf8'), a);
    const flatten = node => [node, ...node.children.flatMap(flatten)];
    const node = flatten(second.tree).find(n => buffer.slice(n.start, n.end) === 'fresh' && n.kind === 'Var');
    assert.ok(node, 'Expected an expression node for fresh');
    assert.equal(await api.select(node), 'fresh'); assert.equal(doc.getText(editor.selection), 'fresh');
    await until('Bool hover', async () => /\bBool\b/.test(await hover(2, doc.lineAt(2).text.lastIndexOf('fresh') + 2)));
    if (referenceDefinitions) {
      const line = doc.lineAt(2).text;
      const declaration = line.indexOf('fresh');
      const unsavedDefinition = await vscode.commands.executeCommand('vscode.executeDefinitionProvider',
        uri, new vscode.Position(2, line.lastIndexOf('fresh') + 2));
      assert.ok(unsavedDefinition.some(link => {
        const range = link.targetSelectionRange ?? link.range;
        return (link.targetUri ?? link.uri).toString() === uri.toString()
          && range.start.line === 2 && range.start.character === declaration && doc.getText(range) === 'fresh';
      }), 'The reference server must resolve the unsaved declaration');
      passed('reference-definition-unsaved-restart');
    }
    passed('hover-Nat-Bool'); passed('stale-selection-refused'); passed('unsaved-restart'); passed('utf16-tree-selection');
    report.diskDigest = hash(a); report.bufferDigest = hash(buffer);
    await vscode.commands.executeCommand('workbench.action.files.revert');
    const guide = path.join(extension.extensionPath, 'assets', 'learn', 'README.md');
    assert.match(fs.readFileSync(guide, 'utf8'), /Начать со Stella/u);
    await vscode.commands.executeCommand('stellaKoka.openGuide');
    passed('offline-learning-guide');
    passed('diagnostic-help-link');
  } catch (e) {
    report.error = String(e.message ?? e); throw e;
  } finally {
    fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
  }
};
