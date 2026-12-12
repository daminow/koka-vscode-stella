"""Extract the pinned historical Stella server and its license."""
import hashlib
from pathlib import Path
import sys
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[3]
SHA256 = '3b76346759933d0bd43facf18a35c5482b3443856eb8e65795b74f0ad595b4a7'

archive = ROOT / 'inputs/stella-reference-0.1.3.vsix'
if hashlib.sha256(archive.read_bytes()).hexdigest() != SHA256:
    raise ValueError('Unexpected reference Stella VSIX')
output, assets = map(Path, sys.argv[1:])
with ZipFile(archive) as package:
    (output / 'reference-0.1.3.cjs').write_bytes(package.read('extension/out/language/main.cjs'))
    (assets / 'Reference-Stella-LICENSE.txt').write_bytes(package.read('extension/LICENSE.txt'))
