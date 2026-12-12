"""Package Koka Learning with the distributed Koka VS Code SDK."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tarfile

HERE = Path(__file__).resolve().parent
PROJECT = HERE.parents[1]
sys.path.insert(0, str(PROJECT/'apps/stella/scripts'))
from package_vsix import manifests, write_vsix

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--compiler', default='koka')
parser.add_argument('--sdk', type=Path, required=True)
parser.add_argument('--out', type=Path, required=True)
args = parser.parse_args()
out = args.out.resolve()
out.mkdir(parents=True, exist_ok=True)
if 'version: 3.2.9' not in subprocess.check_output([args.compiler, '--version'], text=True):
    raise SystemExit('Expected Koka 3.2.9')
runtime = out/'generated'
subprocess.run([args.compiler, '--target=jsnode', '-j1', '-O2', '-v0', '--library',
                f'--include={HERE}', f'--outputdir={runtime}', str(HERE/'notes.kk')], check=True)
manifest = json.loads((HERE/'package.json').read_text())
entries = manifests(manifest, extra_types={'kk':'text/plain'})
for name in ('package.json', 'README.md', 'extension.cjs', 'signature.cjs', 'effects.kk'):
    entries['extension/'+name] = (HERE/name).read_bytes()
for example in sorted((HERE/'practice').rglob('*.kk')):
    entries['extension/'+example.relative_to(HERE).as_posix()] = example.read_bytes()
for module in runtime.glob('*.mjs'):
    entries['extension/koka/'+module.name] = module.read_bytes()
with tarfile.open(args.sdk, 'r:gz') as archive:
    for name in ('host.cjs','language-session.cjs'):
        item = archive.getmember('package/'+name)
        if not item.isfile() or item.size > 256_000:
            raise ValueError('Unexpected SDK member ' + name)
        entries['extension/sdk/'+name] = archive.extractfile(item).read()
entries['extension/ThirdPartyNotices.txt'] = (PROJECT/'apps/stella/licenses/Koka.txt').read_bytes()
target = out/f"koka-learning-{manifest['version']}.vsix"
write_vsix(target, entries)
print(json.dumps({'vsixSha256':hashlib.sha256(target.read_bytes()).hexdigest(),
                  'sdkSha256':hashlib.sha256(args.sdk.read_bytes()).hexdigest()}))
