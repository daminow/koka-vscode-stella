import {resolveCompiler} from '../../../tools/compiler.mjs'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {fileURLToPath} from 'node:url'
import {spawnSync,execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {extractSdk} from '../../../tools/archives.mjs'
const root = path.dirname(path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url)))))
const dir = fs.mkdtempSync(path.join(os.tmpdir(),'koka-sdk-surface-'))
const allowed = new Set(['bridge','document','session','workbench','editor','guide','diagnostics','assist','symbols','extension'].map(s=>'vscode/'+s))
function readImports(source) {
  const found = [...source.matchAll(/^\s*(?:pub\s+)?import\s+(?:[\w/-]+\s*=\s*)?([\w/-]+)/gm)].map(m=>m[1]).filter(v=>v.startsWith('vscode/'))
  for (const name of found) if (!allowed.has(name)) throw Error('Private SDK import: '+name)
  return found
}
try {
  assert.throws(()=>readImports('import internal = vscode/internal/resource'),/Private SDK import/)
  for (const [location,entry] of [['apps/stella/src','@koka-vscode/sdk'],['examples/document-command','./sdk/host.cjs']]) {
    const files = fs.readdirSync(path.join(root,location))
    const kk = files.filter(p=>p.endsWith('.kk')).flatMap(p=>readImports(fs.readFileSync(path.join(root,location,p),'utf8')))
    assert.ok(kk.length)
    const modules = files.filter(p=>p.endsWith('.cjs')).flatMap(p=>[...fs.readFileSync(path.join(root,location,p),'utf8').matchAll(/\brequire\(\s*['"]([^'"]+)['"]\s*\)/g)].map(m=>m[1]))
    const entries = [...new Set(modules.filter(m=>m.includes('@koka-vscode/sdk')||m.includes('vscode-sdk/')||m.includes('/sdk/')))]
    assert.deepEqual(entries,[entry])
  }
  const sdk = await extractSdk(path.join(root,'outputs/release/koka-vscode-sdk-0.10.1.tgz'),dir,
    JSON.parse(fs.readFileSync(path.join(root,'tools/sdk-pins.json')))['0.10.1'],'0.10.1')
  for (const [name,expected] of [['public-api',null],['wrong-type',/type error:[\s\S]*\bint\b[\s\S]*\bstring\b|type error:[\s\S]*\bstring\b[\s\S]*\bint\b/],
    ['wrong-effect',/type error:[\s\S]*(effect|ioc)/],['session-api',null]]) {
    const file = path.join(dir,name+'.kk')
    fs.copyFileSync(path.join(root,'apps/stella/test/sdk-cases',name+'.kk'),file)
    const run = spawnSync(resolveCompiler(),
      ['--target=jsnode','-j1','-O2','-v0','--console=raw','--library','--include='+dir,'--include='+sdk,
        '--outputdir='+path.join(dir,'generated'),file],{encoding:'utf8',timeout:45000})
    if (run.error) throw run.error
    if (expected) {assert.notEqual(run.status,0);assert.match(run.stdout+run.stderr,expected)}
    else assert.equal(run.status,0,run.stdout+run.stderr)
  }
  const scope = path.join(dir,'node_modules/@koka-vscode')
  fs.mkdirSync(scope,{recursive:true})
  fs.symlinkSync(sdk,path.join(scope,'sdk'),process.platform==='win32'?'junction':'dir')
  fs.copyFileSync(path.join(root,'apps/stella/test/sdk-cases/session.mjs'),path.join(dir,'session.mjs'))
  execFileSync(process.execPath,[path.join(dir,'session.mjs')],{cwd:dir,stdio:'inherit',timeout:15000})
  console.log('SDK imports, positive and negative compilation, session lifecycle and late exception passed')
} finally {fs.rmSync(dir,{recursive:true,force:true})}
