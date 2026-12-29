import { EmptyFileSystem, URI } from 'langium';
import { DiagnosticSeverity } from 'vscode-languageserver-types';
import { isProgram } from '../.tmp/upstream/src/language/generated/ast.js';
import { createAnalyzer } from '../src/analyzer.js';
import { evaluate } from './evaluation.js';
import curriculum from './curriculum.json';

const maximumBytes = 32 * 1024;
const encoder = new TextEncoder();
const uri = URI.file('/practice.stella');
const {shared} = createAnalyzer(EmptyFileSystem);
const diagnosticsInRussian: Record<string, string> = {
  STELLA_RETURN_TYPE: 'Тип результата. Сравни выражение после return и тип после стрелки.',
  STELLA_ARGUMENT_TYPE: 'Тип аргумента. Сравни выражение с типом параметра.',
  STELLA_UNRESOLVED_NAME: 'Имя не найдено. Проверь написание и объявление.',
  STELLA_BRANCH_TYPES: 'Ветки then и else должны иметь один тип.',
  STELLA_INPUT_LIMIT: 'Документ превышает предел размера или вложенности.',
  MISSING_EXTENSION: 'Для этой конструкции нужно расширение языка.',
};
let busy = false;

self.addEventListener('message', async event => {
  const {id, task, text, run} = event.data ?? {};
  if (busy || !Number.isSafeInteger(id) || id < 0 || typeof text !== 'string' ||
      typeof task !== 'string' || typeof run !== 'boolean') return;
  const exercise = curriculum.find(item => item.id === task);
  if (!exercise) return;
  busy = true;
  try {
    if (text.length > maximumBytes || encoder.encode(text).length > maximumBytes) {
      self.postMessage({id, error:'Вставь код короче 32 КиБ.'});
      return;
    }
    const document = shared.workspace.LangiumDocuments.createDocument(uri, text);
    try {
      await shared.workspace.DocumentBuilder.build([document], {validation: true});
      const all = document.diagnostics ?? [];
      const hasErrors = all.some(item => item.severity === DiagnosticSeverity.Error);
      const diagnostics = all.slice(0, 20).map(item => ({
        line: item.range.start.line, character: item.range.start.character,
        severity: item.severity === DiagnosticSeverity.Error ? 'error' : 'warning',
        message: item.message.slice(0, 360),
        explanation: typeof item.code === 'string' && Object.hasOwn(diagnosticsInRussian, item.code)
          ? diagnosticsInRussian[item.code] : undefined,
      }));
      const value = document.parseResult.value;
      const results = run && !hasErrors && isProgram(value) ? exercise.cases.map(test => {
        try {
          const actual = evaluate(value, test.input);
          return {...test, actual, passed: actual === test.expected};
        } catch (error) {
          return {...test, error: error instanceof Error ? error.message : 'Вычисление не завершилось.', passed:false};
        }
      }) : [];
      self.postMessage({id, diagnostics, hasErrors, results, hiddenDiagnostics: Math.max(0, all.length - diagnostics.length)});
    } finally {
      await shared.workspace.DocumentBuilder.update([], [uri]);
    }
  } catch {
    self.postMessage({id, error:'Проверка остановилась. Измени код или повтори попытку.'});
  } finally {
    busy = false;
  }
});
