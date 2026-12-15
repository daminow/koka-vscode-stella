import { open, stat } from 'node:fs/promises';
import { constants } from 'node:fs';
import { resolve, extname } from 'node:path';
import { EmptyFileSystem, URI } from 'langium';
import { DiagnosticSeverity } from 'vscode-languageserver-types';
import { createAnalyzer, maximumDocumentBytes } from './analyzer.js';

const usage = 'Usage: node stella-check.cjs [--json] FILE.stella [FILE.stella ...]';

async function readFile(file: string) {
  if (!(await stat(file)).isFile()) throw new Error('Expected a regular file');
  const handle = await open(file, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > maximumDocumentBytes) throw new Error('Expected a file of at most 1 MiB');
    const buffer = Buffer.alloc(maximumDocumentBytes + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const {bytesRead} = await handle.read(buffer, offset, buffer.length - offset, offset);
      if (bytesRead === 0) break;
      offset += bytesRead;
    }
    if (offset > maximumDocumentBytes) throw new Error('Expected a file of at most 1 MiB');
    return new TextDecoder('utf-8', {fatal: true}).decode(buffer.subarray(0, offset));
  } finally {
    await handle.close();
  }
}

async function main(args: string[]) {
  if (args.length === 1 && args[0] === '--help') {
    console.log(usage);
    return 0;
  }
  const json = args[0] === '--json';
  const files = json ? args.slice(1) : args;
  if (files.length === 0 || files.some(file => extname(file) !== '.stella' || file.startsWith('--'))) {
    console.error(usage);
    return 2;
  }
  const {shared} = createAnalyzer(EmptyFileSystem);
  const results = [];
  let exit = 0;
  for (const file of files) {
    const uri = URI.file(resolve(file));
    try {
      const text = await readFile(file);
      const document = shared.workspace.LangiumDocuments.createDocument(uri, text);
      const diagnostics = await (async () => {
        try {
          await shared.workspace.DocumentBuilder.build([document], {validation: true});
          return document.diagnostics ?? [];
        } finally {
          await shared.workspace.DocumentBuilder.update([], [uri]);
        }
      })();
      if (diagnostics.some(diagnostic => diagnostic.severity === DiagnosticSeverity.Error)) exit = Math.max(exit, 1);
      if (json) results.push({file, diagnostics});
      else {
        for (const {range, severity, code, message} of diagnostics) {
          const level = severity === DiagnosticSeverity.Error ? 'error' : 'warning';
          console.log(`${file}:${range.start.line + 1}:${range.start.character + 1}: ${level}${code ? ' [' + code + ']' : ''}: ${message}`);
        }
        if (diagnostics.length === 0) console.log(`${file}: OK`);
      }
    } catch (error) {
      exit = 2;
      if (json) results.push({file, error: String(error instanceof Error ? error.message : error)});
      else console.error(`${file}: ${error instanceof Error ? error.message : error}`);
    }
  }
  if (json) console.log(JSON.stringify({files: results}));
  return exit;
}

main(process.argv.slice(2)).then(code => { process.exitCode = code; }, error => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 2;
});
