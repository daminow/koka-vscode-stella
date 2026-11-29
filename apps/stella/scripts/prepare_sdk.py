"""Extract only the source and host components from the supplied SDK archive."""
import json
import sys
import tarfile
from pathlib import Path, PurePosixPath

archive, destination = map(Path, sys.argv[1:])
if archive.stat().st_size > 4_000_000:
    raise ValueError("Unexpected SDK archive size")
files = {}
with tarfile.open(archive, 'r:gz') as source:
    for item in source:
        path = PurePosixPath(item.name)
        if path.is_absolute() or '..' in path.parts or path.parts[:1] != ('package',):
            raise ValueError("Invalid SDK path")
        if not item.isfile():
            continue
        if path.name in ('package.json', 'host.cjs', 'language-session.cjs') and len(path.parts) == 2 or path.parts[:2] == ('package', 'vscode') and path.suffix == '.kk':
            if item.size > 1_000_000 or path in files:
                raise ValueError("Invalid SDK entry")
            files[path] = source.extractfile(item).read()
manifest = json.loads(files[PurePosixPath('package/package.json')])
if manifest['name'] != '@koka-vscode/sdk' or manifest['version'] != '0.1.0':
    raise ValueError("Unsupported SDK")
for required in ('host.cjs', 'language-session.cjs', 'vscode/bridge.kk', 'vscode/document.kk', 'vscode/session.kk'):
    if PurePosixPath('package', required) not in files:
        raise ValueError("Missing SDK component")
for path, content in files.items():
    output = destination.joinpath(*path.parts)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_bytes(content)
