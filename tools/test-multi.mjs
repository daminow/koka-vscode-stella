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
const source = path.join(root,'examples/git-helper')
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
  const config=JSON.parse(read('command.json'))
  const prefix=config.publisher+'.'+config.name+'.'
  assert.deepEqual(pkg.contributes.commands,config.commands.map(({id,title})=>({command:prefix+id,title})))
  const stub=path.join(extracted,'node_modules/vscode')
  fs.mkdirSync(stub,{recursive:true})
  fs.writeFileSync(path.join(stub,'index.js'),'module.exports = {}')
  const vscode=require('vscode')
  const lines=[], registered=new Map(), answers=[]
  let disposed=0, shown=0, fail=true, prompts=0
  const disposable = () => ({dispose(){disposed++}})
  vscode.commands={registerCommand(id,callback) {
    if(fail && registered.size===2) throw Error('registration failed')
    assert.ok(!registered.has(id))
    registered.set(id,callback)
    return {dispose(){assert.ok(registered.delete(id))}}
  }}
  vscode.CancellationTokenSource=class {
    token={}
    cancel(){this.token.abort?.()}
    dispose(){prompts--}
    constructor(){prompts++}
  }
  vscode.window={
    onDidChangeActiveTextEditor:disposable,
    showInputBox(options,token){
      assert.ok(options.title)
      if(options.value==='72') assert.match(options.validateInput('3.1'),/целое/)
      assert.equal(options.validateInput(options.value),undefined)
      return answers.length ? answers.shift()(token) : options.value
    },
    showQuickPick(items){return answers.length ? answers.shift()() : items[0]},
    createOutputChannel(title) {
      assert.equal(title,pkg.displayName)
      return {...disposable(),appendLine:text=>lines.push(text),show(preserve){assert.equal(preserve,true);shown++}}
    }
  }
  const context={subscriptions:[]}
  const {activate}=require(pkg.main)
  await assert.rejects(activate(context),/registration failed/)
  assert.equal(registered.size,0)
  assert.equal(context.subscriptions.length,0)
  fail=false
  await activate(context)
  assert.equal(registered.size,4)
  assert.equal(context.subscriptions.length,1)
  const call=(name,...args)=>registered.get(prefix+name)(...args)
  const doc={uri:{path:'/draft.txt',toString:()=> 'file:///draft.txt'},version:1,isDirty:true}
  const cases=JSON.parse(read('cases.json'))
  for (const row of cases) {
    doc.version++
    doc.lineAt=i=>{assert.equal(i,0);return {text:row.line}}
    vscode.window.activeTextEditor=row.empty?undefined:{document:doc}
    assert.equal(await call(row.command,...row.args),row.expect)
  }
  assert.deepEqual(lines,cases.map(row=>row.expect))
  doc.lineAt=()=>({text:'Fix'})
  answers.push(()=>'feat',()=>'api',()=>'true')
  assert.equal(await call('format'),'feat(api)!: Fix')
  assert.deepEqual(await Promise.all([call('format','fix'),call('branch','fix',2147483647)]),
    ['fix: Fix','fix/2147483647-fix'])
  const count=lines.length
  for(const args of [['check','3'],['check',2147483648],['format','a','',0],['clean',null]]) {
    await assert.rejects(call(...args),{code:'INVALID_COMMAND_ARGUMENTS'})
  }
  answers.push(()=>'feat',()=>undefined)
  assert.equal(await call('format'),undefined)
  answers.push(()=>{doc.version++;return '10'})
  await assert.rejects(call('check'),{code:'STALE_DOCUMENT'})
  answers.push(()=>{vscode.window.activeTextEditor=undefined;return 'fix'})
  await assert.rejects(call('format'),{code:'STALE_DOCUMENT'})
  answers.push(token=>new Promise(resolve=>{token.abort=()=>resolve(undefined)}))
  const pending=call('check')
  const clean=registered.get(prefix+'clean')
  context.subscriptions[0].dispose()
  assert.equal(await pending,undefined)
  await assert.rejects(clean(),{code:'CANCELLED'})
  await delay(350)
  assert.equal(registered.size,0)
  assert.equal(prompts,0)
  assert.equal(disposed,2)
  assert.equal(lines.length,count)
  assert.equal(shown,count)
}
try {
  const current=process.argv.includes('--current')
  if (current && process.argv.includes('--build')) throw Error('Cannot replace the historical release with a compatibility test.')
  const version=current ? JSON.parse(fs.readFileSync(path.join(root,'packages/vscode-sdk/package.json'))).version : '0.4.0'
  const pin=JSON.parse(fs.readFileSync(path.join(root,'tools/sdk-pins.json')))[version]
  const sdk=await extractSdk(path.join(release,'koka-vscode-sdk-'+version+'.tgz'),tmp,pin,version)
  const sources=['command.kk','command.json','cases.json','README.md']
  for(const name of sources) fs.copyFileSync(path.join(source,name),path.join(tmp,name))
  const original=read('command.json'), config=JSON.parse(original)
  const item=config.commands[0], param={name:'foo'}
  for(const [changes,pattern] of [
    [{name:'../bad'},/publisher/],[{commands:[]},/commands/],
    [{commands:[{...item,id:'prefix'}]},/служебное/],[{commands:[item,item]},/Повторяется/],[{commands:[{...item,id:'bad()'}]},/id/],
    ...[[[param,param],/Повторяется/],[[{name:'a',default:''},param],/обязательный/],
        [[{...param,type:'bool',default:1}],/true/],[[{...param,type:'float'}],/string/]]
      .map(([args,re])=>[{commands:[{...item,args}]},re])
  ]) {
    write('command.json',JSON.stringify({...config,...changes}))
    assert.match(cli(['--list'],false),pattern)
  }
  write('command.json',original)
  assert.match(cli(['--list']),/format\(kind: string, area: string = "", breaking: bool = false\)/)
  for(const [id,args,pattern] of [
    ['other',[],/clean/],['format',[],/kind/],['clean',['--arg','x'],/много/],
    ['check',['--args','["4"]'],/целое/],['check',['--arg','2147483648'],/целое/],
    ['check',['--args','{}'],/массив/],['clean',['--args','['],/JSON/],
    ['format',['--arg','fix','--arg','','--arg','yes'],/true/]
  ]) assert.match(cli(['--command',id,...args,'--line','Fix'],false),pattern)
  const tests=read('cases.json')
  write('cases.json','[{"command":null,"line":"Fix","expect":"Fix"}]')
  assert.match(cli(['--test'],false),/Проверка 1/)
  write('cases.json',tests)
  assert.equal(cli(['--command','format','--arg','feat','--arg','api','--arg','true','--line','Fix']),'feat(api)!: Fix')
  assert.equal(cli(['--command','branch','--args','["fix",42]','--line','Fix']),'fix/42-fix')
  assert.match(cli(['--test']),/22$/)
  const name=cli(['--pack'])
  assert.equal(name,'git-helper-0.1.0.vsix')
  const bytes=read(name)
  await checkHost(bytes)
  if (!current) {
    const archive={}
    for(const rel of [...sources,...fs.readdirSync(sdk,{recursive:true}).sort().map(f=>'package/'+f)]) {
      if(fs.statSync(path.join(tmp,rel)).isFile()) archive['Git-Helper/'+rel.replaceAll('\\','/')]=read(rel)
    }
    const zip=zipSync(archive,{mtime:new Date(2020,0,1)})
    if(process.argv.includes('--build')) {
      fs.writeFileSync(path.join(release,name),bytes)
      fs.writeFileSync(path.join(release,'Git-Helper.zip'),zip)
    } else {
      assert.ok(bytes.equals(fs.readFileSync(path.join(release,name))))
      assert.ok(Buffer.from(zip).equals(fs.readFileSync(path.join(release,'Git-Helper.zip'))))
    }
  }
  console.log('Command SDK and packaged VSIX passed: validation, 22 cases, prompts, rollback, concurrent calls, stale documents, activation, output, cancellation and disposal.')
} finally {fs.rmSync(tmp,{recursive:true,force:true})}
