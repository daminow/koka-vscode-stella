#!/usr/bin/env python3
"""Compile and exercise the bundled, reviewed compatibility probes."""
import argparse
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

from check_toolchain import compiler_version


def run(argv, cwd, timeout=60):
    return subprocess.run(argv, cwd=cwd, capture_output=True, text=True,
                          timeout=timeout, check=False)


def execute(compiler, expected, work):
    compiler, installed = compiler_version(compiler)
    if installed != expected:
        raise ValueError('Compiler differs from the exact requested version')
    node = shutil.which('node')
    if not node:
        raise ValueError('Node is required for jsnode probes')
    source = Path(__file__).resolve().parent.parent / 'assets' / 'probes'
    names = ['core', 'effects', 'foreign', 'library', 'wrong-type', 'wrong-effect']
    for name in names:
        if not (source / (name + '.kk')).is_file():
            raise ValueError('Required probe is missing: ' + name)
    work.mkdir(parents=True, exist_ok=True)
    results = []
    with tempfile.TemporaryDirectory(prefix='koka-probes-', dir=work) as scratch:
        root = Path(scratch)
        for name in names:
            shutil.copyfile(source / (name + '.kk'), root / (name + '.kk'))
        for level in [0, 2]:
            out = root / ('output-' + str(level))
            base = [compiler, '--target=jsnode', '-j1', '-v0', '--console=raw',
                    '-O' + str(level), '--include=' + str(root), '--outputdir=' + str(out)]
            for name in names:
                negative = {'wrong-type': 'types do not match',
                            'wrong-effect': 'effects do not match'}.get(name)
                mode = '--library' if name == 'library' else '--compile'
                result = run(base + [mode, str(root / (name + '.kk'))], root)
                output = result.stdout + result.stderr
                if negative:
                    passed = (result.returncode != 0 and 'type error:' in output
                              and negative in output and name + '.kk(' in output)
                else:
                    passed = result.returncode == 0
                if not passed:
                    raise ValueError(name + ' compile check failed: ' + output[-1800:])
                if not negative:
                    if name == 'library':
                        script = ('const m = await import(' + json.dumps((out / 'library.mjs').as_uri())
                                  + '); if(m.greet("Koka") !== "Hello, Koka") process.exit(1);')
                        result = run([node, '--input-type=module', '--eval', script], root, 10)
                        expected_output = ''
                    else:
                        result = run([node, str(out / (name + '__main.mjs'))], root, 10)
                        expected_output = {'core': 'ready\nfailed: invalid input\n',
                                           'effects': '42\n',
                                           'foreign': 'KOKA\ncallback: ok\n'}[name]
                    if result.returncode or result.stdout != expected_output or result.stderr:
                        raise ValueError(name + ' runtime assertion failed: ' + (result.stdout + result.stderr)[-1800:])
                results.append({'probe': name, 'optimization': level, 'status': 'passed'})
    return {'version': installed, 'backend': 'jsnode', 'checks': results,
            'scope': 'bundled examples only; VS Code, async host integration and other backends untested'}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--compiler', default='koka')
    parser.add_argument('--expected', required=True)
    parser.add_argument('--work-dir', required=True, type=Path)
    args = parser.parse_args()
    try:
        print(json.dumps(execute(args.compiler, args.expected, args.work_dir.resolve())))
        return 0
    except (ValueError, OSError, subprocess.SubprocessError) as error:
        print(json.dumps({'status': 'failed', 'error': str(error)}))
        return 1


if __name__ == '__main__':
    raise SystemExit(main())
