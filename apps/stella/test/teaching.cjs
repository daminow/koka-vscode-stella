'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');

const project = path.resolve(__dirname, '../../..');
const guide = path.join(project, 'docs/ru/stella');
const cli = path.resolve(process.argv[2] ?? path.join(require('../scripts/generation.cjs')(), 'dist/stella-check.cjs'));
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'stella-learning-'));
function check(files, exit) {
  const result = spawnSync(process.execPath, [cli, '--json', ...files],
    {encoding: 'utf8', cwd: temporary, timeout: 15_000});
  assert.ifError(result.error);
  assert.equal(result.status, exit, result.stderr + result.stdout);
  assert.equal(result.stderr, '');
  return JSON.parse(result.stdout).files;
}
function fixture(name, text) {
  const file = path.join(temporary, name + '.stella');
  fs.writeFileSync(file, 'language core;\n' + text + '\n');
  return file;
}
function diagnostic(result, code, highlighted) {
  const match = result.diagnostics.find(entry => entry.code === code);
  assert.ok(match, code + ' missing');
  const line = fs.readFileSync(result.file, 'utf8').split(/\r?\n/)[match.range.start.line];
  assert.equal(line.slice(match.range.start.character, match.range.end.character), highlighted);
}
try {
  const [first, wrong, names] = ['01-first', '02-return-type', '03-names'].map(name =>
    path.join(guide, 'lessons', name + '.stella'));
  const [positive, mismatch, bindings] = check([first, wrong, names], 1);
  assert.deepEqual(positive.diagnostics, []);
  assert.deepEqual(bindings.diagnostics, []);
  diagnostic(mismatch, 'STELLA_RETURN_TYPE', 'flag');
  const corrected = path.join(temporary, 'fixed.stella');
  fs.writeFileSync(corrected, fs.readFileSync(wrong, 'utf8').replace('-> Nat', '-> Bool'));
  assert.deepEqual(check([corrected, first], 0).flatMap(result => result.diagnostics), []);
  const cases = [
    ['argument', 'fn main(flag : Bool) -> Nat { return succ(flag) }', 'STELLA_ARGUMENT_TYPE', 'flag'],
    ['call', 'fn f(x : Nat) -> Nat { return x }\nfn main(flag : Bool) -> Nat { return f(flag) }', 'STELLA_ARGUMENT_TYPE', 'flag'],
    ['unknown', 'fn main(x : Bool) -> Bool { return missing }', 'STELLA_UNRESOLVED_NAME', 'missing'],
    ['branches', 'fn main(x : Bool) -> Nat { return if x then 0 else false }', 'STELLA_BRANCH_TYPES', 'false'],
    ['extension', 'fn main(x : Nat) -> Nat { return 12 }', 'MISSING_EXTENSION', '12'],
  ];
  const bad = cases.map(([name, text]) => fixture(name, text));
  const results = check(bad, 1);
  for (const [index, [, , code, highlighted]] of cases.entries()) {
    diagnostic(results[index], code, highlighted);
  }
  assert.equal(results[3].diagnostics.length, 1);
  const good = fixture('matching', 'fn main(x : Bool) -> Nat { return if x then 0 else succ(0) }');
  assert.deepEqual(check([good], 0)[0].diagnostics, []);
  const twoInputs = fixture('two-inputs', 'extend with #multiparameter-functions;\n' +
    'fn main(power : Bool, alert : Bool) -> Bool { return if power then alert else false }');
  assert.deepEqual(check([twoInputs], 0)[0].diagnostics, []);
  const extension = 'extend with #predecessor;\n';
  const predecessor = fixture('predecessor', extension +
    'fn main(n : Nat) -> Bool { return if Nat::iszero(n) then false else (Nat::iszero(Nat::pred(n))) }');
  assert.deepEqual(check([predecessor], 0)[0].diagnostics, []);
  const invalidPredecessor = fixture('predecessor-argument', extension +
    'fn main(flag : Bool) -> Nat { return Nat::pred(flag) }');
  diagnostic(check([invalidPredecessor], 1)[0], 'STELLA_ARGUMENT_TYPE', 'flag');
  const predecessorBranches = fixture('predecessor-branches', extension +
    'fn main(n : Nat) -> Nat { return if true then Nat::pred(n) else false }');
  diagnostic(check([predecessorBranches], 1)[0], 'STELLA_BRANCH_TYPES', 'false');
  const missingPredecessor = fixture('predecessor-disabled',
    'fn main(n : Nat) -> Nat { return Nat::pred(n) }');
  diagnostic(check([missingPredecessor], 1)[0], 'MISSING_EXTENSION', 'Nat::pred(n)');
  const missing = check([path.join(temporary, 'absent.stella'), first], 2);
  assert.ok(missing[0].error);
  assert.deepEqual(missing[1].diagnostics, []);
  const oversized = fixture('oversized', 'x'.repeat(1024 * 1024));
  assert.match(check([oversized], 2)[0].error, /1 MiB/);
  const invalid = path.join(temporary, 'invalid.stella');
  fs.writeFileSync(invalid, Buffer.from([0xff, 0xfe, 0xff]));
  assert.ok(check([invalid], 2)[0].error);
  const proseDirs = [guide, path.join(project, 'docs/ru/koka'), path.join(project, 'docs/ru/teachers')];
  let links = 0;
  for (const directory of proseDirs) {
    for (const name of fs.readdirSync(directory).filter(name => name.endsWith('.md'))) {
      for (const [, target] of fs.readFileSync(path.join(directory, name), 'utf8').matchAll(/\]\(([^ )]+)\)/g)) {
        if (target.startsWith('http') || target.startsWith('#')) continue;
        assert.ok(fs.existsSync(path.resolve(directory, target.split('#')[0])), `Broken link in ${name} to ${target}`);
        links++;
      }
    }
  }
  console.log(JSON.stringify({lessons: 3, errorExamples: cases.length + 1, localLinks: links,
    matchingIf: true, predecessorChecks: 4, inputFailures: 3, correctedLesson: true}));
} finally {
  fs.rmSync(temporary, {recursive: true, force: true});
}
