import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {unzipSync} from 'fflate'
import {sha} from './archives.mjs'
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const release = path.join(root,'outputs/release')
const pins = JSON.parse(fs.readFileSync(path.join(root,'tools/sdk-pins.json')))
assert.equal(sha(fs.readFileSync(path.join(release,'koka-vscode-sdk-0.2.0.tgz'))),pins['0.2.0'])
for (const project of ['apps/stella','examples/terms','examples/editor-effect','apps/koka-learning']) {
  const pkg = JSON.parse(fs.readFileSync(path.join(root,project,'package.json')))
  const name = pkg.name+'-'+pkg.version+'.vsix'
  const bytes = fs.readFileSync(path.join(release,name)), entries = unzipSync(bytes)
  const files = Object.keys(entries)
  const manifest = JSON.parse(Buffer.from(entries['extension/package.json']).toString())
  assert.equal(manifest.version,pkg.version)
  assert.equal(manifest.publisher,pkg.publisher)
  assert.ok(entries['extension/'+manifest.main.replace(/^\.\//,'')])
  assert.ok(files.some(s=>s.endsWith('ThirdPartyNotices.txt')))
  assert.ok(files.every(s=>!s.endsWith('.py') && !s.includes('node_modules/') && !s.endsWith('.kki')))
  for (const [, target] of Buffer.from(entries['extension/README.md']).toString().matchAll(/\]\(([^ )]+)\)/g)) {
    if (/^https?:/.test(target) || target.startsWith('#')) continue
    const child='extension/'+target.split('#')[0]
    assert.ok(entries[child] || (child.endsWith('/') && files.some(file=>file.startsWith(child))), name+' missing '+target)
  }
  if (project==='apps/stella') {
    const build = JSON.parse(Buffer.from(entries['extension/dist/build.json']).toString())
    assert.equal(build.sdkSha256,pins['0.2.0'])
    assert.ok(build.modules.includes('outline.mjs'))
    for (const name of build.modules) assert.ok(entries['extension/dist/koka/'+name])
    for (const name of ['README.md','01-first.md','02-return-type.md','03-names.md','errors.md',
      'lessons/01-first.stella','lessons/02-return-type.stella','lessons/03-names.stella']) {
      assert.deepEqual(Buffer.from(entries['extension/assets/learn/'+name]),fs.readFileSync(path.join(root,'docs/ru/stella',name)))
    }
    assert.ok(files.every(name=>!/(^|\/)(?:node_modules|\.git|\.env)(?:\/|$)|\.(?:map|kki)$/.test(name)))
  }
  console.log(sha(bytes)+'  '+name)
}
