'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {execFileSync, spawnSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const esbuild = require('esbuild');

const root = path.resolve(__dirname, '..');
const temp = path.join(root, '.tmp');
const upstream = path.join(temp, 'upstream');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
function run(program, args, cwd = root) {
  execFileSync(program, args, {cwd, stdio: 'inherit'});
}

function collectLicenses(inputs, assets) {
  const packages = new Set();
  for (const input of Object.keys(inputs)) {
    const match = input.match(/^(.*\bnode_modules\/(?:@[^/]+\/)?[^/]+)\//);
    if (match) packages.add(match[1]);
  }
  const notices = ['Koka 3.2.9 standard library and JavaScript runtime', fs.readFileSync(path.join(root, 'licenses/Koka.txt'), 'utf8')];
  for (const dir of [...packages].sort()) {
    const pkg = require(path.resolve(root, dir, 'package.json'));
    const licenses = fs.readdirSync(path.resolve(root, dir)).filter(name => /^(licen[sc]e|notice)(\.|$)/i.test(name));
    if (!licenses.length && ['typir', 'typir-langium'].includes(pkg.name)) {
      notices.push(pkg.name + ' ' + pkg.version, fs.readFileSync(path.join(root, 'licenses/Typir.txt'), 'utf8'));
      continue;
    }
    if (!licenses.length) throw Error('Missing license for ' + pkg.name);
    notices.push(pkg.name + ' ' + pkg.version, ...licenses.map(file => fs.readFileSync(path.resolve(root, dir, file), 'utf8')));
  }
  fs.writeFileSync(path.join(assets, 'ThirdPartyNotices.txt'), notices.join('\n\n'));
}

// Every package reader resolves current-generation once. A failed build leaves
// its predecessor readable, including while the next compiler run is in flight.
function publish(stage) {
  const current = path.join(temp, 'current-generation');
  const pointer = path.join(stage, 'new-pointer');
  fs.symlinkSync(stage, pointer);
  for (const name of ['assets', 'dist']) {
    const alias = path.join(root, name);
    const desired = path.join('.tmp', 'current-generation', name);
    if (fs.lstatSync(alias, {throwIfNoEntry: false})?.isSymbolicLink()) {
      if (fs.readlinkSync(alias) !== desired) throw Error('Unexpected build alias ' + name);
      continue;
    }
    if (fs.existsSync(alias)) {
      const old = path.join(temp, 'previous-layout-' + name);
      if (fs.existsSync(old)) throw Error('Inspect existing output before migrating ' + name);
      fs.renameSync(alias, old);
    }
    fs.symlinkSync(desired, alias);
  }
  fs.renameSync(pointer, current);
}

async function build(stage) {
  const assets = path.join(stage, 'assets');
  const output = path.join(stage, 'dist');
  const archive = process.env.STELLA_SDK_ARCHIVE;
  if (!archive) throw Error('Set STELLA_SDK_ARCHIVE to the packaged Koka SDK');
  const checksum = digest(fs.readFileSync(archive));
  const sdk = path.join(temp, 'sdk-' + checksum);
  run('python3', [path.join(__dirname, 'prepare_sdk.py'), archive, sdk]);
  const prepare = [path.join(__dirname, 'prepare_upstream.py')];
  if (process.env.STELLA_SOURCE_ARCHIVE) prepare.push('--archive', process.env.STELLA_SOURCE_ARCHIVE);
  run('python3', prepare);

  run(path.join(root, 'node_modules', '.bin', 'langium'), ['generate', '--mode=production'], upstream);
  fs.mkdirSync(assets, {recursive: true});
  fs.mkdirSync(output, {recursive: true});
  run('python3', [path.join(__dirname, 'prepare_reference.py'), output, assets]);
  for (const [src, dest] of [
    ['syntaxes/stella.tmLanguage.json', 'stella.tmLanguage.json'],
    ['snippets/snippets.json', 'snippets.json'],
    ['language-configuration.json', 'language-configuration.json'],
    ['LICENSE', 'Stella-LICENSE.txt'],
  ]) fs.copyFileSync(path.join(upstream, src), path.join(assets, dest));

  for (const file of ['README.md', '01-first.md', '02-return-type.md', '03-names.md', 'errors.md',
    'lessons/01-first.stella', 'lessons/02-return-type.stella', 'lessons/03-names.stella']) {
    const target = path.join(assets, 'learn', file);
    fs.mkdirSync(path.dirname(target), {recursive: true});
    fs.copyFileSync(path.resolve(root, '../../docs/ru/stella', file), target);
  }

  const compiler = process.env.KOKA_COMPILER || 'koka';
  const version = execFileSync(compiler, ['--version'], {encoding: 'utf8'});
  if (!/^\s*Koka\s+(?:version\s+)?v?3\.2\.9\b/im.test(version)) throw Error('Expected Koka 3.2.9');
  const generated = path.join(stage, 'compiler');
  run(compiler, ['--target=jsnode', '-j1', '-O2', '-v0', '--library',
    '--include=' + path.join(root, 'src'), '--include=' + path.join(sdk, 'package'),
    '--outputdir=' + generated, path.join(root, 'src', 'outline.kk')]);
  const options = {absWorkingDir: root, bundle: true, platform: 'node', target: 'node20', legalComments: 'eof'};
  // Koka's runtime relies on ES module initialization order across cycles.
  const runtime = path.join(output, 'koka');
  fs.mkdirSync(runtime, {recursive: true});
  const modules = fs.readdirSync(generated).filter(name => name.endsWith('.mjs')).sort();
  for (const name of modules) fs.copyFileSync(path.join(generated, name), path.join(runtime, name));
  // Typir and the workspace queue must exchange Langium's same cancellation
  // sentinel. The pinned Typir package declares a second copy of Langium.
  const sharedLangium = {
    name: 'shared-langium-core',
    setup(build) {
      build.onResolve({filter: /^langium$/}, () => ({path: path.join(root, 'node_modules/langium/lib/index.js')}));
    },
  };
  const bundle = await esbuild.build({...options, plugins: [sharedLangium], entryPoints: {server: 'src/server.ts', extension: 'src/extension.cjs', 'stella-check': 'src/check.ts'},
    format: 'cjs', outdir: output, outExtension: {'.js': '.cjs'}, external: ['vscode'],
    alias: {'@koka-vscode/sdk': path.join(sdk, 'package', 'host.cjs')}, metafile: true});
  collectLicenses(bundle.metafile.inputs, assets);
  fs.writeFileSync(path.join(output, 'build.json'), JSON.stringify({sdkSha256: checksum, compiler: '3.2.9', modules}) + '\n');
  // Run the emitted modules before publishing the generation.
  run(process.execPath, ['--input-type=module', '-e', "import {label} from './koka/outline.mjs'; if(label('Var','a') !== 'Var a') throw Error('Invalid Koka runtime')"], output);
  fs.rmSync(generated, {recursive: true});
  publish(stage);
}
fs.mkdirSync(temp, {recursive: true});
if (process.argv[2] === '--with-build-lock') {
  const stage = fs.mkdtempSync(path.join(temp, 'generation-'));
  build(stage).catch(error => {
    fs.rmSync(stage, {recursive: true, force: true});
    console.error(error.message);
    process.exitCode = 1;
  });
} else {
  // The generator writes shared parser sources. Hold an OS-released advisory lock
  // across generation and publication so two builds cannot interleave these files.
  const wrapper = 'import fcntl,subprocess,sys\n' +
    'with open(sys.argv[1], "a") as lock:\n' +
    ' fcntl.flock(lock, fcntl.LOCK_EX)\n' +
    ' sys.exit(subprocess.call(sys.argv[2:]))';
  const child = spawnSync('python3', ['-c', wrapper, path.join(temp, 'build.lock'),
    process.execPath, __filename, '--with-build-lock'], {stdio:'inherit'});
  if (child.error) throw child.error;
  process.exitCode = child.status ?? 1;
}
