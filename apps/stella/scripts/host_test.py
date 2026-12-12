"""Install a released VSIX into an isolated VS Code profile and run its host tests."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]

def invoke(command, env, seconds, log):
    with log.open('a') as stream:
        result = subprocess.run(list(map(str, command)), env=env, cwd=log.parent, stdout=stream,
                                stderr=subprocess.STDOUT, timeout=seconds)
    if result.returncode:
        raise RuntimeError(f'Editor returned {result.returncode}. See {log}')

def editor_entrypoints(editor, windows):
    if not windows:
        return editor/'Contents/MacOS/Code', editor/'Contents/Resources/app/out/cli.js'
    binary = editor/'Code.exe'
    cli = editor/'resources/app/out/cli.js'
    if cli.is_file():
        return binary, cli
    # Current Windows archives place the app resources below a commit directory.
    candidates = [candidate for candidate in editor.glob('*/resources/app/out/cli.js') if candidate.is_file()]
    if len(candidates) == 1:
        return binary, candidates[0]
    return binary, cli


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--app', type=Path, required=True)
    parser.add_argument('--vsix', type=Path, required=True)
    parser.add_argument('--report', type=Path, required=True)
    parser.add_argument('--restricted', action='store_true')
    engine = parser.add_mutually_exclusive_group()
    engine.add_argument('--reference-vsix', type=Path, help='Run the control with the original server alone')
    engine.add_argument('--reference-definitions', action='store_true', help='Use the installed reference definition engine')
    args = parser.parse_args()
    vsix = args.vsix.resolve(strict=True)
    editor = args.app.resolve(strict=True)
    windows = os.name == 'nt'
    binary, cli = editor_entrypoints(editor, windows)
    if not binary.is_file() or not cli.is_file():
        parser.error('Pass the extracted VS Code folder on Windows or the .app on macOS')
    # Keep paths below Darwin's Unix-domain socket length limit.
    work = Path(tempfile.mkdtemp(prefix='st-host-', dir=None if windows else '/tmp'))
    profile = work / 'p'
    workspace = work / 'w'
    workspace.mkdir()
    for fixture in ('identity.stella', 'references.stella'):
        source = (ROOT / 'test/fixtures' / fixture).read_bytes()
        (workspace / fixture).write_bytes(source.replace(b'\r\n', b'\n'))
    lesson = ROOT.parents[1] / 'docs/ru/stella/lessons/01-first.stella'
    (workspace / '01-first.stella').write_bytes(lesson.read_bytes())
    if args.restricted:
        (workspace / 'restricted').touch()
    if args.reference_definitions:
        (workspace / 'reference-definitions').touch()
    settings = profile / 'User/settings.json'
    settings.parent.mkdir(parents=True)
    settings.write_text(json.dumps({'security.workspace.trust.startupPrompt':'never', 'extensions.autoUpdate':False,
                                   'extensions.autoCheckUpdates':False, 'update.mode':'none', 'telemetry.telemetryLevel':'off',
                                   'editor.inlineSuggest.enabled':False, 'workbench.startupEditor':'none',
                                   'stellaKoka.definitionEngine': 'reference-0.1.3' if args.reference_definitions else 'bundled'}))
    base = [f'--user-data-dir={profile}', f'--extensions-dir={work / "ext"}']
    allowed = {'HOME', 'USER', 'PATH', 'TMPDIR', 'LANG', 'SHELL', 'LOGNAME', 'LC_ALL'}
    if windows:
        allowed.update({'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'TEMP', 'TMP'})
    env = {key: value for key, value in os.environ.items() if key.upper() in allowed}
    log = work / 'editor.log'
    try:
        invoke([binary, cli, *base, '--install-extension', vsix, '--force'], {**env,'ELECTRON_RUN_AS_NODE':'1'}, 110 if windows else 55, log)
        if args.reference_vsix:
            expected = '3b76346759933d0bd43facf18a35c5482b3443856eb8e65795b74f0ad595b4a7'
            if hashlib.sha256(args.reference_vsix.read_bytes()).hexdigest() != expected:
                raise ValueError('Unexpected reference VSIX')
            with zipfile.ZipFile(args.reference_vsix) as reference:
                server_bytes = reference.read('extension/out/language/main.cjs')
            [destination] = list((work/'ext').glob('stella-koka.stella-koka-*/dist/server.cjs'))
            destination.write_bytes(server_bytes)
            (workspace/'reference').touch()
        invoke([binary, *base, '--disable-telemetry','--disable-updates','--skip-welcome','--skip-release-notes',
                *(['--disable-gpu'] if windows else []),
                *([] if args.restricted else ['--disable-workspace-trust']),
                f'--extensionDevelopmentPath={ROOT / "test/driver"}',
                f'--extensionTestsPath={ROOT / "test/driver/host.cjs"}', workspace], env, 300 if windows else 110, log)
        result = json.loads((workspace/'result.json').read_text(encoding='utf-8'))
        if result.get('error') or not result.get('checks'):
            raise ValueError(result)
        result['vsixSha256'] = hashlib.sha256(vsix.read_bytes()).hexdigest()
        if args.reference_vsix:
            result['referenceVsixSha256'] = expected
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(json.dumps(result, indent=2) + '\n')
        print(json.dumps(result))
    except Exception:
        if (workspace/'result.json').exists():
            print((workspace/'result.json').read_text(encoding='utf-8'))
        if log.exists():
            print(log.read_text(encoding='utf-8', errors='replace')[-6000:])
        print('Diagnostic directory:', work)
        raise
    else:
        shutil.rmtree(work)
