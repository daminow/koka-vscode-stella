'use strict';

const {mapLines}=require('./selection.cjs');
const limit = 131072;
function check(text) {
  if (typeof text !== 'string' || !text.isWellFormed() || text.includes('\0'))
    throw new TypeError('Нужен корректный текст без нулевых символов.');
  if (text.length > limit) throw new RangeError('Предел форматирования — 131072 единицы UTF-16.');
}

// Keep the formatter independent of the platform and reject unstable results.
function format(run, text, eol = text.includes('\r\n') ? '\r\n' : '\n', lines=false) {
  check(text);
  const input = text.replaceAll('\r\n','\n');
  if (input.includes('\r') || input.replaceAll('\n',eol) !== text)
    throw new Error('В документе смешаны окончания строк.');
  const apply = lines ? value=>mapLines(run,value,[]) : run;
  const result = apply(input);
  check(result);
  if (result.includes('\r')) throw new Error('Функция format-document должна использовать LF.');
  if (result === input) return text;
  if (input.trim() && !result.trim()) throw new Error('Форматирование удаляет всё содержимое.');
  if (apply(result) !== result) throw new Error('Повторное форматирование меняет результат.');
  const output = result.replaceAll('\n',eol);
  check(output);
  return output;
}

function edits(api, doc, before, after, eol) {
  if (before === after) return [];
  const original = before.split(eol), formatted = after.split(eol);
  if (original.length === formatted.length) {
    const changes = [];
    for (let i=0; i<original.length; i++) {
      if (original[i] !== formatted[i])
        changes.push(api.TextEdit.replace(doc.lineAt(i).range,formatted[i]));
      if (changes.length > 1000) break;
    }
    if (changes.length <= 1000) return changes;
  }
  const range = new api.Range(doc.positionAt(0),doc.positionAt(before.length));
  return [api.TextEdit.replace(range,after)];
}

function install(api, owner, rule, run) {
  if (typeof run !== 'function') throw new Error('Нет функции format-document.');
  let warned = false;
  owner.use(api.workspace.onWillSaveTextDocument(event => {
    const doc = event.document;
    if (owner.signal.aborted || doc.isClosed || doc.isUntitled || doc.uri.scheme !== 'file' ||
        !rule.languages.includes(doc.languageId) ||
        (rule.extensions && !rule.extensions.some(ext => doc.uri.path.toLowerCase().endsWith(ext)))) return;
    if (api.workspace.getConfiguration(undefined,doc.uri).get(rule.setting,true) !== true) return;
    const version = doc.version;
    // Register during dispatch. Never save again or edit the active editor.
    event.waitUntil(Promise.resolve().then(() => {
      const current = () => !owner.signal.aborted && !doc.isClosed && doc.version === version;
      if (!current()) return [];
      if (doc.offsetAt(doc.lineAt(doc.lineCount-1).range.end) > limit)
        throw new RangeError('Документ слишком большой.');
      const eol = doc.eol === api.EndOfLine.CRLF ? '\r\n' : '\n';
      const text = doc.getText();
      const changes = edits(api,doc,text,format(run,text,eol,rule.lines),eol);
      return current() ? changes : [];
    }).catch(() => {
      if (!warned && !owner.signal.aborted) {
        warned = true;
        void api.window.showWarningMessage('Форматирование пропущено. Проверь размер файла и функцию форматирования.');
      }
      return [];
    }));
  }));
}
module.exports = {format,install};
