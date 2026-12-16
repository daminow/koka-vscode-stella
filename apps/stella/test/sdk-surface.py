"""Check the shipped SDK's public imports, positive API use, type and effect rejection."""

import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import tarfile
import tempfile


ROOT = Path(__file__).resolve().parents[3]
PUBLIC = {'vscode/bridge', 'vscode/document', 'vscode/session', 'vscode/workbench'}
IMPORT = re.compile(r'^\s*(?:pub\s+)?import\s+(?:[\w/-]+\s*=\s*)?([\w/-]+)', re.M)
REQUIRE = re.compile(r'''\brequire\(\s*['"]([^'"]+)['"]\s*\)''')
CASES = {
    'public-api': (
        'pub fun fixture(host : workbench) : ioc disposable\n'
        '  val output = create-output(host, "Reports")\n'
        '  append-line(output, "Ready")\n'
        '  output.dispose\n'
        '  register-string-command(host, "demo.inspect", fn(_) { "ready" })\n',
        None,
    ),
    'wrong-type': (
        'pub fun fixture(host : workbench) : ioc disposable\n'
        '  register-string-command(host, "demo.inspect", fn(_) { 42 })\n',
        r'type error:[\s\S]*\bint\b[\s\S]*\bstring\b|type error:[\s\S]*\bstring\b[\s\S]*\bint\b',
    ),
    'wrong-effect': (
        'pub fun fixture(host : workbench) : total output-channel\n'
        '  create-output(host, "Reports")\n',
        r'type error:[\s\S]*(effect|ioc)',
    ),
    'session-api': (
        'pub fun exercise(manager : language-session, target : session-target, cancel : signal,\n'
        '                 resolve : (string) -> ioc (), reject : (host-error) -> ioc ()) : ioc ()\n'
        '  finish(fn() {\n'
        '    match await-host(start-operation(manager, target), cancel)\n'
        '      Failed(error) -> Failed(error)\n'
        '      Succeeded(_) -> match await-void(stop-operation(manager), cancel)\n'
        '        Failed(error) -> Failed(error)\n'
        '        Succeeded(_) -> Succeeded("started-and-stopped")\n'
        '  }, resolve, reject)\n'
        'pub fun fail-later(operation : host-operation<host-void>, cancel : signal,\n'
        '                   resolve : (string) -> ioc (), reject : (host-error) -> ioc ()) : ioc ()\n'
        '  finish(fn() {\n'
        '    match await-void(operation, cancel)\n'
        '      Failed(error) -> Failed(error)\n'
        '      Succeeded(_) -> throw("late Koka exception")\n'
        '  }, resolve, reject)\n',
        None,
    ),
}


def koka_imports(source):
    sdk = {name for name in IMPORT.findall(source) if name.startswith('vscode/')}
    if sdk - PUBLIC:
        raise ValueError('Private SDK import: ' + ', '.join(sorted(sdk - PUBLIC)))
    return sdk


def audited_imports():
    reads = [
        (ROOT / 'apps/stella/src', '@koka-vscode/sdk'),
        (ROOT / 'examples/document-command', './sdk/host.cjs'),
    ]
    result = {}
    for folder, entry in reads:
        observed = set()
        for source in sorted(folder.glob('*.kk')):
            observed.update(koka_imports(source.read_text(encoding='utf-8')))
        modules = set()
        for source in sorted(folder.glob('*.cjs')):
            modules.update(REQUIRE.findall(source.read_text(encoding='utf-8')))
        sdk_entries = {name for name in modules if '@koka-vscode/sdk' in name or 'vscode-sdk/' in name or '/sdk/' in name}
        if not observed or sdk_entries != {entry}:
            raise ValueError('Unexpected SDK imports in ' + str(folder.relative_to(ROOT)))
        result[str(folder.relative_to(ROOT))] = sorted(observed | {entry})
    return result


def compile_cases(compiler, work, env):
    results = {}
    for module, (body, expected_error) in CASES.items():
        file = work / (module + '.kk')
        imports = ('import vscode/bridge\nimport vscode/session\n' if module == 'session-api'
                   else 'import vscode/workbench\n')
        file.write_text(f'module {module}\n\n{imports}\n' + body, encoding='utf-8')
        command = [str(compiler), '--target=jsnode', '-j1', '-O2', '-v0', '--console=raw',
                   '--include=' + str(work), '--include=' + str(work / 'package'),
                   '--outputdir=' + str(work / 'generated'), '--library', str(file)]
        check = subprocess.run(command, cwd=work, env=env, text=True, capture_output=True, timeout=25)
        if expected_error:
            if not check.returncode or not re.search(expected_error, check.stdout + check.stderr):
                raise RuntimeError('Incorrect failure for ' + module + '\n' + (check.stdout + check.stderr)[-1600:])
            results[module] = 'rejected as expected'
        else:
            check.check_returncode()
            results[module] = 'passed'
    return results


def verify_session(work, env):
    host = work / 'node_modules' / '@koka-vscode'
    host.mkdir(parents=True)
    (host / 'sdk').symlink_to(work / 'package', target_is_directory=True)
    script = '''
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {exercise, fail_later} from "./generated/session_dash_api.mjs";
import host from "@koka-vscode/sdk";
const require = createRequire(import.meta.url);
assert.throws(() => require("@koka-vscode/sdk/language-session.cjs"),
              {code: "ERR_PACKAGE_PATH_NOT_EXPORTED"});
const calls = [];
const manager = host.createLanguageSession({
  onState() {},
  recoveryDelay: () => -1,
  bind(target, owner) {
    assert.equal(target, "fixture");
    owner.use(() => { calls.push("cleaned"); });
    return {
      value: {target},
      async start() { calls.push("started"); },
      async stop() { calls.push("stopped"); },
      async dispose() { calls.push("disposed"); },
      terminate() {},
      async waitForExit() {},
    };
  },
});
assert.equal(await host.runKoka((signal, resolve, reject) => {
  exercise(manager, "fixture", signal, resolve, reject);
}), "started-and-stopped");
assert.deepEqual(calls, ["started", "cleaned", "stopped", "disposed"]);
await manager.dispose();
await assert.rejects(manager.ready(), {code: "RESOURCE_CLOSED"});
await assert.rejects(host.runKoka((signal, resolve, reject) => {
  fail_later(host.promiseOperation(() => Promise.resolve(), () => undefined), signal, resolve, reject);
}), {message: "late Koka exception"});
'''
    subprocess.run(['node', '--input-type=module', '--eval', script], cwd=work, env=env, check=True, timeout=10)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--archive', required=True, type=Path)
    parser.add_argument('--compiler', required=True, type=Path)
    args = parser.parse_args()
    compiler = args.compiler.resolve(strict=True)
    env = {key: value for key, value in os.environ.items() if not key.startswith('KOKA')}
    version = subprocess.check_output([str(compiler), '--version'], env=env, text=True, timeout=5)
    if not re.search(r'^\s*Koka\s+(?:version\s+)?v?3\.2\.9\b', version, re.I | re.M):
        raise ValueError('Expected Koka 3.2.9')
    consumers = audited_imports()
    try:
        koka_imports('import internal = vscode/internal/resource\n')
    except ValueError as error:
        if not str(error).startswith('Private SDK import: '):
            raise
    else:
        raise RuntimeError('The SDK import check accepted a private module.')
    with tempfile.TemporaryDirectory(prefix='stella-sdk-surface-') as directory:
        work = Path(directory)
        with tarfile.open(args.archive.resolve(strict=True), 'r:gz') as archive:
            members = archive.getmembers()
            shipped = {item.name.removeprefix('package/').removesuffix('.kk')
                       for item in members if item.name.endswith('.kk')}
            if shipped != PUBLIC or any(not item.isfile() or not item.name.startswith('package/') for item in members):
                raise ValueError('The SDK archive contains an unexpected module or entry.')
            archive.extractall(work, filter='data')
        checks = compile_cases(compiler, work, env)
        verify_session(work, env)
        checks['sessionRuntimeAndLateKokaException'] = 'passed'
    print(json.dumps({'consumers': consumers, 'privateImport': 'rejected as expected', 'checks': checks}))


if __name__ == '__main__':
    main()
