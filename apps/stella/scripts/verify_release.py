"""Cross-check the delivered archives against host receipts; run the packaged LSP."""
from pathlib import Path
import argparse
import hashlib
import json
import re
import subprocess
import tempfile
import zipfile

root = Path(__file__).resolve().parents[3]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--release', type=Path, default=root / 'outputs/release')
parser.add_argument('--macos-only', action='store_true',
                    help='Verify the macOS matrix for a candidate without Windows host receipts')
args = parser.parse_args()
release = args.release.resolve(strict=True)

def sha(data):
    return hashlib.sha256(data).hexdigest()

def read_json(path):
    return json.loads(path.read_bytes())

def require(value, reason):
    if not value:
        raise ValueError(reason)

manifest = read_json(root/'apps/stella/package.json')
vsix = release / f"stella-koka-{manifest['version']}.vsix"
sdk = release/'koka-vscode-sdk-0.1.0.tgz'
server_version = read_json(root/'packages/stella-server-sdk/package.json')['version']
server_sdk = release/f'stella-server-sdk-{server_version}.tar.gz'
checker = release/f"stella-check-{manifest['version']}.cjs"
terms = release/'koka-terms-0.1.0.vsix'
sdk_hash = sha(sdk.read_bytes())
vsix_hash = sha(vsix.read_bytes())
s1_hash = sha(server_sdk.read_bytes())
with zipfile.ZipFile(vsix) as z:
    require(len(z.namelist()) == len(set(z.namelist())), 'Duplicate VSIX member')
    server = z.read('extension/dist/server.cjs')
    packed_reference = z.read('extension/dist/reference-0.1.3.cjs')
    require(z.read('extension/assets/Reference-Stella-LICENSE.txt'), 'Missing reference server license')
    client = z.read('extension/dist/extension.cjs')
    build = json.loads(z.read('extension/dist/build.json'))
    require(build['sdkSha256'] == sdk_hash, 'Incorrect SDK in VSIX')
    for name in build['modules']:
        require('extension/dist/koka/' + name in z.namelist(), 'Missing Koka runtime module')
    guide_root = root/'docs/ru/stella'
    for name in ('README.md', '01-first.md', '02-return-type.md', '03-names.md', 'errors.md',
                 'lessons/01-first.stella', 'lessons/02-return-type.stella', 'lessons/03-names.stella'):
        require(z.read('extension/assets/learn/'+name) == (guide_root/name).read_bytes(),
                'The bundled lesson differs from the student guide: ' + name)
    for name in z.namelist():
        require(not re.search(r'(^|/)(node_modules|\.git|\.env)(/|$)|\.kki$|\.map$', name), 'Development file in VSIX')

editor_checks = {'installed-extension', 'stella-snippet', 'textmate-keyword'}
language_checks = {'one-server-process', 'definition', 'type-error-range', 'hover-Nat-Bool',
                   'stale-selection-refused', 'unsaved-restart', 'utf16-tree-selection'}
checks = {}
for name, expected in [('target','1.150.0'), ('lower','1.110.1'), ('restricted','1.150.0'),
                       ('lower-restricted','1.110.1'), ('reference','1.150.0'),
                       ('reference-compatible-target','1.150.0'), ('reference-compatible-lower','1.110.1')]:
    data = read_json(release / ('host-' + name + '.json'))
    require(data['vsixSha256'] == vsix_hash and data['sdkSha256'] == sdk_hash and data['version'] == expected, 'Stale host receipt ' + name)
    require(data['platform'] == 'darwin' and data['architecture'] == 'arm64', 'Unexpected host platform ' + name)
    observed = set(data['checks'])
    require(editor_checks <= observed, 'Missing declared editor feature ' + name)
    if name == 'reference':
        require(data['trusted'] is True and data.get('referenceVsixSha256')
                and {'one-server-process', 'definition', 'reference-server-compatibility'} <= observed,
                'Missing reference test')
    else:
        require(data['serverSha256'] == sha(server), 'Host used a different server')
        if 'restricted' in name:
            require(data['trusted'] is False
                    and {'restricted-start-refused', 'zero-server-processes'} <= observed,
                    'Restricted server was not checked')
        else:
            require(data['trusted'] is True and language_checks <= observed, 'Missing language checks ' + name)
            require(data['diskDigest'] != data['bufferDigest'], 'Missing buffer identity ' + name)
            if name.startswith('reference-compatible'):
                require(data['referenceServerSha256'] == sha(packed_reference)
                        and {'reference-definitions-with-packaged-types', 'reference-definition-unsaved-restart'} <= observed,
                        'Missing installed reference mode checks ' + name)
    checks[name] = data['checks']

symbol_references = {'symbol-references', 'symbol-references-unsaved'}
teaching_checks = {'first-lesson-hover', 'offline-learning-guide', 'diagnostic-help-link'}
for name in ('target', 'lower', 'reference-compatible-target', 'reference-compatible-lower'):
    require((symbol_references | teaching_checks) <= set(checks[name]), 'Missing installed learning checks ' + name)
if not args.macos_only:
    for version in ('1.110.1', '1.150.0'):
        for profile in ('bundled', 'restricted', 'reference'):
            name = f'win-{version}-{profile}'
            data = read_json(release / f'host-{name}.json')
            require(data['vsixSha256'] == vsix_hash and data['sdkSha256'] == sdk_hash
                    and data['serverSha256'] == sha(server), 'Stale Windows host receipt ' + name)
            require(data['version'] == version and data['platform'] == 'win32' and data['architecture'] == 'x64',
                    'Unexpected Windows host ' + name)
            observed = set(data['checks'])
            require(editor_checks <= observed, 'Missing declarative checks ' + name)
            if profile == 'restricted':
                require(data['trusted'] is False
                        and {'restricted-start-refused', 'zero-server-processes'} <= observed,
                        'Restricted server was not checked ' + name)
            else:
                require(data['trusted'] is True and (language_checks | symbol_references | teaching_checks) <= observed
                        and data['diskDigest'] != data['bufferDigest'], 'Missing Windows language checks ' + name)
                if profile == 'reference':
                    require(data['referenceServerSha256'] == sha(packed_reference)
                            and {'reference-definitions-with-packaged-types', 'reference-definition-unsaved-restart'} <= observed,
                            'Missing Windows reference server checks ' + name)
            checks[name] = data['checks']

check_result = json.loads(subprocess.check_output(
    ['node', str(root/'apps/stella/test/teaching.cjs'), str(checker)], timeout=40))
require(check_result['lessons'] == 3 and check_result['errorExamples'] >= 6 and
        check_result['correctedLesson'] and check_result['matchingIf'] and check_result['predecessorChecks'] == 4, 'Incomplete lesson validation')
terms_build = read_json(release/'terms-build.json')
terms_hash = sha(terms.read_bytes())
require(terms_build['vsixSha256'] == terms_hash and terms_build['clientSdkSha256'] == sdk_hash
        and terms_build['serverSdkSha256'] == s1_hash, 'The Terms build used a different package')
for name, version in (('lower','1.110.1'), ('target','1.150.0')):
    terms_host = read_json(release/f'terms-host-{name}.json')
    require(terms_host['vsixSha256'] == terms_hash and terms_host['version'] == version
            and set(terms_host['checks']) == {'hover', 'definition', 'diagnostics', 'unsaved-edit'},
            'Incomplete Terms host result ' + name)

lifecycle = read_json(root/'outputs/stella-lifecycle-host.json')
require(lifecycle['extensionSha256'] == sha(client) and lifecycle['sdkSha256'] == sdk_hash and lifecycle['status']=='passed', 'Stale lifecycle receipt')
consumer = read_json(root/'outputs/document-command-async-host.json')
require(consumer['sdk_archive_sha256']==sdk_hash and consumer['status']=='passed', 'Wrong consumer SDK')
installed = [item for item in consumer['variants'] if item['name'] in ('release', 'revised')]
require(sorted(item['name'] for item in installed) == ['release', 'revised'],
        'Expected exactly one installed result for each consumer variant')
consumer_values = set()
for variant in installed:
    sample = release / ('document-report-' + variant['name'] + '.vsix')
    require(variant['vsix_sha256'] == sha(sample.read_bytes()) and variant['installed']['status'] == 'passed', 'Stale sample VSIX')
    value = variant['installed'].get('value')
    require(isinstance(value, str) and value and value == variant['host']['positive'],
            'Installed consumer output did not match the host ' + variant['name'])
    consumer_values.add(value)
require(len(consumer_values) == 2, 'The changed consumer must produce a different result')
orders = read_json(root/'outputs/stella-diagnostics-order.json')
require(orders['serverSha256'] == sha(server) and orders['vsixSha256'] == vsix_hash
        and orders['status']=='passed' and len(orders['cycles'])==3, 'Stale diagnostic-order receipt')
require(read_json(root/'outputs/stella-sdk-surface.json')['sdkSha256']==sdk_hash, 'Stale SDK surface receipt')
s1 = read_json(release/'server-sdk.json')
require(s1['archiveSHA256']==s1_hash and s1['modifiedKokaHandler']['after']=='Token: beta', 'Missing server SDK evidence')
with tempfile.TemporaryDirectory() as temp:
    extracted = Path(temp)/'server.cjs'
    extracted.write_bytes(server)
    ipc_test = Path(__file__).resolve().parents[1] / 'test/ipc.cjs'
    ipc = json.loads(subprocess.check_output(['node', str(ipc_test), str(extracted)], timeout=70))
    reference = root / 'inputs/stella-reference-0.1.3.vsix'
    reference_hash = sha(reference.read_bytes())
    require(reference_hash == '3b76346759933d0bd43facf18a35c5482b3443856eb8e65795b74f0ad595b4a7',
            'Unexpected historical VSIX')
    with zipfile.ZipFile(reference) as archive:
        reference_server = archive.read('extension/out/language/main.cjs')
    require(reference_server == packed_reference, 'The VSIX contains a different reference server')
    reference_host = read_json(release / 'host-reference.json')
    require(reference_host['referenceVsixSha256'] == reference_hash
            and reference_host['serverSha256'] == sha(reference_server), 'Stale historical host receipt')
    historical_path = Path(temp)/'reference-0.1.3.cjs'
    historical_path.write_bytes(reference_server)
    compatible = json.loads(subprocess.check_output(
        ['node', str(ipc_test), str(extracted), '--reference-definitions'], timeout=70))
    symbol_ipc_checks = {'declaration-toggle', 'separate-bindings', 'unused', 'invalid-position',
                         'outside-workspace', 'unsaved-edit', 'closed'}
    for report in (ipc, compatible):
        require(set(report['symbolReferenceChecks']) == symbol_ipc_checks, 'Missing symbol reference IPC checks')
        require(set(report['completionChecks']) == {'local-binding', 'excluded-binding-from-another-function'},
                'Missing contextual completion checks')
    require(set(compatible['referenceChecks']) == {'bounded-concurrency', 'outside-workspace-refused'},
            'Missing reference server IPC checks')
    historical = json.loads(subprocess.check_output(
        ['node', str(ipc_test), str(historical_path), '--legacy'], timeout=70))
    require(historical['hoverNat'] is None and historical['hoverBool'] is None
            and historical['diagnostics']['wrong-type'] == [], 'Historical compatibility observations changed')
playground_hash = sha((release/'stella-playground.html').read_bytes())
curriculum = read_json(root/'apps/stella/playground/curriculum.json')
browser_checks = {'offline-file', 'visible-hint', 'incorrect-solution', 'diagnostic-navigation',
                  'all-exercise-solutions', 'reset-and-undo', 'draft-and-progress-after-reload',
                  'local-download', 'evaluation-budget', 'input-byte-budget', 'stale-results-refused',
                  'mobile-layout', 'no-network'}
playground = {}
for engine, receipt in (('chromium', 'playground-browser.json'), ('webkit', 'playground-webkit.json'),
                        ('firefox', 'playground-firefox.json')):
    report = read_json(release/receipt)
    require(report['htmlSha256'] == playground_hash and report['exerciseCount'] == len(curriculum)
            and browser_checks <= set(report['checks']), 'Stale or incomplete browser test ' + engine)
    playground[engine] = report
for report in (ipc, compatible):
    require('max-bytes-and-recovery' in report['treeChecks']
            and {'known-diagnostic', 'same-file-edit', 'unknown-diagnostic', 'unsaved-edit', 'closed'}
            <= set(report['codeActionChecks']), 'Incomplete editor safety checks')
platforms = ['darwin-arm64'] if args.macos_only else ['darwin-arm64', 'win32-x64']
result = {'verifiedPlatforms': platforms, 'stellaVsix':vsix_hash,
          'checker': sha(checker.read_bytes()), 'terms': terms_hash, 'lessons': check_result, 'client':sha(client), 'server':sha(server), 'sdk':sdk_hash, 'serverSdk':s1_hash,
          'hosts':checks, 'packagedServer':ipc, 'referenceDefinitionsWithPackagedTypes':compatible,
          'historicalReference': {'vsixSha256': reference_hash, 'serverSha256': sha(reference_server),
                                  'typeAcceptance': 'unmet', 'ipc': historical}}
result['playground'] = playground
(release/'acceptance.json').write_text(json.dumps(result,indent=2)+'\n')
print('Release archives, installed hosts and packaged server match.')
