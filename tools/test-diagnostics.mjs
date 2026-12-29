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
const source = path.join(root,'examples/todo-doctor')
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
  const key=config.publisher+'.'+config.name+'.diagnostics'
  assert.deepEqual(pkg.activationEvents,['onLanguage:plaintext'])
  assert.equal(pkg.contributes.commands,undefined)
  assert.equal(pkg.contributes.configuration.properties[key].default,true)
  const stub=path.join(extracted,'node_modules/vscode')
  fs.mkdirSync(stub,{recursive:true})
  fs.writeFileSync(path.join(stub,'index.js'),'module.exports = {}')
  const api=require('vscode')
  const settle=()=>new Promise(resolve=>setTimeout(resolve,175))
  const handlers=new Map(), reports=new Map(), edits=[], warnings=[]
  let enabled=true, rejected=false, disabled=false
  const listen=name=>fn=>{
    assert.ok(!handlers.has(name))
    handlers.set(name,fn)
    return {dispose:()=>handlers.delete(name)}
  }
  class Range {
    constructor(line,start,endLine,end) {
      this.start={line,character:start}
      this.end={line:endLine,character:end}
    }
    intersection(other) {
      const earlier=(a,b)=>a.line<b.line || (a.line===b.line && a.character<b.character)
      return earlier(this.end,other.start)||earlier(other.end,this.start)?undefined:this
    }
  }
  function document(text,file) {
    return {text,uri:{path:file,scheme:'file',toString:()=> 'file://'+file},version:1,
      languageId:'plaintext',isClosed:false,isDirty:true,reads:0,
      get lineCount(){return this.text.split('\n').length},
      lineAt(){return {range:{end:this.text.length}}},
      offsetAt:p=>p,
      getText(range){
        if(!range){this.reads++;return this.text}
        return this.text.split(/\r?\n/)[range.start.line].slice(range.start.character,range.end.character)
      }}
  }
  function change(doc,text) {
    doc.text=text
    doc.version++
    handlers.get('change')({document:doc,contentChanges:[{text}]})
  }
  const cases=JSON.parse(read('cases.json'))
  const docs=cases.map((row,i)=>document(row.check,'/'+i+'.todo.txt'))
  const ignored=[document('[]X','/not.txt'),document('[]X','/not.todo.txt.bak'),
    {...document('[]X','/a.todo.txt'),languageId:'markdown'},document('[]X','/virtual.todo.txt')]
  ignored.at(-1).uri.scheme='git'
  const kind={value:'quickfix'}
  api.CodeActionKind={QuickFix:kind}
  api.DiagnosticSeverity={Error:0}
  api.Range=Range
  api.Diagnostic=class {constructor(range,message,severity){Object.assign(this,{range,message,severity})}}
  api.CodeAction=class {constructor(title,kind){Object.assign(this,{title,kind})}}
  api.WorkspaceEdit=class {replace(uri,range,value){Object.assign(this,{uri,range,value})}}
  api.window={showWarningMessage:m=>warnings.push(m),get activeTextEditor(){throw Error('Use the supplied document')}}
  api.commands={registerCommand:(id,fn)=>listen(id)(fn)}
  api.languages={
    createDiagnosticCollection(name) {
      assert.equal(name,key)
      disabled=false
      return {
        set(uri,items){assert.ok(!disabled);reports.set(uri,items)},
        delete(uri){reports.delete(uri)},
        dispose(){disabled=true;reports.clear()}
      }
    },
    registerCodeActionsProvider(selector,provider,metadata) {
      assert.deepEqual(selector,[{scheme:'file',language:'plaintext'}])
      assert.deepEqual(metadata.providedCodeActionKinds,[kind])
      return listen('provider')(provider)
    }
  }
  api.workspace={
    textDocuments:[...docs,...ignored],
    onDidOpenTextDocument:listen('open'), onDidChangeTextDocument:listen('change'),
    onDidCloseTextDocument:listen('close'), onDidChangeConfiguration:listen('settings'),
    getConfiguration(_,uri){
      return {get(name,fallback){assert.equal(name,key);assert.ok(uri);assert.equal(fallback,true);return enabled}}
    },
    async applyEdit(edit) {
      if(rejected) return false
      edits.push(edit)
      const doc=this.textDocuments.find(d=>d.uri===edit.uri)
      const {start,end}=edit.range
      assert.equal(start.line,end.line)
      const eol=doc.text.includes('\r\n')?'\r\n':'\n'
      const lines=doc.text.split(eol), line=lines[start.line]
      lines[start.line]=line.slice(0,start.character)+edit.value+line.slice(end.character)
      change(doc,lines.join(eol))
      return true
    }
  }
  const context={subscriptions:[]}
  const extension=require(pkg.main)
  await extension.activate(context)
  assert.equal(context.subscriptions.length,1)
  const actions=(doc,range,only,cancel=false)=>handlers.get('provider').provideCodeActions(
    doc,range,{diagnostics:reports.get(doc.uri)??[],only},{isCancellationRequested:cancel})
  const apply=action=>handlers.get(action.command.command)(...action.command.arguments)
  const at=new Range(0,1,0,1)
  await settle()
  assert.equal(edits.length,0)
  assert.deepEqual(warnings,[])
  assert.ok(ignored.every(d=>!d.reads))
  for (const [i,doc] of docs.entries()) {
    const found=reports.get(doc.uri)??[]
    assert.equal(found.length,cases[i].expect.length)
    for (const [j,d] of found.entries()) {
      const want=cases[i].expect[j]
      assert.deepEqual(d.range,new Range(want.line,want.start,want.line,want.end))
      assert.equal(d.message,want.message)
      assert.equal(d.source,config.title)
      assert.equal(d.severity,0)
      const provided=actions(doc,d.range)
      assert.equal(provided.length,want.title?1:0)
      if(!want.title) continue
      assert.equal(provided[0].kind,kind)
      assert.equal(provided[0].title,want.title)
      assert.deepEqual(provided[0].diagnostics,[d])
    }
    const first=cases[i].expect.find(item=>item.title)
    if(first) {
      const action=actions(doc,new Range(first.line,first.start,first.line,first.end))[0]
      assert.equal(await apply(action),true)
      assert.equal(edits.at(-1).value,first.replacement)
      assert.equal(edits.at(-1).uri,doc.uri)
      assert.equal(await apply(action),false)
      assert.ok(!reports.has(doc.uri))
    }
  }
  const doc=document('[]old','/fresh.TODO.TXT')
  api.workspace.textDocuments.push(doc)
  handlers.get('open')(doc)
  for(let i=0;i<50;i++) change(doc,'[]task'+i)
  await settle()
  assert.equal(doc.reads,1)
  assert.deepEqual(actions(doc,at,undefined,true),[])
  assert.deepEqual(actions(doc,at,{contains:()=>false}),[])
  assert.deepEqual(actions(doc,new Range(0,5,0,5)),[])
  const stale=actions(doc,at)[0]
  assert.equal(await handlers.get(stale.command.command)({replacement:'bad'}),false)
  change(doc,'[X]new')
  assert.equal(await apply(stale),false)
  assert.deepEqual(actions(doc,at),[])
  await settle()
  const fresh=actions(doc,at)[0]
  rejected=true
  assert.equal(await apply(fresh),false)
  assert.equal(doc.text,'[X]new')
  rejected=false
  assert.equal(await apply(fresh),true)
  assert.equal(doc.text,'[x] new')
  await settle()
  assert.ok(!reports.has(doc.uri))
  change(doc,'[]hello')
  await settle()
  const old=actions(doc,at)[0]
  enabled=false
  handlers.get('settings')({affectsConfiguration:k=>k===key})
  assert.equal(reports.size,0)
  assert.equal(await apply(old),false)
  enabled=true
  handlers.get('settings')({affectsConfiguration:(_,uri)=>uri===doc.uri})
  await settle()
  const closed=actions(doc,at)[0]
  doc.isClosed=true
  handlers.get('close')(doc)
  assert.ok(!reports.has(doc.uri))
  const reopened=document('[]hello',doc.uri.path)
  api.workspace.textDocuments.push(reopened)
  handlers.get('open')(reopened)
  const huge=document('x'.repeat(131073),'/big.todo.txt')
  handlers.get('open')(huge)
  await settle()
  assert.equal(huge.reads,0)
  assert.equal(warnings.length,2)
  assert.equal(await apply(closed),false)
  assert.equal(actions(reopened,at).length,1)
  change(reopened,'[]pending')
  context.subscriptions[0].dispose()
  await settle()
  assert.equal(reopened.reads,1)
  assert.equal(handlers.size,0)
  assert.equal(reports.size,0)
  assert.equal(disabled,true)
  api.languages.registerCodeActionsProvider=()=>{throw Error('provider failed')}
  await assert.rejects(extension.activate({subscriptions:[]}),/provider failed/)
  assert.equal(handlers.size,0)
  assert.ok(disabled)
  const {analyze}=require('./diagnostics.cjs')
  const {checkLine}=await import(pathToFileURL(path.join(extracted,'extension/runtime/entry.mjs')))
  let total=0
  for (const indent of ['','  ','\t']) for (const marker of ['[]','[ ]','[  ]','[x]','[X]','[х]','[Х]'])
    for (const gap of ['',' ','\t']) for (const body of ['Чай 🍵','東京','foo  []','e\u0301']) {
      const input=indent+marker+gap+body
      const mark=['[]','[ ]','[  ]'].includes(marker)?'[ ]':'[x]'
      const expected=indent+mark+(gap||' ')+body
      const rows=analyze(checkLine,input)
      assert.equal(rows.length,Number(input!==expected))
      if(rows.length) {
        const [row]=rows
        const fixed=input.slice(0,row.start)+row.replacement+input.slice(row.end)
        assert.equal(fixed,expected)
        assert.deepEqual(analyze(checkLine,fixed),[])
      }
      total++
    }
  assert.equal(total,252)
  const issue={fragment:'a',message:'test'}
  assert.equal(analyze(()=>[issue],'a\n'.repeat(205)).length,200)
  assert.equal(analyze(()=>[{...issue,before:'🍵a'}],'🍵aa')[0].start,3)
  assert.throws(()=>analyze(()=>[issue],'b'),/фрагмент/)
  assert.throws(()=>analyze(()=>[{...issue,title:'bad',replacement:'a'}],'a'),/исправление/)
}
try {
  const current=process.argv.includes('--current')
  if (current && process.argv.includes('--build')) throw Error('Cannot replace a historical release in a compatibility test.')
  const version=current ? JSON.parse(fs.readFileSync(path.join(root,'packages/vscode-sdk/package.json'))).version : '0.7.0'
  const pin=JSON.parse(fs.readFileSync(path.join(root,'tools/sdk-pins.json')))[version]
  const sdk=await extractSdk(path.join(release,'koka-vscode-sdk-'+version+'.tgz'),tmp,pin,version)
  const sources=['command.kk','command.json','cases.json','README.md']
  for(const name of sources) fs.copyFileSync(path.join(source,name),path.join(tmp,name))
  const original=read('command.json')
  const config=JSON.parse(original)
  for(const diagnostics of [{},{languages:['*']},{languages:['a','a']},{languages:[]},
    ...[[],['txt'],['*.txt'],['../txt'],[null]].map(extensions=>({languages:['plaintext'],extensions}))]) {
    write('command.json',JSON.stringify({...config,diagnostics}))
    assert.match(cli(['--list'],false),/diagnostics/)
  }
  write('command.json',original)
  assert.match(cli(['--list']),/check-line.*plaintext.*\.todo\.txt/)
  assert.match(cli(['--line','x'],false),/--check/)
  assert.match(cli(['--check','x','--arg','1'],false),/--check/)
  const cases=read('cases.json')
  write('cases.json','[{"check":"x","expect":"x"}]')
  assert.match(cli(['--test'],false),/Проверка 1/)
  write('cases.json',cases)
  assert.equal(JSON.parse(cli(['--check','[]Buy tea']))[0].replacement,'[ ] ')
  assert.match(cli(['--test']),/23$/)
  const name=cli(['--pack'])
  assert.equal(name,'todo-doctor-0.1.0.vsix')
  const bytes=read(name)
  await checkHost(bytes)
  if (!current) {
    const archive={}
    for(const rel of [...sources,...fs.readdirSync(sdk,{recursive:true}).sort().map(f=>'package/'+f)]) {
      if(fs.statSync(path.join(tmp,rel)).isFile()) archive['Todo-Doctor/'+rel.replaceAll('\\','/')]=read(rel)
    }
    const zip=zipSync(archive,{mtime:new Date(2020,0,1)})
    if(process.argv.includes('--build')) {
      fs.writeFileSync(path.join(release,name),bytes)
      fs.writeFileSync(path.join(release,'Todo-Doctor.zip'),zip)
    } else {
      assert.ok(bytes.equals(fs.readFileSync(path.join(release,name))))
      assert.ok(Buffer.from(zip).equals(fs.readFileSync(path.join(release,'Todo-Doctor.zip'))))
    }
  }
  console.log('Diagnostics VSIX passed: 23 cases, 252 combinations, typing, quick fixes, stale state, retry, filters, rollback and disposal.')
} finally {fs.rmSync(tmp,{recursive:true,force:true})}
