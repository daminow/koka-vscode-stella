import type { DefaultSharedModuleContext } from 'langium/lsp';
import { DiagnosticSeverity } from 'vscode-languageserver-types';
import { createStellaServices } from '../.tmp/upstream/src/language/stella-module.js';
import { explainDiagnostic } from './diagnostics.cjs';
import { addTeachingChecks } from './teaching-checks.js';

export const maximumDocumentBytes = 1024 * 1024;
const parserNestingLimit = 64;

export function createAnalyzer(context: DefaultSharedModuleContext) {
  const {shared, Stella} = createStellaServices(context);
  const overBudget = new WeakMap<object, string | undefined>();
  const encoder = new TextEncoder();
  // Check real tokens before entering the recursive upstream parser.
  const parser = Stella.parser.LangiumParser;
  const parseDocument = parser.parse.bind(parser);
  parser.parse = function(input, options) {
    const tooLarge = input.length > maximumDocumentBytes || encoder.encode(input).length > maximumDocumentBytes;
    let exhausted = tooLarge;
    let openDelimiters = 0;
    for (let index = 0; !exhausted && openDelimiters <= parserNestingLimit && index < input.length; index++) {
      if ('([{'.includes(input[index])) openDelimiters++;
    }
    if (!exhausted && openDelimiters > parserNestingLimit) {
      let nesting = 0;
      for (const token of Stella.parser.Lexer.tokenize(input).tokens) {
        if (token.image === '(' || token.image === '[' || token.image === '{') nesting++;
        if (token.image === ')' || token.image === ']' || token.image === '}') nesting = Math.max(0, nesting - 1);
        if (nesting > parserNestingLimit) { exhausted = true; break; }
      }
    }
    if (!exhausted) {
      try { return parseDocument(input, options); }
      catch (error) {
        if (!(error instanceof RangeError) || !/call stack/i.test(error.message)) throw error;
      }
    }
    const result = parseDocument('', options);
    overBudget.set(result, tooLarge ? undefined : input);
    for (const error of result.parserErrors) error.message = 'Document exceeds the Stella parser budget.';
    return result;
  };

  const conflictingReturns = addTeachingChecks(Stella);
  const validator = Stella.validation.DocumentValidator;
  const validate = validator.validateDocument.bind(validator);
  validator.validateDocument = async (...args) => {
    const document = args[0];
    if (overBudget.has(document.parseResult)) {
      return [{
        code: 'STELLA_INPUT_LIMIT', severity: DiagnosticSeverity.Error, source: 'stella',
        message: 'Document exceeds the Stella parser budget.',
        range: {start: {line: 0, character: 0}, end: {line: 0, character: 0}},
      }];
    }
    conflictingReturns.delete(document);
    const diagnostics = (await validate(...args)).map(explainDiagnostic);
    const branches = conflictingReturns.get(document);
    const seen = new Set<string>();
    return diagnostics.filter(diagnostic => {
      const range = JSON.stringify(diagnostic.range);
      // The upstream fallback returns 'any' for a conflicting conditional.
      if (diagnostic.code === 'STELLA_RETURN_TYPE' && branches?.has(range) &&
          diagnostic.message.includes('but returns any.')) return false;
      if (diagnostic.code !== 'STELLA_ARGUMENT_TYPE') return true;
      const key = JSON.stringify([range, diagnostic.message]);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  };
  return {shared, Stella, overBudget};
}
