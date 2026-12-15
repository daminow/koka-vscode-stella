'use strict';

const {serve} = require('./server-sdk.cjs');

function inRange(text) {
  return text.split(/\r\n|\n|\r/);
}

async function start() {
  const model = await import('./koka/model.mjs');
  const limits = 200;
  process.exitCode = await serve({
    hover: model.hover,
    definition(text, line, column) {
      const lines = inRange(text);
      if (lines.length > limits) return null;
      const target = model.definition(lines.join('\n'), line, column);
      if (!Number.isInteger(target) || target < 0 || target >= lines.length) return null;
      const declaration = /^\s*let ([A-Za-z_][A-Za-z_0-9]*)\s*$/.exec(lines[target]);
      if (!declaration) return null;
      const character = lines[target].indexOf('let ') + 4;
      return {start: {line: target, character},
        end: {line: target, character: character + declaration[1].length}};
    },
    diagnostics(text) {
      const lines = inRange(text);
      if (lines.length > limits) return [{
        message: 'Terms checks up to 200 lines. Split this example to resume analysis.',
        range: {start: {line: limits, character: 0}, end: {line: limits, character: 0}},
      }];
      const normalized = lines.join('\n');
      const issues = lines.flatMap((source, line) => {
        const use = /^\s*use ([A-Za-z_][A-Za-z_0-9]*)\s*$/.exec(source);
        if (!use) return [];
        const message = model.check_line(normalized, line);
        if (!message) return [];
        const character = source.indexOf('use ') + 4;
        return [{message, range: {start: {line, character},
          end: {line, character: character + use[1].length}}}];
      });
      if (issues.length <= 100) return issues;
      return [...issues.slice(0, 99), {
        message: 'More diagnostics are available after fixing the first 99.',
        range: issues[99].range,
      }];
    },
  });
}

start().catch(() => {
  process.stderr.write('Could not start the Terms language server.\n');
  process.exitCode = 1;
}).finally(() => process.stdin.destroy());
