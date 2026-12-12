"""Install the official Koka VSIX and the learning companion in a clean macOS profile."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
from time import monotonic, sleep
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT.parent/'stella/scripts'))
from host_test import invoke

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--app', type=Path, required=True)
parser.add_argument('--vsix', type=Path, required=True)
parser.add_argument('--official', type=Path, required=True)
parser.add_argument('--compiler', type=Path, required=True)
parser.add_argument('--report', type=Path, required=True)
args = parser.parse_args()
app = args.app.resolve(strict=True)/'Contents'
binary = app/'MacOS/Code'
cli = app/'Resources/app/out/cli.js'
official = args.official.resolve(strict=True)
companion = args.vsix.resolve(strict=True)
compiler = args.compiler.resolve(strict=True)
digest = lambda file: hashlib.sha256(file.read_bytes()).hexdigest()
expected = '720527dc355a50c916faf9d4d78484b8df3134da86c77a3134a13ecec716ffdc'
if digest(official) != expected:
    raise SystemExit('Unexpected official Koka VSIX')
env = {key:value for key, value in os.environ.items()
       if key in {'HOME', 'USER', 'PATH', 'TMPDIR', 'LANG', 'SHELL', 'LOGNAME', 'LC_ALL'}}
with tempfile.TemporaryDirectory(prefix='koka-teach-', dir='/tmp') as tmp:
    temp = Path(tmp)
    profile = temp/'p'/'User'
    profile.mkdir(parents=True)
    workspace = temp/'w'
    samples = profile/'globalStorage'/'koka.language-koka'/'v3.2.9'/'samples'
    for folder in (workspace, samples):
        folder.mkdir(parents=True)
        shutil.copyfile(ROOT/'effects.kk', folder/'effects.kk')
    driver = temp/'d'
    driver.mkdir()
    shutil.copyfile(ROOT/'test/host.cjs', driver/'test.cjs')
    (driver/'package.json').write_text(json.dumps({'name':'koka-learning-check', 'publisher':'local',
        'version':'0.0.1','main':'./runner.cjs','activationEvents':['onStartupFinished'],
        'engines':{'vscode':'^1.110.1'}}))
    (driver/'runner.cjs').write_text("exports.activate = () => { require('./test.cjs').run().catch(error => console.error(error)); };")
    (profile/'settings.json').write_text(json.dumps({'telemetry.telemetryLevel':'off',
        'extensions.autoUpdate':False,'extensions.autoCheckUpdates':False,'update.mode':'none',
        'koka.languageServer.compiler':str(compiler),
        'koka.languageServer.compilerArguments':['--target=jsnode','-j1']}))
    base = [f'--user-data-dir={profile.parent}', f'--extensions-dir={temp / "ext"}']
    log = temp/'editor.log'
    try:
        for vsix in (official, companion):
            invoke([binary,cli,*base,'--install-extension',vsix,'--force'],{**env,'ELECTRON_RUN_AS_NODE':'1'},60,log)
        launch = [binary,*base,'--disable-workspace-trust','--disable-updates','--skip-welcome',
                  '--skip-release-notes','--disable-telemetry', f'--extensionDevelopmentPath={driver}',workspace]
        result = driver/'report.json'
        with log.open('a') as stream:
            editor = subprocess.Popen(list(map(str,launch)),env=env,cwd=temp,
                stdout=stream,stderr=subprocess.STDOUT,start_new_session=True)
            try:
                until = monotonic() + 70
                while not result.exists() and editor.poll() is None and monotonic() < until:
                    sleep(.2)
                if not result.exists():
                    errors = [path.read_text() for path in driver.glob('error-*.json')]
                    raise RuntimeError('No Koka learning host report. ' + ' '.join(errors))
                report = json.loads(result.read_text())
            finally:
                if editor.poll() is None:
                    os.killpg(editor.pid,signal.SIGTERM)
                    try:
                        editor.wait(timeout=8)
                    except subprocess.TimeoutExpired:
                        os.killpg(editor.pid,signal.SIGKILL)
                        editor.wait(timeout=5)
        if set(report['checks']) != {'official-pure-signature','compiler-console-effect','user-defined-effect','offline-guide'}:
            raise ValueError(report)
    except Exception:
        if log.exists():
            print(log.read_text(errors='replace')[-6000:],file=sys.stderr)
        raise
    report.update(vsixSha256=digest(companion),officialVsixSha256=expected,compilerSha256=digest(compiler))
    args.report.write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps(report))
