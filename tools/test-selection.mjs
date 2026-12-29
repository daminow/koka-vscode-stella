import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {createRequire} from 'node:module'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {unzipSync,zipSync} from 'fflate'
import {extractSdk} from './archives.mjs'

const root = fileURLToPath(new URL('../',import.meta.url))
const release = path.join(root,'outputs/release')
const source = path.join(root,'examples/markdown-tools')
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
  const commands=new Map(), listeners=new Set(), messages=[]
  let edits=0, input, rejectEdit=false, text='', changes
  function listen(fn) {
    listeners.add(fn)
    return {dispose:()=>listeners.delete(fn)}
  }
  const doc={
    version:1,isDirty:true,isClosed:false,
    offsetAt:p=>p.offset,
    getText:r=>text.slice(r.start.offset,r.end.offset)
  }
  function range(a,b) {
    return {start:{offset:Math.min(a,b)},end:{offset:Math.max(a,b)},isEmpty:a===b,
      isEqual:r=>r.start.offset===Math.min(a,b) && r.end.offset===Math.max(a,b)}
  }
  const editor={document:doc,selections:[],async edit(callback,options) {
    edits++
    assert.deepEqual(options,{undoStopBefore:true,undoStopAfter:true})
    changes=[]
    callback({replace:(r,value)=>changes.push({r,value})})
    assert.ok(changes.length)
    if (rejectEdit) return false
    for (const {r,value} of changes.reverse())
      text=text.slice(0,r.start.offset)+value+text.slice(r.end.offset)
    doc.version++
    return true
  }}
  vscode.commands={registerCommand(id,fn){
    commands.set(id,fn)
    return {dispose:()=>commands.delete(id)}
  }}
  vscode.CancellationTokenSource=class {
    token={}
    cancel(){this.token.abort?.()}
    dispose(){}
  }
  vscode.window={
    activeTextEditor:editor,
    onDidChangeActiveTextEditor:listen,
    onDidChangeTextEditorSelection:listen,
    showInformationMessage:m=>messages.push(m),
    showInputBox(options,token) {
      assert.equal(options.value,'2')
      for (const v of ['0','7','-1']) assert.match(options.validateInput(v),/от 1 до 6/)
      assert.equal(options.validateInput('6'),undefined)
      return input ? input(token) : options.value
    }
  }
  const context={subscriptions:[]}
  await require(pkg.main).activate(context)
  assert.equal(commands.size,4)
  const call=(cmd,...args)=>commands.get(prefix+cmd)(...args)
  function select(value,...ranges) {
    text=value
    doc.version++
    editor.selections=ranges.length ? ranges : [range(0,text.length)]
  }
  for(const row of JSON.parse(read('cases.json'))) {
    select(row.selection)
    const before=edits
    const changed=row.selection!==row.expect
    assert.equal(await call(row.command,...row.args??[]),changed,row.command)
    assert.equal(text,row.expect)
    assert.equal(edits-before,Number(changed))
    assert.equal(listeners.size,0)
  }
  // Round-trip complete Unicode strings with combining characters and astral symbols.
  for (const token of ['🚀','e\u0301','ё','東京','مرحبا']) {
    for (let n=1;n<=20;n++) {
      const phrase=token.repeat(n)
      select(phrase)
      assert.equal(await call('strong'),true)
      assert.equal(text,'**'+phrase+'**')
      select(text)
      assert.equal(await call('strong'),true)
      assert.equal(text,phrase)
    }
  }
  select('🚀 foo + мир!',range(12,9),range(3,6),range(7,7))
  const before=edits
  assert.equal(await call('strong'),true)
  assert.equal(text,'🚀 **foo** + **мир**!')
  assert.equal(changes.length,2)
  assert.equal(edits,before+1)
  select('abc',range(0,1),range(1,3))
  await call('strong')
  assert.equal(text,'**a****bc**')
  const baseline=edits
  select('abc',range(0,2),range(1,3))
  await assert.rejects(call('code'),{code:'INVALID_RANGE'})
  select('a🚀',range(0,1),range(1,2))
  await assert.rejects(call('strong'),/целиком/)
  assert.equal(text,'a🚀')
  select('x'.repeat(1048577))
  await assert.rejects(call('code'),/UTF-16/)
  select('x'.repeat(1048576))
  await assert.rejects(call('strong'),/UTF-16/)
  select('abc',range(1,1))
  assert.equal(await call('heading'),false)
  vscode.window.activeTextEditor=undefined
  assert.equal(await call('quote'),false)
  assert.equal(messages.length,2)
  vscode.window.activeTextEditor=editor
  select('abc')
  await assert.rejects(call('heading','2'),{code:'INVALID_COMMAND_ARGUMENTS'})
  await assert.rejects(call('heading',7),{code:'INVALID_COMMAND_ARGUMENTS'})
  input=()=>undefined
  assert.equal(await call('heading'),false)
  input=()=>{doc.version++;return '1'}
  await assert.rejects(call('heading'),{code:'STALE_DOCUMENT'})
  input=()=>{editor.selections=[range(1,2)];return '2'}
  await assert.rejects(call('heading'),{code:'STALE_SELECTION'})
  input=()=>{for(const fn of listeners)fn({textEditor:editor});return '3'}
  await assert.rejects(call('heading'),{code:'STALE_SELECTION'})
  input=()=>{vscode.window.activeTextEditor=undefined;return '4'}
  await assert.rejects(call('heading'),{code:'STALE_DOCUMENT'})
  vscode.window.activeTextEditor=editor
  assert.equal(listeners.size,0)
  assert.equal(edits,baseline)
  assert.equal(text,'abc')
  rejectEdit=true
  await assert.rejects(call('quote'),{code:'EDIT_REJECTED'})
  assert.equal(text,'abc')
  assert.equal(edits,baseline+1)
  input=token=>new Promise(resolve=>{token.abort=()=>resolve(undefined)})
  const pending=call('heading')
  context.subscriptions[0].dispose()
  assert.equal(await pending,false)
  assert.equal(listeners.size,0)
  assert.equal(commands.size,0)
  assert.equal(edits,baseline+1)
}
try {
  const current=process.argv.includes('--current')
  if (current && process.argv.includes('--build')) throw Error('Cannot replace a historical release in a compatibility test.')
  const version=current ? JSON.parse(fs.readFileSync(path.join(root,'packages/vscode-sdk/package.json'))).version : '0.5.0'
  const pin=JSON.parse(fs.readFileSync(path.join(root,'tools/sdk-pins.json')))[version]
  const sdk=await extractSdk(path.join(release,'koka-vscode-sdk-'+version+'.tgz'),tmp,pin,version)
  const sources=['command.kk','command.json','cases.json','README.md']
  for(const name of sources) fs.copyFileSync(path.join(source,name),path.join(tmp,name))
  const original=read('command.json')
  for(const [changes,pattern] of [
    [{min:3,max:2},/min больше/],[{max:1},/от 1 до 1/],[{min:1.5},/целое/],[{type:'bool'},/только для int/]
  ]) {
    const config=JSON.parse(original)
    Object.assign(config.commands.at(-1).args[0],changes)
    write('command.json',JSON.stringify(config))
    assert.match(cli(['--list'],false),pattern)
  }
  write('command.json',original)
  assert.match(cli(['--list']),/--selection.*strong/)
  for(const args of [[],['--line','x'],['--selection',''],['--selection','x','--empty']])
    assert.match(cli(['--command','strong',...args],false),/--selection/)
  for(const level of ['0','7'])
    assert.match(cli(['--command','heading','--arg',level,'--selection','x'],false),/от 1 до 6/)
  assert.equal(cli(['--command','heading','--arg','3','--selection','## Overview']),'### Overview')
  assert.match(cli(['--test']),/24$/)
  const name=cli(['--pack'])
  assert.equal(name,'markdown-tools-0.1.0.vsix')
  const bytes=read(name)
  await checkHost(bytes)
  if (!current) {
    const archive={}
    for(const rel of [...sources,...fs.readdirSync(sdk,{recursive:true}).sort().map(f=>'package/'+f)]) {
      if(fs.statSync(path.join(tmp,rel)).isFile()) archive['Markdown-Tools/'+rel.replaceAll('\\','/')]=read(rel)
    }
    const zip=zipSync(archive,{mtime:new Date(2020,0,1)})
    if(process.argv.includes('--build')) {
      fs.writeFileSync(path.join(release,name),bytes)
      fs.writeFileSync(path.join(release,'Markdown-Tools.zip'),zip)
    } else {
      assert.ok(bytes.equals(fs.readFileSync(path.join(release,name))))
      assert.ok(Buffer.from(zip).equals(fs.readFileSync(path.join(release,'Markdown-Tools.zip'))))
    }
  }
  console.log('Command SDK and packaged VSIX passed: validation, 24 cases, multiple ranges, UTF-16, rejected edits, prompts, cancellation and disposal.')
} finally {fs.rmSync(tmp,{recursive:true,force:true})}
