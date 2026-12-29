import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {zipSync} from 'fflate'
import {readTar} from './archives.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = name => fs.readFileSync(path.join(root, name))
const workspace = JSON.parse(read('koka-stella.code-workspace'))
workspace.folders = workspace.folders.filter(folder => folder.name === 'Example')
workspace.settings['files.exclude'] = {'.runtime': true}
const files = {
  'koka-stella.code-workspace': Buffer.from(JSON.stringify(workspace, null, 2)),
  'tools/compiler.mjs': read('tools/compiler.mjs'),
  'preview.mjs': read('preview.mjs'),
  'README.md': read('examples/editor-effect/README.md'),
  '.gitignore': Buffer.from('.runtime/\n.koka/\n'),
  'package.json': Buffer.from(JSON.stringify({private:true, scripts:{
    test:'node preview.mjs --check', preview:'node preview.mjs',
    'test:example':'node examples/editor-effect/build.mjs && node --test examples/editor-effect/test.mjs',
    'test:negative':'node examples/editor-effect/negative-test.mjs'
  }}, null, 2))
}
for (const name of ['preview.mjs','lesson.kk','entry.kk','empty-editor.kk','extension.cjs','fixture/lesson.kk',
  'test.mjs','negative-test.mjs','host-test.cjs','package.json','build.mjs','README.md']) {
  const relative = 'examples/editor-effect/'+name
  files[relative] = read(relative)
}
const version = JSON.parse(read('packages/vscode-sdk/package.json')).version
const pin = JSON.parse(read('tools/sdk-pins.json'))[version]
const sdk = await readTar(path.join(root,'outputs/release/koka-vscode-sdk-'+version+'.tgz'),pin,
  name => name.startsWith('package/'))
for (const [name,bytes] of sdk) files['packages/vscode-sdk/'+name.slice(8)] = bytes
const entries = Object.fromEntries(Object.entries(files).map(([name,bytes])=>['Koka-Starter/'+name,bytes]))
fs.writeFileSync(path.join(root,'outputs/release/Koka-Starter.zip'),zipSync(entries,{mtime:new Date(2020,0,1)}))
