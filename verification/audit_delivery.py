"""Check portable release hashes, archive text, and local-path/provenance leaks."""

from hashlib import sha256
import json
from pathlib import Path
import re
import tarfile
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
RELEASE = ROOT / 'outputs/release'
ACCEPTED = json.loads((RELEASE / 'acceptance.json').read_text())
VERSION = json.loads((ROOT / 'apps/stella/package.json').read_text())['version']
SERVER_VERSION = json.loads((ROOT / 'packages/stella-server-sdk/package.json').read_text())['version']
PACKAGES = {
    f'stella-koka-{VERSION}.vsix': ACCEPTED['stellaVsix'],
    'koka-vscode-sdk-0.1.0.tgz': ACCEPTED['sdk'],
    f'stella-server-sdk-{SERVER_VERSION}.tar.gz': ACCEPTED['serverSdk'],
    f'stella-check-{VERSION}.cjs': ACCEPTED['checker'],
    'koka-terms-0.1.0.vsix': ACCEPTED['terms'],
    'stella-playground.html': ACCEPTED['playground']['chromium']['htmlSha256'],
    'koka-learning-0.2.0.vsix': json.loads((RELEASE / 'koka-learning-0.2.0-verification.json').read_text())['vsixSha256'],
}
TEXT = {'.md', '.json', '.kk', '.cjs', '.mjs', '.js', '.ts', '.py', '.sh',
        '.txt', '.html', '.css', '.xml', '.vsixmanifest', '.stella', '.terms', '.yaml', '.yml'}
INVISIBLE = set('\u00ad\u034f\u061c\u200b\u200c\u200d\u2060\ufeff\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069')
PROVENANCE = re.compile(
    r'(?i)(?:co-authored-by\s*:.*(?:ai|openai|chatgpt|codex|gpt)|'
    r'(?:generated|written|created|produced|prepared|reviewed)\s+(?:by|with|using)\s+'
    r'(?:an?\s+)?(?:ai|openai|chatgpt|codex|gpt)|'
    r'\b(?:ai|openai|chatgpt|codex|gpt)[ -](?:generated|assisted|written|created)\b|'
    r'\b(?:ai|assistant)\s+transcript\b)')
LOCAL_PATH = re.compile('/' + r'(?:Users/[^/\s]+/|private/tmp/)|file://' + '/' + 'Users/')


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def check_text(label, data):
    text = data.decode('utf-8', errors='strict')
    if any(char in INVISIBLE for char in text):
        raise ValueError(f'Invisible control in {label}')
    if PROVENANCE.search(text):
        raise ValueError(f'Unrequested provenance in {label}')
    if LOCAL_PATH.search(text):
        raise ValueError(f'Operator path in {label}')


def main():
    for name, expected in PACKAGES.items():
        if digest(RELEASE / name) != expected:
            raise ValueError(f'Package checksum mismatch: {name}')
    if digest(ROOT / 'inputs/stella-source-313051f.tar.gz') != '6b8d57d3e3ff187cea0d062e32738bd51a8c64aea03beb6a3341af6a2612681f':
        raise ValueError('Stella source input checksum mismatch')
    if digest(ROOT / 'inputs/stella-reference-0.1.3.vsix') != '3b76346759933d0bd43facf18a35c5482b3443856eb8e65795b74f0ad595b4a7':
        raise ValueError('Reference VSIX checksum mismatch')
    checked = 0
    for path in ROOT.rglob('*'):
        if not path.is_file() or path.name == 'delivery-audit.json':
            continue
        relative = path.relative_to(ROOT)
        check_text('filename', str(relative).encode())
        if path.suffix in TEXT or path.name in {'AGENTS.md', '.gitignore', 'README.md'}:
            check_text(str(relative), path.read_bytes())
            checked += 1
        elif path.suffix == '.vsix':
            with ZipFile(path) as archive:
                names = archive.namelist()
                if len(names) != len(set(names)):
                    raise ValueError(f'Duplicate VSIX entry: {relative}')
                for item in archive.infolist():
                    check_text('VSIX member name', item.filename.encode())
                    if Path(item.filename).suffix in TEXT:
                        check_text(f'{relative}:{item.filename}', archive.read(item))
                        checked += 1
        elif path.name.endswith(('.tgz', '.tar.gz')):
            with tarfile.open(path, 'r:gz') as archive:
                for item in archive:
                    check_text('tar member name', item.name.encode())
                    if item.isfile() and Path(item.name).suffix in TEXT:
                        check_text(f'{relative}:{item.name}', archive.extractfile(item).read())
                        checked += 1
    result = {'status': 'passed', 'checkedTextItems': checked, 'packageSha256': PACKAGES,
              'absoluteOperatorPaths': 0, 'invisibleControls': 0, 'unrequestedProvenance': 0}
    (ROOT / 'verification/delivery-audit.json').write_text(json.dumps(result, indent=2) + '\n')
    print(json.dumps(result))


if __name__ == '__main__':
    main()
