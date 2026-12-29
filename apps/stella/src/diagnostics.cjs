'use strict';

const lessonCodes = new Set([
  'STELLA_RETURN_TYPE', 'STELLA_ARGUMENT_TYPE', 'STELLA_UNRESOLVED_NAME',
  'STELLA_BRANCH_TYPES', 'MISSING_EXTENSION',
]);

function explainDiagnostic(diagnostic) {
  const update = (code, message) => ({...diagnostic, code, message});
  const message = diagnostic.message;
  const returned = /The return type of function ([^\s]+) is ([^\n]+), but the declared return type is ([^\n]+)(?:\n|$)/.exec(message);
  if (returned) {
    const [, name, actual, expected] = returned;
    return update('STELLA_RETURN_TYPE',
      `Function ${name} promises ${expected}, but returns ${actual}. Compare the expression after return with the type after ->.`);
  }
  const call = /The given operands for the call of '([^'\n]+)' don't match\./.exec(message);
  const mismatch = [...message.matchAll(/The type '([^'\n]+)' is not assignable to the type '([^'\n]+)'\./g)];
  if (call && mismatch.length === 1) {
    const [, actual, expected] = mismatch[0];
    return update('STELLA_ARGUMENT_TYPE',
      `${call[1]} expects ${expected} here, but the argument has type ${actual}. Check the parameter type at its declaration.`);
  }
  if (diagnostic.data?.code === 'linking-error' && diagnostic.data.containerType === 'Var' &&
      typeof diagnostic.data.refText === 'string') {
    return update('STELLA_UNRESOLVED_NAME',
      `Cannot find "${diagnostic.data.refText}" here. Check its spelling and the function where it is declared.`);
  }
  return diagnostic;
}

module.exports = {lessonCodes, explainDiagnostic};
