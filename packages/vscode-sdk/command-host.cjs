'use strict';
const vscode = require('vscode');
const {activateOwned, createEditorHost, runKoka, HostError} = require('./host.cjs');
const {argumentsFor, decode} = require('./arguments.cjs');
const {checkSize, transform} = require('./selection.cjs');
const manifest = require('./package.json');
const definitions = require('./commands.json');

async function prompt(command, signal) {
  const values = [];
  const editor = vscode.window.activeTextEditor;
  const document = editor?.document;
  const version = document?.version;
  const cancel = new vscode.CancellationTokenSource();
  const abort = () => cancel.cancel();
  signal.addEventListener('abort', abort, {once:true});
  try {
    for (const spec of command.args) {
      if (Object.hasOwn(spec, 'default') && !spec.prompt) {
        values.push(spec.default);
        continue;
      }
      const title = command.title + ' · ' + (spec.prompt || spec.name);
      const choices = spec.type === 'bool' ? ['false','true'] : spec.choices;
      const input = choices
        ? await vscode.window.showQuickPick(Object.hasOwn(spec,'default')
          ? [String(spec.default),...choices.filter(v=>v!==String(spec.default))] : choices, {title}, cancel.token)
        : await vscode.window.showInputBox({title, value: String(spec.default ?? ''),
          validateInput(value) {
            try { decode(spec,value,true); }
            catch (error) { return error.message; }
            return undefined;
          }}, cancel.token);
      if (input === undefined || signal.aborted) return undefined;
      if (vscode.window.activeTextEditor !== editor || editor?.document !== document ||
          document?.isClosed || document?.version !== version)
        throw new HostError('STALE_DOCUMENT','Документ изменился. Запусти команду заново.');
      values.push(decode(spec,input,true));
    }
    return values;
  } finally {
    signal.removeEventListener('abort',abort);
    cancel.dispose();
  }
}

// Take the ranges before the first prompt. Never retarget delayed input.
async function edit(command, raw, run, signal) {
  const window = vscode.window;
  const editor = window.activeTextEditor;
  const ranges = editor?.selections.filter(range => !range.isEmpty) ?? [];
  if (!ranges.length) {
    void window.showInformationMessage('Сначала выдели текст в редакторе.');
    return false;
  }
  const doc = editor.document;
  const files = command.files;
  if (files && (doc.uri.scheme!=='file' || doc.languageId!==files.language ||
      (files.extension && !doc.uri.path.toLowerCase().endsWith(files.extension)))) {
    void window.showInformationMessage('Выбери файл '+(files.extension || '')+' в режиме '+files.language+'.');
    return false;
  }
  const version = doc.version;
  const spans = ranges.map(range => ({range, start:doc.offsetAt(range.start), end:doc.offsetAt(range.end)}))
    .sort((a,b) => a.start-b.start);
  let length = 0, end = 0;
  for (const span of spans) {
    if (span.start < end || span.end <= span.start)
      throw new HostError('INVALID_RANGE','Выделения должны быть непустыми и не пересекаться.');
    end = span.end;
    length += end-span.start;
  }
  checkSize(length);
  let args;
  if (needsInput(command,raw)) {
    let stale = false;
    const watchEditor = window.onDidChangeActiveTextEditor(() => { stale = true; });
    try {
      const watchSelection = window.onDidChangeTextEditorSelection(event => {
        if (event.textEditor === editor) stale = true;
      });
      try {
        args = await prompt(command,signal);
        if (!args || signal.aborted) return false;
        const current = editor.selections.filter(range => !range.isEmpty);
        if (stale || current.length !== ranges.length || current.some((range,i) => !range.isEqual(ranges[i])))
          throw new HostError('STALE_SELECTION','Выделение изменилось. Повтори команду.');
      } finally { watchSelection.dispose(); }
    } finally { watchEditor.dispose(); }
  } else args = argumentsFor(command,raw);

  const assertCurrent = () => {
    if (signal.aborted) throw new HostError('CANCELLED','Команда отключена.');
    if (window.activeTextEditor !== editor || editor.document !== doc || doc.isClosed || doc.version !== version)
      throw new HostError('STALE_DOCUMENT','Документ изменился. Повтори команду.');
  };
  assertCurrent();
  const changes = [];
  let size = 0;
  for (const {range} of spans) {
    const before = doc.getText(range);
    const after = transform(run,before,args,command.edit==='lines');
    size += after.length;
    checkSize(size);
    if (after !== before) changes.push({range,after});
  }
  if (!changes.length) return false;
  assertCurrent();
  const applied = await editor.edit(builder => {
    for (const {range,after} of changes) builder.replace(range,after);
  }, {undoStopBefore:true,undoStopAfter:true});
  if (!applied) throw new HostError('EDIT_REJECTED','Изменения не применены. Проверь доступ к файлу и повтори команду.');
  return true;
}

function needsInput(command,raw) {
  return !raw.length && command.args.some(s => s.prompt || !Object.hasOwn(s,'default'));
}

exports.activate = async function activate(context) {
  const entry = await import('./runtime/entry.mjs');
  return activateOwned(context, owner => {
    if (typeof entry.symbolRole === 'function')
      require('./symbols.cjs').install(vscode,owner,require('./symbols.json'),entry.symbolRole);
    if (typeof entry.suggestions === 'function')
      require('./assist.cjs').install(vscode,owner,require('./assist.json'),entry.suggestions,manifest.displayName);
    if (typeof entry.checkLine === 'function')
      require('./diagnostics.cjs').install(vscode,owner,require('./diagnostics.json'),entry.checkLine,manifest.displayName);
    if (typeof entry.onSave === 'function') {
      const rule = require('./save.json');
      require('./save.cjs').install(vscode,owner,rule,entry.onSave);
    }
    const host = createEditorHost(vscode,context,owner,manifest.displayName);
    for (const [index, command] of definitions.entries()) {
      const run = entry['run'+index];
      if (typeof run !== 'function') throw Error('Нет обработчика ' + command.id);
      const id = manifest.contributes.commands[index].command;
      owner.use(vscode.commands.registerCommand(id, async (...raw) => {
        if (owner.signal.aborted) throw new HostError('CANCELLED','Команда отключена.');
        if (command.edit) return edit(command,raw,run,owner.signal);
        const args = needsInput(command,raw) ? await prompt(command,owner.signal) : argumentsFor(command,raw);
        if (!args) return undefined;
        return runKoka((signal,resolve,reject) => {
          run(host,signal,resolve,reject,...args);
        }, {signal:owner.signal});
      }));
    }
  });
};
