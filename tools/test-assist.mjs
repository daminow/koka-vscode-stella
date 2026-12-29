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
const source = path.join(root,'examples/todo-tags')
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
  const key=config.publisher+'.'+config.name+'.assist'
  assert.deepEqual(pkg.activationEvents,['onLanguage:plaintext'])
  assert.equal(pkg.contributes.commands,undefined)
  assert.equal(pkg.contributes.configuration.properties[key].default,true)
  const stub=path.join(extracted,'node_modules/vscode')
  fs.mkdirSync(stub,{recursive:true})
  fs.writeFileSync(path.join(stub,'index.js'),'module.exports = {}')
  const api=require('vscode')
  const providers=new Map(), warnings=[]
  let enabled=true,fail=false
  const register=(kind,selector,provider)=>{
    assert.deepEqual(selector,[{scheme:'file',language:'plaintext'}])
    if (fail && kind==='hover') throw Error('registration failed')
    assert.ok(!providers.has(kind))
    providers.set(kind,provider)
    return {dispose(){assert.ok(providers.delete(kind))}}
  }
  api.languages={
    registerCompletionItemProvider(selector,provider,...triggers){
      assert.deepEqual(triggers,['@','#'])
      return register('complete',selector,provider)
    },
    registerHoverProvider:(selector,provider)=>register('hover',selector,provider)
  }
  api.workspace={getConfiguration(section,uri){
    assert.equal(section,undefined)
    assert.equal(uri.scheme,'file')
    return {get(name,fallback){assert.equal(name,key);assert.equal(fallback,true);return enabled}}
  }}
  api.window={showWarningMessage:m=>warnings.push(m),get activeTextEditor(){throw Error('Use request document')}}
  api.Range=class {
    constructor(line,start,endLine,end) {
      this.start={line,character:start}
      this.end={line:endLine,character:end}
    }
  }
  api.MarkdownString=class {
    constructor(){this.text=''}
    appendText(text){this.text+=text;return this}
  }
  api.Hover=class {constructor(contents,range){Object.assign(this,{contents,range})}}
  api.CompletionItemKind={Keyword:13}
  api.CompletionItem=class {constructor(label,kind){Object.assign(this,{label,kind})}}
  function document(text) {
    return {text,uri:{path:'/a.TODO.TXT',scheme:'file'},version:1,isDirty:true,
      languageId:'plaintext',reads:0,
      lineAt(n){assert.equal(n,4);this.reads++;return {text:this.text}},
      getText(){throw Error('Do not read the entire file')}}
  }
  const context={subscriptions:[]}
  const extension=require(pkg.main)
  await extension.activate(context)
  assert.equal(context.subscriptions.length,1)
  assert.equal(providers.size,2)
  const complete=providers.get('complete').provideCompletionItems
  const hover=providers.get('hover').provideHover
  const pos=character=>({line:4,character})
  const token={isCancellationRequested:false}
  for(const row of JSON.parse(read('cases.json'))) {
    const line=row.complete??row.hover
    const doc=document(line)
    const at=pos(row.at??line.length)
    if (row.complete!==undefined) {
      const items=complete(doc,at,token)??[]
      assert.deepEqual(items.map(i=>i.label),row.expect)
      for (const [n,item] of items.entries()) {
        assert.equal(item.insertText,item.label)
        assert.equal(item.kind,13)
        assert.equal(item.sortText,String(n).padStart(3,'0'))
        assert.ok(item.range.start.character<=at.character && item.range.end.character>=at.character)
        const accepted=line.slice(0,item.range.start.character)+item.insertText+line.slice(item.range.end.character)
        const help=hover(document(accepted),pos(item.range.start.character),token)
        assert.equal(help.contents.text,item.documentation)
        assert.equal(help.contents.isTrusted,false)
        assert.equal(help.contents.supportHtml,false)
      }
    } else {
      const result=hover(doc,at,token)
      assert.equal(result?.contents.text??null,row.expect)
    }
    assert.equal(doc.reads,1)
    assert.equal(doc.text,line)
  }
  const tags=['@work','@waiting','@home','@phone','@errands','#high','#normal','#low']
  let count=0
  for (const tag of tags) for (const prefix of ['[ ] ','  [x] 🍵 ','[X] 東京 e\u0301 ']) {
    const line=prefix+tag+' later'
    const doc=document(line)
    for (let n=0;n<=tag.length;n++) {
      const at=pos(prefix.length+n)
      const info=hover(doc,at,token)
      assert.deepEqual(info.range,new api.Range(4,prefix.length,4,prefix.length+tag.length))
      if (n>0) {
        const items=complete(doc,at,token)
        assert.deepEqual(items.map(i=>i.label),tags.filter(t=>t.startsWith(tag.slice(0,n))).map(t=>t.slice(1)))
        const chosen=items.find(i=>i.label===tag.slice(1))
        assert.deepEqual(chosen.range,new api.Range(4,prefix.length+1,4,prefix.length+tag.length))
        assert.equal(chosen.documentation,info.contents.text)
      }
      count++
    }
  }
  const middle=document('[ ] 🍵 @wxyz after')
  const chosen=complete(middle,pos(9),token)[0]
  assert.equal(middle.text.slice(0,chosen.range.start.character)+chosen.insertText+
    middle.text.slice(chosen.range.end.character),'[ ] 🍵 @work after')
  for (const extra of [{isClosed:true},{languageId:'markdown'},{uri:{scheme:'file',path:'/a.todo.txt.old'}},
    {uri:{scheme:'git',path:'/a.todo.txt'}}]) {
    const ignored=Object.assign(document('[ ] @work'),extra)
    assert.equal(complete(ignored,pos(6),token),undefined)
    assert.equal(hover(ignored,pos(6),token),undefined)
    assert.equal(ignored.reads,0)
  }
  const doc=document('[ ] @work')
  const cancelled={isCancellationRequested:true}
  assert.equal(complete(doc,pos(6),cancelled),undefined)
  assert.equal(hover(doc,pos(6),cancelled),undefined)
  enabled=false
  assert.equal(complete(doc,pos(6),token),undefined)
  assert.equal(hover(doc,pos(6),token),undefined)
  assert.equal(doc.reads,0)
  enabled=true
  doc.lineAt=()=>{doc.version++;return {text:doc.text}}
  assert.equal(complete(doc,pos(6),token),undefined)
  assert.equal(hover(doc,pos(6),token),undefined)
  const long=document('[ ] @work'+' '.repeat(16384))
  assert.equal(hover(long,pos(6),token),undefined)
  assert.deepEqual(warnings,[])
  context.subscriptions[0].dispose()
  assert.equal(providers.size,0)
  assert.equal(complete(middle,pos(9),token),undefined)
  fail=true
  await assert.rejects(extension.activate({subscriptions:[]}),/registration failed/)
  assert.equal(providers.size,0)
  fail=false
  const {query,install}=require('./assist.cjs')
  let positions=0
  for (const mark of ['@','#',':','%']) for(const prefix of ['','  ','🍵 ','\t','a.b (','東京：','e\u0301 ']) {
    for(const label of ['work','телефон','東京','first-name','résumé','test_one','𐐀alpha','a1']) {
      const start=(prefix+mark).length, input=prefix+mark+label+' 🙂'
      const suggest=(before,trigger)=>{
        assert.equal(before,prefix)
        assert.equal(trigger,mark)
        return [{label,description:'Test'}]
      }
      for(let i=0;i<=label.length;i++){
        if(!label.slice(0,i).isWellFormed()) continue
        for(const mode of ['complete','hover']) {
          const result=query(suggest,[mark],mode,input,start+i)
          assert.equal(result.start,start-(mode==='hover'?1:0))
          assert.equal(result.end,start+label.length)
          assert.equal(result.items[0].label,label)
          positions++
        }
      }
    }
  }
  assert.equal(positions,2968)
  const entry={label:'café',description:'[example](command:noop) <i>plain</i>'}
  const run=()=>[entry]
  const plain=query(run,[],'hover','cafe\u0301')
  assert.equal(plain.end,5)
  assert.deepEqual(plain.items,[entry])
  assert.equal(query(run,['@'],'complete','@@'),undefined)
  assert.equal(query(run,['@'],'complete','mail@ca'),undefined)
  assert.throws(()=>query(()=>[entry,{...entry,label:'CAFÉ'}],[],'complete',''),/Повторяется/)
  assert.throws(()=>query(()=>Array(201).fill(entry),[],'complete',''),/200/)
  assert.throws(()=>query(()=>[{...entry,label:'@foo'}],[],'complete',''),/триггера/)
  assert.throws(()=>query(()=>[{...entry,description:''}],[],'complete',''),/текст/)
  const owner=require('./host.cjs').createOwner()
  const rule={...config.assist,setting:key}
  install(api,owner,rule,run,config.title)
  const result=providers.get('hover').provideHover(document('@café'),pos(1),token)
  assert.equal(result.contents.text,entry.description)
  assert.equal(result.contents.isTrusted,false)
  assert.equal(result.contents.supportHtml,false)
  owner.dispose()
  const broken=require('./host.cjs').createOwner()
  install(api,broken,rule,()=>{throw Error('bad input')},config.title)
  for(let i=0;i<2;i++) assert.equal(providers.get('hover').provideHover(document('@café'),pos(1),token),undefined)
  assert.equal(warnings.length,1)
  broken.dispose()
  assert.equal(providers.size,0)
  console.log(count+' cursor positions checked')
}
try {
  const current=process.argv.includes('--current')
  if (current && process.argv.includes('--build')) throw Error('Cannot replace a historical release in a compatibility test.')
  const version=current ? JSON.parse(fs.readFileSync(path.join(root,'packages/vscode-sdk/package.json'))).version : '0.8.0'
  const pin=JSON.parse(fs.readFileSync(path.join(root,'tools/sdk-pins.json')))[version]
  const sdk=await extractSdk(path.join(release,'koka-vscode-sdk-'+version+'.tgz'),tmp,pin,version)
  const sources=['command.kk','command.json','cases.json','README.md']
  for(const name of sources) fs.copyFileSync(path.join(source,name),path.join(tmp,name))
  const original=read('command.json')
  const config=JSON.parse(original)
  for(const assist of [{},{languages:['*']},{languages:['a','a']},{languages:[]},
    ...[[],['txt'],['*.txt'],['../txt'],[null]].map(extensions=>({languages:['plaintext'],extensions})),
    ...[[],['@@'],['@','@'],['a'],[' '],['_'],['-'],['🍵'],[null]].map(triggers=>({languages:['plaintext'],triggers}))]) {
    write('command.json',JSON.stringify({...config,assist}))
    assert.match(cli(['--list'],false),/assist/)
  }
  write('command.json',original)
  assert.match(cli(['--list']),/--complete, --hover.*plaintext.*\.todo\.txt/)
  for(const args of [['--at','3'],['--complete','@','--hover','@'],['--complete','@','--at','2'],
    ['--hover','🍵','--at','1'],['--hover','x','--at','0.5'],['--hover','x\ny']])
    assert.match(cli(args,false),/at|строку|--complete/)
  const cases=read('cases.json')
  write('cases.json','[{"complete":"@","expect":null}]')
  assert.match(cli(['--test'],false),/Проверка 1/)
  write('cases.json',cases)
  assert.deepEqual(JSON.parse(cli(['--complete','[ ] Call @w'])),['work','waiting'])
  assert.equal(JSON.parse(cli(['--hover','[ ] Call @phone #high','--at','12'])),'Нужно позвонить.')
  assert.match(cli(['--test']),/38$/)
  const name=cli(['--pack'])
  assert.equal(name,'todo-tags-0.1.0.vsix')
  const bytes=read(name)
  await checkHost(bytes)
  if (!current) {
    const archive={}
    for(const rel of [...sources,...fs.readdirSync(sdk,{recursive:true}).sort().map(f=>'package/'+f)]) {
      if(fs.statSync(path.join(tmp,rel)).isFile()) archive['Todo-Tags/'+rel.replaceAll('\\','/')]=read(rel)
    }
    const zip=zipSync(archive,{mtime:new Date(2020,0,1)})
    if(process.argv.includes('--build')) {
      fs.writeFileSync(path.join(release,name),bytes)
      fs.writeFileSync(path.join(release,'Todo-Tags.zip'),zip)
    } else {
      assert.ok(bytes.equals(fs.readFileSync(path.join(release,name))))
      assert.ok(Buffer.from(zip).equals(fs.readFileSync(path.join(release,'Todo-Tags.zip'))))
    }
  }
  console.log('Completion and hover VSIX passed: 38 cases, ranges, plain text, filters, cancellation, rollback and disposal.')
} finally {fs.rmSync(tmp,{recursive:true,force:true})}
