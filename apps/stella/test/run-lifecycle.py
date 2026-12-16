"""Test the Stella client in an isolated VS Code host with a controlled IPC server."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
import tempfile


APP = Path(__file__).resolve().parents[1]


def copy_extension(destination, dist):
    shutil.copyfile(APP / 'package.json', destination / 'package.json')
    shutil.copytree(APP / 'assets', destination / 'assets')
    built = destination / 'dist'
    shutil.copytree(dist / 'koka', built / 'koka', ignore=shutil.ignore_patterns('*.kki'))
    shutil.copyfile(dist / 'extension.cjs', built / 'extension.cjs')
    shutil.copyfile(APP / 'test/fixtures/lifecycle-server.cjs', built / 'server.cjs')
    sdk = json.loads((dist / 'build.json').read_text(encoding='utf-8'))['sdkSha256']
    adapter = APP / '.tmp' / ('sdk-' + sdk) / 'package' / 'host.cjs'
    bundle = '''
const esbuild = require('esbuild');
esbuild.buildSync({entryPoints: ['test/navigation-probe.cjs'], outfile: process.argv[1],
  alias: {'@koka-vscode/sdk': process.argv[2]}, bundle: true, platform: 'node',
  format: 'cjs', target: 'node20', external: ['vscode']});
'''
    subprocess.run(['node', '--eval', bundle, str(built / 'navigation-probe.cjs'), str(adapter)],
                   cwd=APP, check=True, timeout=15)


def run_host(args, work):
    extension = work / 'extension'
    extension.mkdir()
    copy_extension(extension, args.dist)
    for name in ('primary', 'secondary'):
        folder = work / name
        folder.mkdir()
        (folder / 'sample.stella').write_text('language core;\n', encoding='utf-8')
        (folder / 'lifecycle-control.json').write_text('{}', encoding='utf-8')
    workspace = work / 'lifecycle.code-workspace'
    workspace.write_text(json.dumps({'folders': [{'path': 'primary'}]}), encoding='utf-8')
    settings = work / 'profile' / 'User' / 'settings.json'
    settings.parent.mkdir(parents=True)
    settings.write_text(json.dumps({
        'security.workspace.trust.startupPrompt': 'never',
        'extensions.autoUpdate': False,
        'update.mode': 'none',
        'telemetry.telemetryLevel': 'off',
        'workbench.startupEditor': 'none',
    }), encoding='utf-8')
    command = [
        str(args.code), '--disable-workspace-trust', '--disable-extensions', '--disable-telemetry',
        '--disable-updates', '--skip-welcome', '--skip-release-notes',
        f'--user-data-dir={work / "profile"}', f'--extensions-dir={work / "extensions"}',
        f'--extensionDevelopmentPath={extension}', f'--extensionTestsPath={APP / "test/lifecycle-host.cjs"}',
        str(workspace),
    ]
    env = {key: value for key, value in os.environ.items()
           if key in {'HOME', 'USER', 'PATH', 'TMPDIR', 'LANG', 'SHELL', 'LOGNAME', 'LC_ALL'}}
    env['STELLA_LIFECYCLE_PARENT_MARKER'] = 'sentinel'
    with subprocess.Popen(command, env=env, cwd=work, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                          start_new_session=True) as process:
        try:
            output, _ = process.communicate(timeout=110)
        except subprocess.TimeoutExpired:
            os.killpg(process.pid, signal.SIGKILL)
            process.communicate()
            raise RuntimeError('VS Code lifecycle host timed out after 110 seconds') from None
    receipt = work / 'primary' / 'lifecycle-result.json'
    if not receipt.is_file():
        message = output.decode('utf-8', errors='replace')[-2000:]
        raise RuntimeError(f'VS Code lifecycle host produced no receipt (exit {process.returncode})\n{message}')
    report = json.loads(receipt.read_text(encoding='utf-8'))
    report['extensionSha256'] = hashlib.sha256((extension / 'dist' / 'extension.cjs').read_bytes()).hexdigest()
    report['fixtureServerSha256'] = hashlib.sha256((extension / 'dist' / 'server.cjs').read_bytes()).hexdigest()
    report['sdkSha256'] = json.loads((args.dist / 'build.json').read_text(encoding='utf-8'))['sdkSha256']
    report['hostExitCode'] = process.returncode
    if process.returncode != 0:
        report['status'] = 'failed'
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--code', required=True, type=Path)
    parser.add_argument('--dist', default=APP / 'dist', type=Path)
    parser.add_argument('--report', required=True, type=Path)
    args = parser.parse_args()
    if args.report.exists():
        parser.error('select a fresh report filename')
    args.code = args.code.resolve(strict=True)
    args.dist = args.dist.resolve(strict=True)
    with tempfile.TemporaryDirectory(prefix='st-life-', dir='/tmp') as temp:
        report = run_host(args, Path(temp))
    with args.report.open('x', encoding='utf-8') as output:
        json.dump(report, output, indent=2)
        output.write('\n')
    print(json.dumps(report))
    return int(report['status'] != 'passed')


if __name__ == '__main__':
    raise SystemExit(main())
