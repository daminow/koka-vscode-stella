'use strict';

const {createHash} = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const esbuild = require('esbuild');

const root = path.dirname(__dirname);
const read = name => fs.readFile(path.join(__dirname, name), 'utf8');
const digest = value => createHash('sha256').update(value, 'utf8').digest('base64');
const data = value => JSON.stringify(value).replaceAll('<', '\\u003c');

async function main(output) {
  const bundle = await esbuild.build({
    absWorkingDir: root,
    preserveSymlinks: true,
    entryPoints: ['playground/worker.ts'],
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    legalComments: 'eof',
    plugins: [{
      name:'shared-langium-core',
      setup(build) {
        build.onResolve({filter:/^langium$/}, () => ({path:path.join(root, 'node_modules/langium/lib/index.js')}));
      },
    }],
  });
  const [template, style, source, curriculum] = await Promise.all(['index.html', 'interface.css', 'application.js', 'curriculum.json'].map(read));
  const notices = await Promise.all(['Stella-LICENSE.txt', 'ThirdPartyNotices.txt'].map(name =>
    fs.readFile(path.join(require('../scripts/generation.cjs')(), 'assets', name), 'utf8')));
  const app = source.replace(/<\/script/gi, '<\\/script');
  const chunks = [
    ['<!-- policy -->', '<meta http-equiv="Content-Security-Policy" content="' +
      `default-src 'none'; script-src 'sha256-${digest(app)}'; style-src 'sha256-${digest(style)}'; ` +
      "worker-src blob:; connect-src 'none'; base-uri 'none'; form-action 'none'\">"],
    ['/* styles */', style], ['/* curriculum */', data(JSON.parse(curriculum))],
    ['/* notices */', data(notices.join('\n\n'))],
    ['/* worker */', data(bundle.outputFiles[0].text)], ['/* application */', app],
  ];
  let html = template;
  for (const [marker, value] of chunks) {
    if (!html.includes(marker)) throw new Error('Missing playground template marker ' + marker);
    html = html.replace(marker, () => value);
  }
  await fs.mkdir(path.dirname(output), {recursive:true});
  await fs.writeFile(output, html);
  console.log(path.basename(output) + ' ' + createHash('sha256').update(html, 'utf8').digest('hex'));
}

const output = process.argv[2] ?? path.join(root, '../../outputs/release/stella-playground.html');
main(path.resolve(output)).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
