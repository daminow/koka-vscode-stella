#!/usr/bin/env python3
"""Build and smoke-test the separate server example from an SDK archive."""
import argparse
import gzip
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tarfile


HERE = Path(__file__).resolve().parent
SDK = HERE.parents[1] / 'packages/stella-server-sdk'
SDK_FILES = ('package.json', 'README.md', 'server.cjs', 'stella/server/hover.kk')
VERSION = '3.2.9'


def digest(path):
    with path.open('rb') as file:
        return hashlib.file_digest(file, 'sha256').hexdigest()


def pack(path):
    with path.open('wb') as destination, gzip.GzipFile(filename='', mode='wb', fileobj=destination, mtime=0) as compressed:
        with tarfile.open(fileobj=compressed, mode='w', format=tarfile.USTAR_FORMAT) as archive:
            for name in SDK_FILES:
                source = SDK / name
                member = tarfile.TarInfo(name)
                member.size = source.stat().st_size
                member.mode = 0o644
                with source.open('rb') as content:
                    archive.addfile(member, content)


def build_and_check(args, folder, archive, prefix):
    sdk = folder / 'sdk'
    sdk.mkdir(parents=True)
    with tarfile.open(archive, 'r:gz') as bundle:
        members = bundle.getmembers()
        if sorted(member.name for member in members) != sorted(SDK_FILES):
            raise ValueError('Unexpected SDK archive inventory')
        if any(not member.isfile() or member.size > 1_048_576 for member in members):
            raise ValueError('Unexpected SDK archive member')
        bundle.extractall(sdk, filter='data')
    source = (HERE / 'server-consumer.kk').read_text(encoding='utf-8')
    if source.count('Word: ') != 1:
        raise ValueError('Expected a single editable hover prefix')
    (folder / 'server-consumer.kk').write_text(source.replace('Word: ', prefix), encoding='utf-8')
    shutil.copyfile(HERE / 'main.cjs', folder / 'main.cjs')
    subprocess.run([args.compiler, '--target=jsnode', '-j1', '-v0', '--console=raw', '-O2',
                    f'--include={folder}', f'--include={sdk}', f'--outputdir={folder / "generated"}',
                    '--library', 'server-consumer.kk'], cwd=folder, check=True, timeout=90)
    raw = subprocess.check_output([args.node, HERE / 'smoke.cjs', folder / 'main.cjs', prefix],
                                  cwd=folder, timeout=30, text=True)
    return json.loads(raw)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--compiler', default='koka')
    parser.add_argument('--node', default='node')
    parser.add_argument('--work-dir', required=True, type=Path)
    parser.add_argument('--archive', type=Path)
    args = parser.parse_args()
    version = subprocess.check_output([args.compiler, '--version'], text=True)
    if f'version: {VERSION}' not in version:
        raise ValueError(f'Expected Koka {VERSION}')
    folder = args.work_dir.resolve()
    folder.mkdir(parents=True, exist_ok=False)
    archive = args.archive.resolve() if args.archive else folder / ('stella-server-sdk-' + json.loads((SDK/'package.json').read_text())['version'] + '.tar.gz')
    if not args.archive:
        pack(archive)
    archive_hash = digest(archive)
    evidence = {'compiler': VERSION, 'archiveSHA256': archive_hash}
    evidence['original'] = build_and_check(args, folder / 'original', archive, 'Word: ')
    evidence['modifiedKokaHandler'] = build_and_check(args, folder / 'modified', archive, 'Token: ')
    if archive_hash != digest(archive):
        raise ValueError('SDK archive changed between builds')
    (folder / 'evidence.json').write_text(json.dumps(evidence, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(evidence))


if __name__ == '__main__':
    main()
