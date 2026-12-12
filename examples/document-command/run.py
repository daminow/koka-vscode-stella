#!/usr/bin/env python3
"""Build the E2 pilot from Koka and exercise a real VS Code command."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import tarfile
import tempfile
from xml.etree import ElementTree as ET
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED


SOURCE = Path(__file__).resolve().parent
SDK = SOURCE.parents[1] / 'packages' / 'vscode-sdk'
FIXTURE = 'fn main(n: Nat) -> Nat { return n }'
ORIGINAL = 'Koka document '
REVISED = 'Koka revised document '
VARIANTS = [('debug', '0', ORIGINAL), ('release', '2', ORIGINAL), ('revised', '2', REVISED)]


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def launch(args, *, cwd, env, timeout):
    with subprocess.Popen(
        args, cwd=cwd, env=env, text=True, stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT, start_new_session=True,
    ) as process:
        try:
            output, _ = process.communicate(timeout=timeout)
        except subprocess.TimeoutExpired:
            os.killpg(process.pid, signal.SIGKILL)
            output, _ = process.communicate()
            raise RuntimeError(f'{Path(args[0]).name} timed out after {timeout}s\n{output[-1600:]}')
        if process.returncode:
            raise RuntimeError(f'{Path(args[0]).name} exited {process.returncode}\n{output[-1600:]}')
        return output


def prepare_sdk(args, root, env, report):
    archive = args.sdk_archive
    if archive is None:
        npm_env = dict(env, npm_config_cache=str(root / 'npm-cache'))
        output = launch(['npm', 'pack', '--ignore-scripts', '--json', '--pack-destination', str(root)],
                        cwd=SDK, env=npm_env, timeout=30)
        archive = root / json.loads(output)[0]['filename']
    report['sdk_archive_sha256'] = digest(archive)
    with tarfile.open(archive, 'r:gz') as sdk_archive:
        sdk_archive.extractall(root / 'sdk', filter='data')
    return root / 'sdk' / 'package'


def build_variant(args, root, sdk, env, version, record):
    name, optimization, prefix = version
    extension = root / name
    extension.mkdir()
    for file in ('package.json', 'extension.cjs', 'host-test.cjs'):
        shutil.copyfile(SOURCE / file, extension / file)
    (extension / 'sdk').mkdir()
    for module in ('host.cjs', 'language-session.cjs'):
        shutil.copyfile(sdk / module, extension / 'sdk' / module)
    source = extension / 'document-report.kk'
    original = (SOURCE / source.name).read_text(encoding='utf-8')
    if original.count(ORIGINAL) != 1:
        raise ValueError('Expected one Koka result expression to change')
    source.write_text(original.replace(ORIGINAL, prefix), encoding='utf-8')
    (extension / 'sample.stella').write_text(FIXTURE + '\n', encoding='utf-8')
    (extension / 'other.stella').write_text(FIXTURE + '\n', encoding='utf-8')
    generated = extension / 'generated'
    record['stage'] = 'compile'
    launch([str(args.compiler), '--target=jsnode', '-j1', '-v0', '--console=raw',
            f'-O{optimization}', f'--include={extension}', f'--include={sdk}', f'--outputdir={generated}',
            '--library', str(source)], cwd=extension, env=env, timeout=30)
    module = generated / 'document_dash_report.mjs'
    record['source_sha256'] = digest(source)
    record['generated_module_sha256'] = digest(module)
    record['stage'] = 'node'
    expected = prefix + 'sample.stella: ' + FIXTURE
    node_probe = (
        'import assert from "node:assert/strict"; '
        'import sdk from "./sdk/host.cjs"; '
        'const { describe, describe_active } = await import(process.argv[1]); '
        'assert.equal(typeof describe_active, "function"); '
        f'const snapshot = {{name: "sample.stella", firstLine: {json.dumps(FIXTURE)}}}; '
        f'assert.equal(describe(snapshot.name, snapshot.firstLine), {json.dumps(expected)}); '
        'const run = (start) => sdk.runKoka((signal, resolve, reject) => { '
        'describe_active(snapshot, signal, sdk.promiseOperation(start, () => undefined), resolve, reject); }); '
        f'assert.equal(await run(() => Promise.resolve()), {json.dumps(expected)}); '
        'const rejection = new Error("test rejection"); '
        'await assert.rejects(run(() => Promise.reject(rejection)), (error) => error === rejection);'
    )
    launch(['node', '--input-type=module', '--eval', node_probe, module.as_uri()],
           cwd=extension, env=env, timeout=10)
    record['node'] = 'passed'
    return extension, expected


def editor_profile():
    # VS Code creates Unix sockets inside the profile on macOS.
    return tempfile.TemporaryDirectory(prefix='kd-host-', dir='/tmp')


def verify_host(args, extension, expected, env, record):
    record['stage'] = 'host'
    receipt = extension / 'host-result.json'
    try:
        with editor_profile() as profile:
            args_list = [str(args.code), f'--user-data-dir={Path(profile) / "p"}',
                         f'--extensions-dir={Path(profile) / "ext"}',
                         '--disable-extensions', '--disable-telemetry', '--disable-updates',
                         '--skip-welcome', '--skip-release-notes',
                         f'--extensionDevelopmentPath={extension}',
                         f'--extensionTestsPath={extension / "host-test.cjs"}']
            launch(args_list, cwd=extension, env=env, timeout=40)
    finally:
        if receipt.is_file():
            record['host'] = json.loads(receipt.read_text(encoding='utf-8'))
    host = record.get('host', {})
    if (host.get('status') != 'passed' or host.get('positive') != expected
            or not re.search(r'\bNO_ACTIVE_DOCUMENT\b', host.get('negative', ''))):
        raise ValueError('VS Code command positive or negative case did not match')


def package_variant(extension):
    manifest = json.loads((extension / 'package.json').read_text(encoding='utf-8'))
    manifest.pop('private', None)
    vsix = ET.Element('PackageManifest', Version='2.0.0',
                      xmlns='http://schemas.microsoft.com/developer/vsx-schema/2011')
    meta = ET.SubElement(vsix, 'Metadata')
    ET.SubElement(meta, 'Identity', Id=manifest['name'], Version=manifest['version'],
                  Language='en-US', Publisher=manifest['publisher'])
    ET.SubElement(meta, 'DisplayName').text = manifest['displayName']
    props = ET.SubElement(meta, 'Properties')
    ET.SubElement(props, 'Property', Id='Microsoft.VisualStudio.Code.Engine', Value=manifest['engines']['vscode'])
    ET.SubElement(ET.SubElement(vsix, 'Installation'), 'InstallationTarget', Id='Microsoft.VisualStudio.Code')
    ET.SubElement(vsix, 'Dependencies')
    ET.SubElement(ET.SubElement(vsix, 'Assets'), 'Asset', Type='Microsoft.VisualStudio.Code.Manifest',
                  Path='extension/package.json', Addressable='true')
    types = ET.Element('Types', xmlns='http://schemas.openxmlformats.org/package/2006/content-types')
    for suffix, mime in {'vsixmanifest': 'text/xml', 'json': 'application/json',
                         'cjs': 'text/javascript', 'mjs': 'text/javascript'}.items():
        ET.SubElement(types, 'Default', Extension=suffix, ContentType=mime)
    entries = {
        'extension.vsixmanifest': ET.tostring(vsix, encoding='utf-8', xml_declaration=True),
        '[Content_Types].xml': ET.tostring(types, encoding='utf-8', xml_declaration=True),
        'extension/package.json': json.dumps(manifest, indent=2).encode() + b'\n',
    }
    files = [extension / 'extension.cjs', *sorted((extension / 'sdk').glob('*.cjs')),
             *sorted((extension / 'generated').glob('*.mjs'))]
    for file in files:
        entries['extension/' + file.relative_to(extension).as_posix()] = file.read_bytes()
    product = extension.parent / ('document-report-' + extension.name + '.vsix')
    with ZipFile(product, 'x') as archive:
        for name, data in sorted(entries.items()):
            item = ZipInfo(name)
            item.external_attr = 0o100644 << 16
            archive.writestr(item, data, compress_type=ZIP_DEFLATED)
    return product


def verify_installed(args, extension, expected, env, record):
    name = extension.name
    product = package_variant(extension)
    record['vsix_sha256'] = digest(product)
    driver = extension.parent / (name + '-driver')
    driver.mkdir()
    shutil.copyfile(SOURCE / 'installed-test.cjs', driver / 'installed-test.cjs')
    shutil.copyfile(extension / 'sample.stella', driver / 'sample.stella')
    (driver / 'driver.cjs').write_text('exports.activate = () => {};\n', encoding='utf-8')
    (driver / 'package.json').write_text(json.dumps({
        'name': 'document-report-acceptance', 'publisher': 'local-pilot',
        'version': '0.0.1', 'engines': {'vscode': '^1.148.0'}, 'main': './driver.cjs',
    }), encoding='utf-8')
    cli = args.code.parents[1] / 'Resources/app/out/cli.js'
    receipt = driver / 'installed-result.json'
    try:
        with editor_profile() as profile:
            extensions = Path(profile) / 'ext'
            (driver / 'extension-root.txt').write_text(str(extensions), encoding='utf-8')
            base = [str(args.code), f'--user-data-dir={Path(profile) / "p"}',
                    f'--extensions-dir={extensions}']
            launch([str(args.code), str(cli), *base[1:], '--install-extension', str(product), '--force'],
                   cwd=driver, env=dict(env, ELECTRON_RUN_AS_NODE='1'), timeout=45)
            launch([*base, '--disable-workspace-trust', '--disable-telemetry', '--disable-updates',
                    '--skip-welcome', '--skip-release-notes', f'--extensionDevelopmentPath={driver}',
                    f'--extensionTestsPath={driver / "installed-test.cjs"}'],
                   cwd=driver, env=env, timeout=45)
    finally:
        if receipt.is_file():
            record['installed'] = json.loads(receipt.read_text(encoding='utf-8'))
    result = record.get('installed', {})
    if result.get('status') != 'passed' or result.get('value') != expected:
        raise ValueError('Installed document report output did not match')
    if args.artifact_dir:
        destination = args.artifact_dir / product.name
        with destination.open('xb') as stream:
            stream.write(product.read_bytes())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--compiler', required=True, type=Path)
    parser.add_argument('--expected-version', default='3.2.9')
    parser.add_argument('--code', type=Path, help='native VS Code app executable')
    parser.add_argument('--installed', action='store_true', help='also install the original and revised release VSIX')
    parser.add_argument('--artifact-dir', type=Path, help='retain the installed VSIX files in this directory')
    parser.add_argument('--checkout', type=Path, default=SOURCE.parents[1])
    parser.add_argument('--sdk-archive', type=Path, help='consume this SDK archive instead of packing the checkout')
    parser.add_argument('--work-dir', required=True, type=Path)
    parser.add_argument('--evidence', required=True, type=Path)
    args = parser.parse_args()
    if args.evidence.exists():
        parser.error('select a fresh evidence filename')
    if args.installed and not args.code:
        parser.error('--installed requires --code')
    if args.artifact_dir and not args.installed:
        parser.error('--artifact-dir requires --installed')
    args.compiler = args.compiler.resolve(strict=True)
    if args.code:
        args.code = args.code.resolve(strict=True)
    if args.sdk_archive:
        args.sdk_archive = args.sdk_archive.resolve(strict=True)
    clean_env = {
        key: value for key, value in os.environ.items()
        if not key.startswith(('KOKA', 'VSCODE_', 'ELECTRON_')) and key != 'NODE_OPTIONS'
    }
    report = {'scope': 'E2 async document command and E4 host lifecycle', 'backend': 'jsnode', 'variants': []}
    try:
        if (args.checkout / '.git').exists():
            report['checkout_head'] = launch(['git', 'rev-parse', 'HEAD'], cwd=args.checkout,
                                             env=clean_env, timeout=5).strip()
            report['checkout_status'] = launch(['git', 'status', '--porcelain', '--untracked-files=all'],
                                               cwd=args.checkout, env=clean_env, timeout=8).strip() or 'clean'
        else:
            report['checkout_head'] = 'source-snapshot-no-git'
            report['checkout_status'] = 'unavailable'
        version = launch([str(args.compiler), '--version'], cwd=SOURCE, env=clean_env, timeout=10)
        match = re.search(r'(?im)^\s*koka(?: version)?\s+v?(\d+\.\d+\.\d+)\b', version)
        if match is None or match.group(1) != args.expected_version:
            raise ValueError('Compiler output did not match the expected version')
        report['compiler_version'] = match.group(1)
        report['compiler_sha256'] = digest(args.compiler)
        report['node_version'] = launch(['node', '--version'], cwd=SOURCE, env=clean_env, timeout=5).strip()
        report['source_sha256'] = {name: digest(SOURCE / name) for name in ('document-report.kk', 'package.json',
                                   'extension.cjs', 'host-test.cjs', 'installed-test.cjs', 'run.py')}
        args.work_dir.mkdir(parents=True, exist_ok=True)
        if args.artifact_dir:
            args.artifact_dir.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(prefix='e2-', dir=args.work_dir.resolve()) as work:
            sdk = prepare_sdk(args, Path(work), clean_env, report)
            for variant in VARIANTS:
                result = {'name': variant[0], 'optimization': int(variant[1])}
                report['variants'].append(result)
                extension, expected = build_variant(args, Path(work), sdk, clean_env, variant, result)
                if args.code:
                    verify_host(args, extension, expected, clean_env, result)
                if args.installed and variant[0] != 'debug':
                    result['stage'] = 'installed'
                    verify_installed(args, extension, expected, clean_env, result)
                result['stage'] = 'complete'
        report['status'] = 'passed' if args.code else 'node-passed-host-unchecked'
    except (OSError, RuntimeError, ValueError) as error:
        report['status'] = 'failed'
        report['error'] = str(error)
    with args.evidence.open('x', encoding='utf-8') as output:
        json.dump(report, output, indent=2, ensure_ascii=False)
        output.write('\n')
    print(report['status'])
    return int(report['status'] == 'failed')


if __name__ == '__main__':
    raise SystemExit(main())
