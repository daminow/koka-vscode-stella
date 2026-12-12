"""Compile the Terms example from the distributed client and server SDKs."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile

HERE = Path(__file__).resolve().parent
PROJECT = HERE.parents[1]
sys.path.insert(0, str(PROJECT / 'apps/stella/scripts'))
from package_vsix import manifests, write_vsix


def unpack(archive, destination):
    destination.mkdir()
    with tarfile.open(archive, 'r:gz') as package:
        package.extractall(destination, filter='data')
    child = destination / 'package'
    return child if child.is_dir() else destination


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--compiler', default='koka')
parser.add_argument('--client-sdk', type=Path, required=True)
parser.add_argument('--server-sdk', type=Path, required=True)
parser.add_argument('--out', type=Path, required=True)
args = parser.parse_args()
out = args.out.resolve()
out.mkdir(parents=True, exist_ok=True)
client_sdk = unpack(args.client_sdk, out/'client-sdk')
server_sdk = unpack(args.server_sdk, out/'server-sdk')
dist = out/'dist'
runtime = dist/'koka'
runtime.mkdir(parents=True)
compiler = subprocess.check_output([args.compiler, '--version'], text=True)
if 'version: 3.2.9' not in compiler:
    raise SystemExit('Expected Koka 3.2.9')
subprocess.run([args.compiler, '--target=jsnode', '-j1', '-O2', '-v0', '--library',
                f'--include={server_sdk}', f'--include={HERE}', f'--outputdir={runtime}', str(HERE/'model.kk')], check=True)

# Use the same VS Code client and esbuild as the installed Stella extension.
subprocess.run(['node', '-e', r'''
const [entry, output, sdk, deps] = process.argv.slice(1);
const fs = require('node:fs');
const path = require('node:path');
const stableSdkPaths = {
  name: 'koka-sdk',
  setup(build) {
    build.onResolve({filter: /^@koka-vscode\/sdk$/}, () => ({path:'host.cjs', namespace:'koka-sdk'}));
    build.onResolve({filter: /^\.\/language-session\.cjs$/, namespace:'koka-sdk'},
      () => ({path:'language-session.cjs', namespace:'koka-sdk'}));
    build.onResolve({filter: /^node:/, namespace:'koka-sdk'}, args => ({path:args.path, external:true}));
    build.onLoad({filter: /\.cjs$/, namespace:'koka-sdk'}, args =>
      ({contents:fs.readFileSync(path.join(sdk, args.path), 'utf8'), loader:'js'}));
  }
};
require('esbuild').build({entryPoints:[entry], outfile:output, bundle:true, platform:'node',
  target:'node20', nodePaths:[deps], legalComments:'eof', external:['vscode'], plugins:[stableSdkPaths]})
  .catch(error => { console.error(error.message); process.exitCode = 1; });
''', str(HERE/'extension.cjs'), str(dist/'extension.cjs'), str(client_sdk),
                str(PROJECT/'apps/stella/node_modules')], cwd=PROJECT/'apps/stella', check=True)
shutil.copyfile(HERE/'main.cjs', dist/'main.cjs')
shutil.copyfile(server_sdk/'server.cjs', dist/'server-sdk.cjs')
manifest = json.loads((HERE/'package.json').read_text())
entries = manifests(manifest)
entries['extension/package.json'] = (HERE/'package.json').read_bytes()
entries['extension/README.md'] = (HERE/'README.md').read_bytes()
entries['extension/ThirdPartyNotices.txt'] = (PROJECT/'apps/stella/assets/ThirdPartyNotices.txt').read_bytes()
for file in sorted(dist.rglob('*')):
    if file.is_file() and file.suffix in {'.cjs', '.mjs'}:
        entries['extension/' + file.relative_to(out).as_posix()] = file.read_bytes()
output = out/'koka-terms-0.1.0.vsix'
write_vsix(output, entries)
print(json.dumps({'vsixSha256': hashlib.sha256(output.read_bytes()).hexdigest(),
                  'clientSdkSha256': hashlib.sha256(args.client_sdk.read_bytes()).hexdigest(),
                  'serverSdkSha256': hashlib.sha256(args.server_sdk.read_bytes()).hexdigest()}))
