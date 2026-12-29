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
const source = path.join(root,'examples/todo-projects')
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
  const key=config.publisher+'.'+config.name+'.symbols'
  assert.deepEqual(pkg.activationEvents,['onLanguage:plaintext'])
  assert.equal(pkg.contributes.commands,undefined)
  assert.equal(pkg.contributes.configuration.properties[key].default,true)
  const stub=path.join(extracted,'node_modules/vscode')
  fs.mkdirSync(stub,{recursive:true})
  fs.writeFileSync(path.join(stub,'index.js'),'module.exports = {}')
  const api=require('vscode')
  const providers=new Map(), opened=[], token={isCancellationRequested:false}
  let fail=false,enabled=true,hook,found=[]
  const register=kind=>(selector,provider)=>{
    assert.deepEqual(selector,[{scheme:'file',language:'plaintext'}])
    if(fail && kind==='rename') throw Error('registration failed')
    assert.ok(!providers.has(kind))
    providers.set(kind,provider)
    return {dispose:()=>assert.ok(providers.delete(kind))}
  }
  api.languages={registerDefinitionProvider:register('definition'),registerReferenceProvider:register('references'),
    registerRenameProvider:register('rename')}
  api.Range=class {
    constructor(line,start,last,end) {
      this.start={line,character:start}
      this.end={line:last,character:end}
    }
  }
  api.Location=class {constructor(uri,range){Object.assign(this,{uri,range})}}
  api.WorkspaceEdit=class {
    edits=[]
    replace(uri,range,text){this.edits.push({uri,range,text})}
  }
  api.RelativePattern=class {constructor(folder,pattern){Object.assign(this,{folder,pattern})}}
  const uri=fsPath=>({fsPath,scheme:'file',path:fsPath.replaceAll('\\','/'),toString:()=>pathToFileURL(fsPath).href})
  const base=path.join(tmp,'Проект 1')
  fs.mkdirSync(base)
  const folder={uri:uri(base)}, outside={uri:uri(tmp)}
  function file(name,value,dir=base) {
    const target=path.join(dir,name)
    fs.writeFileSync(target,value)
    return uri(target)
  }
  function document(uri,text) {
    return {uri,text,version:1,isDirty:true,isClosed:false,languageId:'plaintext',
      get lineCount(){return this.text.split('\n').length},
      lineAt(){return {range:{end:this.text.length}}}, offsetAt:p=>p,getText(){return this.text}}
  }
  const main=file('today.todo.txt','[ ] Saved +old')
  const doc=document(main,'[ ] 🍵 +work +work\r\n# +work\r\n[x] +home')
  const projects=file('projects.TODO.TXT','project +work\nproject +home')
  const second=file('second.todo.txt','[x] +work\n[ ] +work-2\nOther +work')
  const other=file('outside.todo.txt','project +work',tmp)
  const unrelated=file('other.txt','project +work')
  const alias=uri(path.join(base,'alias.todo.txt'))
  fs.symlinkSync(other.fsPath,alias.fsPath)
  const docs=[doc,document(other,'project +work')]
  found=[main,second,projects,other,alias,unrelated]
  api.workspace={
    fs:{stat:target=>fs.promises.stat(target.fsPath)},textDocuments:docs,
    getWorkspaceFolder(target){return target.fsPath.startsWith(base+path.sep)?folder:outside},
    getConfiguration(_,target){return {get(name,fallback){
      assert.equal(name,key);assert.equal(fallback,true);assert.ok(target);return enabled
    }}},
    async findFiles(pattern,exclude,max,signal) {
      assert.equal(pattern.folder,folder)
      assert.equal(exclude,undefined)
      assert.equal(pattern.pattern,'**/*.[tT][oO][dD][oO].[tT][xX][tT]')
      assert.equal(max,129)
      assert.ok(signal)
      if(hook) hook()
      return found
    },
    async openTextDocument(target) {
      opened.push(target)
      const loaded=document(target,fs.readFileSync(target.fsPath,'utf8'))
      loaded.isDirty=false
      docs.push(loaded)
      return loaded
    },
    applyEdit(){throw Error('Return a WorkspaceEdit to the editor')}
  }
  const extension=require(pkg.main),context={subscriptions:[]}
  await extension.activate(context)
  assert.equal(context.subscriptions.length,1)
  assert.equal(providers.size,3)
  const def=providers.get('definition').provideDefinition
  const refs=providers.get('references').provideReferences
  const {prepareRename:prepare,provideRenameEdits:rename}=providers.get('rename')
  const at={line:0,character:8}
  const range=(line,start,end)=>new api.Range(line,start,line,end)
  const loc=await def(doc,at,token)
  assert.deepEqual(loc,new api.Location(projects,range(0,9,13)))
  assert.deepEqual(opened,[projects,second])
  assert.deepEqual(await def(doc,{line:0,character:7},token),loc)
  assert.equal(await def(doc,{line:1,character:4},token),undefined)
  const uses=await refs(doc,at,{includeDeclaration:false},token)
  assert.deepEqual(uses,[new api.Location(main,range(0,8,12)),new api.Location(main,range(0,14,18)),
    new api.Location(second,range(0,5,9))])
  assert.equal((await refs(doc,at,{includeDeclaration:true},token)).length,4)
  assert.deepEqual(await prepare(doc,at,token),{range:range(0,8,12),placeholder:'work'})
  const edit=await rename(doc,at,'план-2',token)
  assert.equal(edit.edits.length,4)
  const apply=(d,edit)=>{
    const lines=d.text.split('\n')
    for (const change of edit.edits.filter(e=>e.uri===d.uri).reverse()) {
      const {start,end}=change.range
      assert.equal(start.line,end.line)
      const line=lines[start.line]
      assert.equal(line.slice(start.character,end.character),'work')
      lines[start.line]=line.slice(0,start.character)+change.text+line.slice(end.character)
    }
    return lines.join('\n')
  }
  const declarations=docs.find(d=>d.uri===projects)
  const tasks=docs.find(d=>d.uri===second)
  assert.equal(apply(doc,edit),'[ ] 🍵 +план-2 +план-2\r\n# +work\r\n[x] +home')
  assert.equal(apply(declarations,edit),'project +план-2\nproject +home')
  assert.equal(apply(tasks,edit),'[x] +план-2\n[ ] +work-2\nOther +work')
  assert.equal(fs.readFileSync(main.fsPath,'utf8'),'[ ] Saved +old')
  assert.equal(fs.readFileSync(projects.fsPath,'utf8'),'project +work\nproject +home')
  assert.equal((await rename(doc,at,'work',token)).edits.length,0)
  for(const name of ['home','work-2']) await assert.rejects(rename(doc,at,name,token),/используется/)
  for(const name of ['','+name','with space','2bad','a\nb','x'.repeat(129)])
    await assert.rejects(rename(doc,at,name,token),/Новое имя/)
  await prepare(doc,at,token)
  doc.version++
  await assert.rejects(rename(doc,at,'new',token),/изменился/)
  await prepare(doc,at,token)
  tasks.version++
  await assert.rejects(rename(doc,at,'new',token),/изменились/)
  const original=declarations.text
  declarations.text='project +work\nproject +work'
  declarations.version++
  assert.equal(await def(doc,at,token),undefined)
  await assert.rejects(prepare(doc,at,token),/несколько/)
  await assert.rejects(rename(doc,at,'new',token),/несколько/)
  declarations.text='project +other'
  declarations.version++
  await assert.rejects(rename(doc,at,'new',token),/Не найдено/)
  declarations.text=original
  declarations.version++
  enabled=false
  assert.equal(await def(doc,at,token),undefined)
  enabled=true
  assert.equal(await def({...doc,languageId:'markdown'},at,token),undefined)
  assert.equal(await def({...doc,uri:unrelated},at,token),undefined)
  assert.equal(await def({...doc,isClosed:true},at,token),undefined)
  assert.equal(await def({...doc,uri:{scheme:'git'}},at,token),undefined)
  const cancelled={isCancellationRequested:false}
  hook=()=>{cancelled.isCancellationRequested=true}
  assert.equal(await def(doc,at,cancelled),undefined)
  assert.equal(await rename(doc,at,'new',cancelled),undefined)
  hook=()=>{doc.version++}
  assert.equal(await def(doc,at,token),undefined)
  let calls=0
  hook=()=>{if(++calls===2)tasks.version++}
  await assert.rejects(rename(doc,at,'new',token),/изменился/)
  const normal=found
  const created=file('new.todo.txt','[ ] +work')
  calls=0
  hook=()=>{if(++calls===2) found=[...normal,created]}
  await assert.rejects(rename(doc,at,'new',token),/Список файлов/)
  found=normal
  hook=()=>{found=Array(129).fill(projects)}
  await assert.rejects(rename(doc,at,'new',token),/Слишком много/)
  found=normal
  hook=undefined
  const missing=uri(path.join(base,'missing.todo.txt'))
  found=[...normal,missing]
  await assert.rejects(rename(doc,at,'new',token))
  found=normal
  hook=()=>context.subscriptions[0].dispose()
  assert.equal(await def(doc,at,token),undefined)
  assert.equal(providers.size,0)
  fail=true
  await assert.rejects(extension.activate({subscriptions:[]}),/registration failed/)
  assert.equal(providers.size,0)
  const {preview}=require('./symbols.cjs')
  const {symbolRole}=await import(pathToFileURL(path.join(extracted,'extension/runtime/entry.mjs')))
  const rule=config.symbols
  assert.throws(()=>preview(symbolRole,rule,'rename',{rename:'Note +work',to:'x'}),/курсор/)
  assert.throws(()=>preview(symbolRole,rule,'definition',{definition:'🍵',at:1}),/UTF-16/)
  assert.throws(()=>preview(symbolRole,rule,'references',{references:'x'.repeat(16385)}),/строка/)
  assert.throws(()=>preview((before,name)=>name==='bad'?'skip':'definition',rule,'rename',
    {rename:'+good',to:'bad'}),/смысл/)
  let count=0
  for(const old of ['work','Проект','東京','_a2','e\u0301','𐐀alpha']) for(const next of ['home','план-2','次']) {
    for(const eol of ['\n','\r\n']) for(const pad of ['','  ','\t']) {
      const sample=name=>['project +'+name,pad+'[ ] 🍵 +'+name+', +'+name,'Note +'+old,'[x] +'+old+'-other',''].join(eol)
      const input=sample(old)
      const refs=preview(symbolRole,rule,'references',{references:input})
      assert.equal(refs.length,2)
      const renamed=preview(symbolRole,rule,'rename',{rename:input,to:next})
      assert.equal(renamed,sample(next))
      assert.equal(preview(symbolRole,rule,'rename',{rename:renamed,to:old}),input)
      count++
    }
  }
  assert.equal(count,108)
}
try {
  const current=process.argv.includes('--current')
  if (current && process.argv.includes('--build')) throw Error('Cannot replace a historical release in a compatibility test.')
  const version=current ? JSON.parse(fs.readFileSync(path.join(root,'packages/vscode-sdk/package.json'))).version : '0.9.0'
  const pin=JSON.parse(fs.readFileSync(path.join(root,'tools/sdk-pins.json')))[version]
  const sdk=await extractSdk(path.join(release,'koka-vscode-sdk-'+version+'.tgz'),tmp,pin,version)
  const sources=['command.kk','command.json','cases.json','README.md']
  for(const name of sources) fs.copyFileSync(path.join(source,name),path.join(tmp,name))
  const original=read('command.json')
  const config=JSON.parse(original)
  for(const changes of [{languages:[]},{extensions:undefined},{prefix:'aa'},{prefix:'-'},{scope:'all'}]) {
    write('command.json',JSON.stringify({...config,symbols:{...config.symbols,...changes}}))
    assert.match(cli(['--list'],false),/symbols/)
  }
  write('command.json',original)
  assert.match(cli(['--list']),/--definition.*workspace.*plaintext.*\.todo\.txt/)
  for(const args of [['--definition','x','--rename','x'],['--rename','x'],['--row','3'],
    ['--references','x','--at','-9'],['--definition','x','--to','b']]) assert.ok(cli(args,false))
  const sample='project +work\n[ ] Buy +work'
  assert.deepEqual(JSON.parse(cli(['--definition',sample,'--row','1','--at','10'])),{line:0,start:9,end:13})
  assert.equal(JSON.parse(cli(['--references',sample,'--include-declaration'])).length,2)
  assert.equal(cli(['--rename',sample,'--to','office']),sample.replaceAll('work','office'))
  assert.match(cli(['--test']),/25$/)
  const name=cli(['--pack'])
  assert.equal(name,'todo-projects-0.1.0.vsix')
  const bytes=read(name)
  await checkHost(bytes)
  if (!current) {
    const archive={}
    for(const rel of [...sources,...fs.readdirSync(sdk,{recursive:true}).sort().map(f=>'package/'+f)]) {
      if(fs.statSync(path.join(tmp,rel)).isFile()) archive['Todo-Projects/'+rel.replaceAll('\\','/')]=read(rel)
    }
    const zip=zipSync(archive,{mtime:new Date(2020,0,1)})
    if(process.argv.includes('--build')) {
      fs.writeFileSync(path.join(release,name),bytes)
      fs.writeFileSync(path.join(release,'Todo-Projects.zip'),zip)
    } else {
      assert.ok(bytes.equals(fs.readFileSync(path.join(release,name))))
      assert.ok(Buffer.from(zip).equals(fs.readFileSync(path.join(release,'Todo-Projects.zip'))))
    }
  }
  console.log('Symbols VSIX passed: 25 cases, 108 round trips, workspace navigation, unsaved edits, collisions, cancellation and rollback.')
} finally {fs.rmSync(tmp,{recursive:true,force:true})}
