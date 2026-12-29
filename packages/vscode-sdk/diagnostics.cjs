'use strict';

const limit = 131072;
const maxIssues = 200;

// Compare by code point, then let analyze derive the UTF-16 range.
// A pure insertion also replaces one adjacent character to anchor the action.
function lineFix(source,{corrected,message,title}) {
  if (typeof corrected!=='string' || !source || !corrected.isWellFormed() || /[\r\n\0]/.test(corrected))
    throw new Error('В fix-line нужна одна строка и непустой исходный текст.');
  if (source===corrected) return undefined;
  const a=Array.from(source), b=Array.from(corrected);
  let left=0, right=0;
  while (left<a.length && a[left]===b[left]) left++;
  while (right<a.length-left && right<b.length-left && a[a.length-1-right]===b[b.length-1-right]) right++;
  if (left+right===a.length) {
    if (left) left--;
    else right--;
  }
  return {before:a.slice(0,left).join(''),fragment:a.slice(left,a.length-right).join(''),
    message,title,replacement:b.slice(left,b.length-right).join('')};
}

function analyze(check, text) {
  if (typeof text !== 'string' || text.length > limit || !text.isWellFormed() || text.includes('\0'))
    throw new Error('Для проверки нужен текст до 131072 единиц UTF-16.');
  const result = [];
  for (const [line,source] of text.split(/\r\n|\n|\r/).entries()) {
    const issues = check(source);
    if (!Array.isArray(issues)) throw new TypeError('check-line должна возвращать list<issue>.');
    for (const raw of issues) {
      const issue=Object.hasOwn(raw,'corrected')?lineFix(source,raw):raw;
      if (!issue) continue;
      const {before,fragment,message,title,replacement}=issue;
      function valid(value) {
        return typeof value === 'string' && value.isWellFormed() && !/[\r\n\0]/.test(value);
      }
      const start = before === undefined ? source.indexOf(fragment) :
        valid(before) && source.startsWith(before + fragment) ? before.length : -1;
      if (!valid(fragment) || !fragment || start < 0 || !valid(message) || !message.trim())
        throw new Error('Строка '+(line+1)+' — проверь фрагмент и сообщение в check-line.');
      const item = {line,start,end:start+fragment.length,message};
      if (title !== undefined || replacement !== undefined) {
        if (!valid(title) || !title.trim() || !valid(replacement) || replacement === fragment)
          throw new Error('Строка '+(line+1)+' — исправление должно менять текст и иметь название.');
        Object.assign(item,{title,replacement});
      }
      result.push(item);
      if (result.length === maxIssues) return result;
    }
  }
  return result;
}

function install(api,owner,rule,check,source) {
  const {workspace,languages} = api;
  const collection = languages.createDiagnosticCollection(rule.setting);
  owner.use(collection);
  const states = new Map();
  const fixes = new Map();
  const command = rule.setting+'._apply';
  const kind = api.CodeActionKind.QuickFix;
  let warned = false;

  function forget(doc) {
    const key = doc.uri.toString();
    const state = states.get(key);
    if (!state || state.doc !== doc) return;
    clearTimeout(state.timer);
    for (const row of state.rows) fixes.delete(row.id);
    states.delete(key);
    if (state.rows.length) collection.delete(doc.uri);
  }
  function matches(doc) {
    return !owner.signal.aborted && !doc.isClosed && doc.uri.scheme === 'file' &&
      rule.languages.includes(doc.languageId) &&
      (!rule.extensions || rule.extensions.some(ext=>doc.uri.path.toLowerCase().endsWith(ext))) &&
      workspace.getConfiguration(undefined,doc.uri).get(rule.setting,true) === true;
  }
  function current(state) {
    return states.get(state.doc.uri.toString()) === state && state.version === state.doc.version && matches(state.doc);
  }
  function publish(state) {
    if (!current(state)) return;
    const {doc} = state;
    try {
      if (doc.offsetAt(doc.lineAt(doc.lineCount-1).range.end) > limit) throw new RangeError();
      const items = analyze(check,doc.getText());
      if (!current(state)) return;
      for (const item of items) {
        const range = new api.Range(item.line,item.start,item.line,item.end);
        const diagnostic = new api.Diagnostic(range,item.message,api.DiagnosticSeverity.Error);
        diagnostic.source = source;
        const row = {diagnostic,item,state};
        if (item.title) {
          row.original = doc.getText(range);
          row.id = require('node:crypto').randomUUID();
          fixes.set(row.id,row);
        }
        state.rows.push(row);
      }
      if (state.rows.length) collection.set(doc.uri,state.rows.map(r=>r.diagnostic));
    } catch {
      forget(doc);
      if (!warned && !owner.signal.aborted) {
        warned = true;
        void api.window.showWarningMessage(source+' — проверка пропущена. Проверь размер файла и функцию check-line.');
      }
    }
  }
  function schedule(doc) {
    if (owner.signal.aborted || doc.isClosed) return;
    const key = doc.uri.toString();
    const old = states.get(key);
    if (old) forget(old.doc);
    if (!matches(doc)) return;
    const state = {doc,version:doc.version,rows:[]};
    states.set(key,state);
    state.timer = setTimeout(()=>publish(state),120);
  }
  owner.use(()=>{
    for (const state of states.values()) clearTimeout(state.timer);
    states.clear();
    fixes.clear();
  });
  owner.use(api.commands.registerCommand(command,async id=>{
    const row = fixes.get(id);
    if (!row || !current(row.state)) return false;
    const {doc} = row.state;
    const range = row.diagnostic.range;
    if (doc.getText(range) !== row.original) return false;
    const edit = new api.WorkspaceEdit();
    edit.replace(doc.uri,range,row.item.replacement);
    fixes.delete(id);
    try {
      const applied = await workspace.applyEdit(edit);
      if (!applied) throw new Error('Edit rejected');
      return true;
    } catch {
      if (current(row.state)) fixes.set(id,row);
      void api.window.showWarningMessage(source+' — не удалось применить исправление.');
      return false;
    }
  }));
  const selector = rule.languages.map(language=>({language,scheme:'file'}));
  owner.use(languages.registerCodeActionsProvider(selector,{
    provideCodeActions(doc,range,context,token) {
      const state = states.get(doc.uri.toString());
      if (!state || state.doc !== doc || !current(state) || token.isCancellationRequested ||
          (context.only && !context.only.contains(kind))) return [];
      const actions = [];
      for (const {diagnostic,item,id} of state.rows) {
        if (!fixes.has(id) || !diagnostic.range.intersection(range)) continue;
        const action = new api.CodeAction(item.title,kind);
        action.diagnostics = [diagnostic];
        action.command = {command,title:item.title,arguments:[id]};
        actions.push(action);
      }
      return actions;
    }
  },{providedCodeActionKinds:[kind]}));
  owner.use(workspace.onDidOpenTextDocument(schedule));
  owner.use(workspace.onDidChangeTextDocument(event=>{
    if (event.contentChanges.length) schedule(event.document);
  }));
  owner.use(workspace.onDidCloseTextDocument(forget));
  owner.use(workspace.onDidChangeConfiguration(event=>{
    for (const doc of workspace.textDocuments)
      if (event.affectsConfiguration(rule.setting,doc.uri)) schedule(doc);
  }));
  for (const doc of workspace.textDocuments) schedule(doc);
}
module.exports = {analyze,install};
