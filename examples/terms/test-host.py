"""Install the Terms VSIX into a clean macOS profile and test its three providers."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile

HERE = Path(__file__).resolve().parent
PROJECT = HERE.parents[1]
sys.path.insert(0, str(PROJECT/'apps/stella/scripts'))
from host_test import invoke

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--app', type=Path, required=True)
parser.add_argument('--vsix', type=Path, required=True)
parser.add_argument('--report', type=Path, required=True)
args = parser.parse_args()
vsix = args.vsix.resolve(strict=True)
app = args.app.resolve(strict=True)/'Contents'
binary = app/'MacOS/Code'
cli = app/'Resources/app/out/cli.js'
env = {key:value for key, value in os.environ.items()
       if key in {'HOME', 'USER', 'PATH', 'TMPDIR', 'LANG', 'SHELL', 'LOGNAME', 'LC_ALL'}}
with tempfile.TemporaryDirectory(prefix='terms-', dir='/tmp') as tmp:
    temp = Path(tmp)
    workspace = temp/'w'
    workspace.mkdir()
    shutil.copyfile(HERE/'sample.terms', workspace/'sample.terms')
    driver = temp/'d'
    driver.mkdir()
    shutil.copyfile(HERE/'host.cjs', driver/'test.cjs')
    (driver/'package.json').write_text(json.dumps({'name': 'terms-host-check', 'publisher': 'local',
        'version': '0.0.1', 'engines': {'vscode': '^1.110.1'}}))
    profile = temp/'p'/'User'
    profile.mkdir(parents=True)
    (profile/'settings.json').write_text(json.dumps({'telemetry.telemetryLevel':'off',
        'extensions.autoUpdate':False,'extensions.autoCheckUpdates':False,'update.mode':'none'}))
    base = [f'--user-data-dir={profile.parent}', f'--extensions-dir={temp / "ext"}']
    log = temp/'editor.log'
    try:
        invoke([binary, cli, *base, '--install-extension', vsix, '--force'], {**env, 'ELECTRON_RUN_AS_NODE':'1'}, 55, log)
        invoke([binary, *base, '--disable-workspace-trust', '--skip-welcome', '--skip-release-notes',
                '--disable-telemetry', f'--extensionDevelopmentPath={driver}',
                f'--extensionTestsPath={driver / "test.cjs"}', workspace], env, 110, log)
        result = json.loads((workspace/'terms-result.json').read_text())
        if set(result['checks']) != {'hover', 'definition', 'diagnostics', 'unsaved-edit'}:
            raise ValueError(result)
    except Exception:
        if log.exists():
            print(log.read_text(errors='replace')[-4500:], file=sys.stderr)
        raise
    result['vsixSha256'] = hashlib.sha256(vsix.read_bytes()).hexdigest()
    args.report.write_text(json.dumps(result, indent=2) + '\n')
    print(json.dumps(result))
