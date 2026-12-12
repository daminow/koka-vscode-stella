"""Verify one VSIX on the lower/target macOS hosts, plus reference compatibility."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path
import subprocess
import sys

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--target', type=Path, required=True)
parser.add_argument('--lower', type=Path, required=True)
parser.add_argument('--vsix', type=Path, required=True)
parser.add_argument('--reference-vsix', type=Path, required=True)
parser.add_argument('--out', type=Path, required=True)
args = parser.parse_args()
digest = hashlib.sha256(args.vsix.read_bytes()).hexdigest()

def check(case):
    name, app, flags = case
    receipt = args.out / ('host-' + name + '.json')
    command = [sys.executable, Path(__file__).with_name('host_test.py'), '--app', app, '--vsix', args.vsix,
               '--report', receipt, *flags]
    subprocess.run(command, check=True)
    assert json.loads(receipt.read_text())['vsixSha256'] == digest

with ThreadPoolExecutor(max_workers=2) as pool:
    list(pool.map(check, [
        ('target', args.target, []), ('lower', args.lower, []),
        ('restricted', args.target, ['--restricted']), ('lower-restricted', args.lower, ['--restricted']),
        ('reference', args.target, ['--reference-vsix', args.reference_vsix]),
        ('reference-compatible-lower', args.lower, ['--reference-definitions']),
        ('reference-compatible-target', args.target, ['--reference-definitions']),
    ]))
