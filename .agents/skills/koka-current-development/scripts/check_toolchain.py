#!/usr/bin/env python3
"""Read-only comparison of an installed Koka, a project pin and stable release."""
import argparse
import json
import re
import shutil
import subprocess
import urllib.request

API = 'https://api.github.com/repos/koka-lang/koka/releases/latest'
VERSION = re.compile(r'\d+\.\d+\.\d+')


def compiler_version(executable):
    resolved = shutil.which(executable)
    if not resolved:
        raise ValueError('Koka executable not found')
    run = subprocess.run([resolved, '--version'], capture_output=True, text=True,
                         timeout=15, check=False)
    match = re.search(r'^version:\s*(\d+\.\d+\.\d+)\s*$', run.stdout, re.M)
    if run.returncode or not match:
        raise ValueError('Compiler did not report a supported version format')
    return resolved, match.group(1)


def release_version(data):
    if not isinstance(data, dict) or data.get('draft') is not False or data.get('prerelease') is not False:
        raise ValueError('Release is not explicitly stable and published')
    tag = data.get('tag_name')
    if not isinstance(tag, str) or not re.fullmatch(r'v\d+\.\d+\.\d+', tag):
        raise ValueError('Unsupported release tag')
    if data.get('html_url') != 'https://github.com/koka-lang/koka/releases/tag/' + tag:
        raise ValueError('Unexpected release origin')
    return tag[1:]


def latest_version():
    req = urllib.request.Request(API, headers={'User-Agent': 'koka-toolchain-check',
                                               'Accept': 'application/vnd.github+json'})
    with urllib.request.urlopen(req, timeout=15) as response:
        raw = response.read(524289)
    if len(raw) > 524288:
        raise ValueError('Release response exceeds size limit')
    return release_version(json.loads(raw))


def assess(installed, expected, latest=None):
    if not VERSION.fullmatch(expected):
        raise ValueError('Expected version must be an exact stable version')
    return {'installed': installed, 'expected': expected, 'latest': latest,
            'latest_verified': latest is not None,
            'pin_matches': installed == expected,
            'stable_matches': None if latest is None else installed == latest}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--compiler', default='koka')
    parser.add_argument('--expected', required=True)
    parser.add_argument('--offline', action='store_true')
    args = parser.parse_args()
    try:
        _, installed = compiler_version(args.compiler)
        latest = None if args.offline else latest_version()
        result = assess(installed, args.expected, latest)
        print(json.dumps(result))
        return 0 if result['pin_matches'] and result['stable_matches'] is not False else 1
    except (ValueError, OSError, subprocess.SubprocessError) as error:
        print(json.dumps({'status': 'unavailable', 'latest_verified': False,
                          'error': type(error).__name__, 'message': str(error)[:240]}))
        return 2


if __name__ == '__main__':
    raise SystemExit(main())
