import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {createRequire} from 'node:module'
import {spawnSync} from 'node:child_process'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {unzipSync,zipSync} from 'fflate'
import {extractSdk} from './archives.mjs'

const root = fileURLToPath(new URL('../',import.meta.url))
const release = path.join(root,'outputs/release')
const source = path.join(root,'examples/commit-subject')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'Koka команда '))
const read = name => fs.readFileSync(path.join(tmp,name))
const write = (name,bytes) => fs.writeFileSync(path.join(tmp,name),bytes)
function cli(args,success=true) {
  const result = spawnSync(process.execPath,['package/command.mjs',...args],{cwd:tmp,encoding:'utf8',timeout:90000})
  if (result.error) throw result.error
  assert.equal(result.status, success ? 0 : 1, result.stdout+result.stderr)
  return (success ? result.stdout : result.stderr).trim()
}
async function checkHost(bytes) {
  const extracted = path.join(tmp,'installed')
  const entries = unzipSync(bytes)
  for(const [name,data] of Object.entries(entries)) {
    if (!name.startsWith('extension/')) continue
    assert.match(name,/^extension\/(?:[\w.-]+\.(?:json|txt|md|cjs)|runtime\/[\w.-]+\.mjs)$/)
    const file=path.resolve(extracted,name)
    assert.ok(file.startsWith(extracted+path.sep))
    fs.mkdirSync(path.dirname(file),{recursive:true})
    fs.writeFileSync(file,data,{flag:'wx'})
  }
  const require=createRequire(path.join(extracted,'extension/package.json'))
  const pkg=require('./package.json')
  assert.equal(pkg.contributes.commands[0].command,'stella-koka.commit-subject.run')
  const stub=path.join(extracted,'node_modules/vscode')
  fs.mkdirSync(stub,{recursive:true})
  fs.writeFileSync(path.join(stub,'index.js'),'module.exports = {}')
  const vscode=require('vscode')
  const lines=[]
  let command, disposed=0, shown=0
  const disposable = () => ({dispose(){disposed++}})
  vscode.commands={registerCommand(id,callback) {
    assert.equal(id,pkg.contributes.commands[0].command)
    command=callback
    return disposable()
  }}
  vscode.window={
    onDidChangeActiveTextEditor:disposable,
    createOutputChannel(title) {
      assert.equal(title,pkg.displayName)
      return {...disposable(),appendLine:text=>lines.push(text),show(preserve){assert.equal(preserve,true);shown++}}
    }
  }
  const context={subscriptions:[]}
  await require(pkg.main).activate(context)
  assert.equal(context.subscriptions.length,1)
  const doc={uri:{path:'/draft.txt',toString:()=> 'file:///draft.txt'},version:1,isDirty:true}
  const cases=JSON.parse(read('cases.json'))
  for (const row of cases) {
    doc.version++
    doc.lineAt=i=>{assert.equal(i,0);return {text:row.line}}
    vscode.window.activeTextEditor=row.empty?undefined:{document:doc}
    assert.equal(await command(),row.expect)
  }
  assert.deepEqual(lines,cases.map(row=>row.expect))
  assert.equal(shown,cases.length)
  context.subscriptions[0].dispose()
  await assert.rejects(command(),{code:'CANCELLED'})
  await delay(350)
  assert.equal(disposed,3)
  assert.equal(lines.length,cases.length)
}
try {
  const current=process.argv.includes('--current')
  if (current && process.argv.includes('--build')) throw Error('Cannot replace the historical release with a compatibility test.')
  const version=current ? JSON.parse(fs.readFileSync(path.join(root,'packages/vscode-sdk/package.json'))).version : '0.3.0'
  const pin=JSON.parse(fs.readFileSync(path.join(root,'tools/sdk-pins.json')))[version]
  const sdk=await extractSdk(path.join(release,'koka-vscode-sdk-'+version+'.tgz'),tmp,pin,version)
  const sources=['command.kk','command.json','cases.json','README.md']
  for(const name of sources) fs.copyFileSync(path.join(source,name),path.join(tmp,name))
  const config=JSON.parse(read('command.json'))
  write('command.json',JSON.stringify({...config,name:'../bad'}))
  assert.match(cli(['--pack'],false),/publisher/)
  write('command.json',JSON.stringify(config,null,2)+'\n')
  assert.match(cli(['--empty','--line','x'],false),/--line/)
  assert.match(cli(['--line','a\nb'],false),/строку/)
  const tests=read('cases.json')
  write('cases.json','[]')
  assert.match(cli(['--test'],false),/непустой/)
  write('cases.json',tests)
  assert.match(cli(['--test']),/10$/)
  const name=cli(['--pack'])
  assert.equal(name,'commit-subject-0.1.0.vsix')
  const bytes=read(name)
  await checkHost(bytes)
  if (!current) {
    const archive={}
    for(const rel of [...sources,...fs.readdirSync(sdk,{recursive:true}).map(f=>'package/'+f)]) {
      if(fs.statSync(path.join(tmp,rel)).isFile()) archive['Commit-Subject/'+rel.replaceAll('\\','/')]=read(rel)
    }
    const zip=zipSync(archive,{mtime:new Date(2020,0,1)})
    if(process.argv.includes('--build')) {
      fs.writeFileSync(path.join(release,name),bytes)
      fs.writeFileSync(path.join(release,'Commit-Subject.zip'),zip)
    } else {
      assert.deepEqual(bytes,fs.readFileSync(path.join(release,name)))
      assert.deepEqual(Buffer.from(zip),fs.readFileSync(path.join(release,'Commit-Subject.zip')))
    }
  }
  console.log('Command SDK and packaged VSIX passed: validation, 10 cases, activation, output, cancellation and disposal.')
} finally {fs.rmSync(tmp,{recursive:true,force:true})}
