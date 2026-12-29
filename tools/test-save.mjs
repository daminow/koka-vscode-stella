import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {createRequire} from 'node:module'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {unzipSync,zipSync} from 'fflate'
import {extractSdk} from './archives.mjs'

const root = fileURLToPath(new URL('../',import.meta.url))
const release = path.join(root,'outputs/release')
const source = path.join(root,'examples/todo-format')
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
  const key=config.publisher+'.'+config.name+'.formatOnSave'
  assert.deepEqual(pkg.activationEvents,['onLanguage:plaintext'])
  assert.equal(pkg.contributes.commands,undefined)
  assert.equal(pkg.contributes.configuration.properties[key].default,true)
  const stub=path.join(extracted,'node_modules/vscode')
  fs.mkdirSync(stub,{recursive:true})
  fs.writeFileSync(path.join(stub,'index.js'),'module.exports = {}')
  const api=require('vscode')
  let listener, enabled=true, warnings=0
  api.EndOfLine={LF:1,CRLF:2}
  api.Range=class {constructor(start,end){this.start=start;this.end=end}}
  api.TextEdit={replace:(range,newText)=>({range,newText})}
  api.window={
    get activeTextEditor(){throw Error('Must use the event document')},
    showWarningMessage(){warnings++}
  }
  api.workspace={
    getConfiguration(section,uri) {
      assert.equal(section,undefined)
      assert.ok(uri.path.toLowerCase().endsWith('.todo.txt'))
      return {get(name,fallback){assert.equal(name,key);assert.equal(fallback,true);return enabled}}
    },
    onWillSaveTextDocument(fn) {
      assert.equal(listener,undefined)
      listener=fn
      return {dispose(){listener=undefined}}
    }
  }
  const context={subscriptions:[]}
  await require(pkg.main).activate(context)
  assert.equal(context.subscriptions.length,1)
  function document(text) {
    const eol=text.includes('\r\n')?'\r\n':'\n'
    let pos=0
    const lines=text.split(eol).map(line=>{
      const range=new api.Range(pos,pos+line.length)
      pos=range.end+eol.length
      return {range}
    })
    return {uri:{path:'/a/b.todo.txt',scheme:'file'},version:1,isDirty:true,languageId:'plaintext',
      eol:eol==='\n'?1:2,lineCount:lines.length,lineAt:i=>lines[i],offsetAt:p=>p,positionAt:n=>n,
      getText:()=>text,save(){throw Error('Recursive save')}}
  }
  function dispatch(doc,reason=1,expected=true) {
    let promise, active=true
    listener({document:doc,reason,waitUntil(p){
      assert.ok(active)
      assert.equal(promise,undefined)
      promise=p
    }})
    active=false
    assert.equal(Boolean(promise),expected)
    return promise
  }
  function apply(text,edits) {
    let end=text.length
    for (const {range,newText} of [...edits].reverse()) {
      assert.ok(range.start>=0 && range.start<=range.end && range.end<=end)
      text=text.slice(0,range.start)+newText+text.slice(range.end)
      end=range.start
    }
    return text
  }
  for(const row of JSON.parse(read('cases.json'))) {
    for(const reason of [1,2,3]) {
      const changes=await dispatch(document(row.document),reason)
      assert.equal(apply(row.document,changes),row.expect)
      assert.deepEqual(await dispatch(document(row.expect),reason),[])
    }
  }
  const doc=document('[]one\nuntouched\n[]two')
  doc.uri.path='/A.TODO.TXT'
  assert.equal((await dispatch(doc)).length,2)
  const stale=dispatch(doc)
  doc.version++
  assert.deepEqual(await stale,[])
  const closed=dispatch(doc)
  doc.isClosed=true
  assert.deepEqual(await closed,[])
  for(const extra of [{isClosed:true},{isUntitled:true},{languageId:'markdown'},
    {uri:{scheme:'file',path:'/other.txt'}},{uri:{scheme:'file',path:'/a.todo.txt.bak'}},
    {uri:{scheme:'git',path:'/a.todo.txt'}}]) dispatch({...document('[]test'),...extra},1,false)
  enabled=false
  dispatch(document('[]test'),1,false)
  enabled=true
  const many='[]task\n'.repeat(1002)
  const changes=await dispatch(document(many))
  assert.equal(changes.length,1)
  assert.equal(apply(many,changes),'[ ] task\n'.repeat(1002))
  const [a,b]=await Promise.all([dispatch(document('[]one')),dispatch(document('[X]two'))])
  assert.equal(apply('[]one',a),'[ ] one')
  assert.equal(apply('[X]two',b),'[x] two')
  assert.equal(warnings,0)
  const oversized=document('x'.repeat(131073))
  let readCount=0
  oversized.getText=()=>{readCount++;return ''}
  assert.deepEqual(await dispatch(oversized),[])
  assert.equal(readCount,0)
  assert.deepEqual(await dispatch(document('[]x\0')),[])
  assert.equal(warnings,1)
  assert.equal((await dispatch(document('[]ok'))).length,1)
  const pending=dispatch(document('[]test'))
  context.subscriptions[0].dispose()
  assert.equal(listener,undefined)
  assert.deepEqual(await pending,[])

  const {format,install}=require('./save.cjs')
  const {onSave}=await import(pathToFileURL(path.join(extracted,'extension/runtime/entry.mjs')))
  let count=0
  for (const indent of ['','  ','\t']) for(const mark of ['[X]','[x]','[ ]','[]','[?]'])
    for(const gap of ['',' ','  ','\t']) for(const body of ['','🚀','e\u0301','[X] note','Чай 🍵  ','東京','foo\tbar','مرحبا']) for(const eol of ['\n','\r\n']){
      const original=indent+mark+gap+body
      const input='Title'+eol+original+eol
      const line=mark==='[?]'?original:indent+(mark.toLowerCase()==='[x]'?'[x]':'[ ]')+(body?' '+body:'')
      const expected='Title'+eol+line+eol
      assert.equal(format(onSave,input),expected)
      count++
    }
  assert.equal(count,960)
  for(const text of ['x'.repeat(131072),' '.repeat(131072),'\n'.repeat(131072),'[X]  a\n'.repeat(18000)]) {
    const out=format(onSave,text)
    assert.equal(out,text.replaceAll('[X]  a','[x] a'))
  }

  assert.throws(()=>format(s=>s+'!','abc'),/Повторное/)
  assert.throws(()=>format(()=>'', 'abc'),/удаляет/)
  assert.throws(()=>format(()=>42,'abc'),/текст/)
  assert.throws(()=>format(s=>s,'a\r\nb\nc'),/смешаны/)
  assert.throws(()=>format(()=>'x'.repeat(131073),'abc'),/131072/)
  assert.equal(format(s=>s.trimEnd()+'\n','a','\r\n'),'a\r\n')
  const owner=require('./host.cjs').createOwner()
  install(api,owner,{languages:['plaintext'],setting:key},()=>{throw Error('formatter failed')})
  assert.deepEqual(await dispatch(document('[]unchanged')),[])
  assert.equal(warnings,2)
  owner.dispose()
  assert.equal(listener,undefined)
}
try {
  const current=process.argv.includes('--current')
  if (current && process.argv.includes('--build')) throw Error('Cannot replace a historical release in a compatibility test.')
  const version=current ? JSON.parse(fs.readFileSync(path.join(root,'packages/vscode-sdk/package.json'))).version : '0.6.0'
  const pin=JSON.parse(fs.readFileSync(path.join(root,'tools/sdk-pins.json')))[version]
  const sdk=await extractSdk(path.join(release,'koka-vscode-sdk-'+version+'.tgz'),tmp,pin,version)
  const sources=['command.kk','command.json','cases.json','README.md']
  for(const name of sources) fs.copyFileSync(path.join(source,name),path.join(tmp,name))
  const original=read('command.json')
  const config=JSON.parse(original)
  for(const rule of [{},{languages:['*']},{languages:['a','a']},{languages:[]},
    ...[[],['txt'],['*.txt'],['../txt'],[null]].map(extensions=>({languages:['plaintext'],extensions}))]) {
    write('command.json',JSON.stringify({...config,onSave:rule}))
    assert.match(cli(['--list'],false),/onSave/)
  }
  write('command.json',original)
  assert.match(cli(['--list']),/format-document.*plaintext.*\.todo\.txt/)
  assert.match(cli(['--line','x'],false),/--document/)
  assert.match(cli(['--document','x','--arg','1'],false),/--document/)
  const cases=read('cases.json')
  write('cases.json','[{"document":"x","line":"x","expect":"x"}]')
  assert.match(cli(['--test'],false),/Проверка 1/)
  write('cases.json',cases)
  assert.equal(cli(['--document','[X]   Order tea']),'[x] Order tea')
  assert.match(cli(['--test']),/18$/)
  const name=cli(['--pack'])
  assert.equal(name,'todo-format-0.1.0.vsix')
  const bytes=read(name)
  await checkHost(bytes)
  if (!current) {
    const archive={}
    for(const rel of [...sources,...fs.readdirSync(sdk,{recursive:true}).sort().map(f=>'package/'+f)]) {
      if(fs.statSync(path.join(tmp,rel)).isFile()) archive['Todo-Format/'+rel.replaceAll('\\','/')]=read(rel)
    }
    const zip=zipSync(archive,{mtime:new Date(2020,0,1)})
    if(process.argv.includes('--build')) {
      fs.writeFileSync(path.join(release,name),bytes)
      fs.writeFileSync(path.join(release,'Todo-Format.zip'),zip)
    } else {
      assert.ok(bytes.equals(fs.readFileSync(path.join(release,name))))
      assert.ok(Buffer.from(zip).equals(fs.readFileSync(path.join(release,'Todo-Format.zip'))))
    }
  }
  console.log('Save hook and VSIX passed: 18 documents, 960 formatting combinations, three save reasons, stale state, filters, errors, repeat saves and disposal.')
} finally {fs.rmSync(tmp,{recursive:true,force:true})}
