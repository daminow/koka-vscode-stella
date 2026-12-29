'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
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
  if (process.platform === 'win32') {
    // Publishing a text pointer works without Windows symlink privileges.
    const pointer = path.join(stage, 'new-pointer.txt');
    fs.writeFileSync(pointer, path.basename(stage));
    fs.renameSync(pointer, path.join(temp, 'current-generation.txt'));
    return;
  }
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
  const archive = process.env.STELLA_SDK_ARCHIVE || path.resolve(root, '../../outputs/release/koka-vscode-sdk-0.10.1.tgz');
  if (!archive) throw Error('Set STELLA_SDK_ARCHIVE to the packaged Koka SDK');
  const checksum = digest(fs.readFileSync(archive));
  const sdk = path.join(temp, 'sdk-' + checksum);
  const {prepareSdk, prepareUpstream, prepareReference} = await import('./prepare.mjs');
  await prepareSdk(archive, sdk, checksum);
  await prepareUpstream(process.env.STELLA_SOURCE_ARCHIVE || path.resolve(root, '../../inputs/stella-source-313051f.tar.gz'), upstream);

  run(process.execPath, [path.join(root, 'node_modules/langium-cli/bin/langium.js'), 'generate', '--mode=production'], upstream);
  fs.mkdirSync(assets, {recursive: true});
  fs.mkdirSync(output, {recursive: true});
  prepareReference(output, assets);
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

  const {resolveCompiler} = await import('../../../tools/compiler.mjs');
  const compiler = resolveCompiler();
  const generated = path.join(stage, 'compiler');
  run(compiler, ['--target=jsnode', '-j1', '-O2', '-v0', '--library',
    '--include=' + path.join(root, 'src'), '--include=' + path.join(sdk, 'package'),
    '--outputdir=' + generated, path.join(root, 'src', 'outline.kk')]);
  const options = {absWorkingDir: root, preserveSymlinks: true, bundle: true, platform: 'node', target: 'node20', legalComments: 'eof'};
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
// A listening socket is an OS-owned lock, released even when the process dies.
const net = require('node:net');
const port = 35000 + (parseInt(digest(fs.realpathSync(root)).slice(0, 6), 16) % 20000);
const lock = net.createServer(socket => socket.destroy());
lock.on('error', error => {
  console.error(error.code === 'EADDRINUSE' ? 'Another build is active or the build port is occupied.' : error.message);
  process.exitCode = 1;
});
lock.listen(port, '127.0.0.1', async () => {
  let stage;
  try {
    stage = fs.mkdtempSync(path.join(temp, 'generation-'));
    await build(stage);
  } catch (error) {
    if (stage) fs.rmSync(stage, {recursive:true, force:true});
    console.error(error.message);
    process.exitCode = 1;
  } finally {lock.close();}
});
