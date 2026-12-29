import {checkSuiteHost} from './check-suite-host.mjs'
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
const source = path.join(root,'examples/todo-studio')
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
  assert.deepEqual(pkg.activationEvents,['onLanguage:plaintext'])
  assert.deepEqual(pkg.contributes.commands,config.commands.map(({id,title})=>({command:prefix+id,title})))
  const properties=pkg.contributes.configuration.properties
  assert.deepEqual(Object.keys(properties).sort(),['assist','diagnostics','formatOnSave','symbols'].map(key=>prefix+key))
  for (const name of ['save','diagnostics','assist','symbols']) {
    const rule=require('./'+name+'.json')
    assert.deepEqual(rule.languages,[config.files.language])
    assert.deepEqual(rule.extensions,[config.files.extension])
    assert.equal(properties[rule.setting].default,true)
  }
  assert.equal(require('./save.json').lines,true)
  const stub=path.join(extracted,'node_modules/vscode')
  fs.mkdirSync(stub,{recursive:true})
  fs.writeFileSync(path.join(stub,'index.js'),'module.exports = {}')
  const api=require('vscode')
  await checkSuiteHost(api,require(pkg.main),pkg,tmp)
  const entry=await import(pathToFileURL(path.join(extracted,'extension/runtime/entry.mjs')))
  const {format}=require('./save.cjs')
  const {analyze}=require('./diagnostics.cjs')
  const {transform}=require('./selection.cjs')
  const {query}=require('./assist.cjs')
  const {preview}=require('./symbols.cjs')
  const tags=query(entry.suggestions,['@','#'],'complete','[ ] Test @').items.map(i=>i.label)
  assert.deepEqual(tags,config.commands.find(c=>c.id==='tag').args[0].choices)
  const formatText=text=>format(entry.onSave,text,undefined,true)
  const apply=(text,fix)=>text.slice(0,fix.start)+fix.replacement+text.slice(fix.end)
  for(const [text,corrected] of [['🍵b','🍺b'],['x','🍵x'],['a🍵','a🍵b'],['abc','ac'],['a🍵c','a🍺b']]) {
    const [fix]=analyze(()=>[{corrected,title:'Fix',message:'Test'}],text)
    assert.equal(apply(text,fix),corrected)
    assert.ok(text.slice(fix.start,fix.end).isWellFormed())
  }
  assert.deepEqual(analyze(()=>[{corrected:'ok',title:'Fix',message:'Test'}],'ok'),[])
  assert.throws(()=>analyze(()=>[{corrected:'two\nlines',title:'Fix',message:'Test'}],'one'),/fix-line/)
  assert.throws(()=>transform(()=> 'two\nlines','test',[],true),/lines/)
  let count=0
  for (const pad of ['','  ','\t']) for (const marker of ['[]','[ ]','[x]','[X]','[х]','[Х]'])
    for(const gap of ['',' ','  ','\t']) for (const task of ['Call','Чай 🍵','東京','e\u0301']) {
      const input=pad+marker+gap+task+' +work @work'
      const mark=marker==='[]'||marker==='[ ]'?'[ ]':'[x]'
      const expected=pad+mark+' '+task+' +work @work'
      assert.equal(formatText(input),expected)
      const diagnostics=analyze(entry.checkLine,input)
      assert.equal(diagnostics.length,Number(input!==expected))
      if(diagnostics.length) assert.equal(apply(input,diagnostics[0]),expected)
      assert.deepEqual(analyze(entry.checkLine,expected),[])
      assert.equal(transform(entry.run1,transform(entry.run1,input,[],true),[],true),expected)
      assert.equal(transform(entry.run2,expected,['work'],true),expected)
      assert.equal(query(entry.suggestions,['@','#'],'hover',expected).items[0].label,'work')
      const rename='project +work\r\n'+expected
      assert.equal(preview(entry.symbolRole,config.symbols,'rename',{rename,to:'office'}),rename.replaceAll('+work','+office'))
      count++
    }
  assert.equal(count,288)
  const sample=read('projects.todo.txt').toString()+read('today.todo.txt').toString()
  const renamed=preview(entry.symbolRole,config.symbols,'rename',{rename:formatText(sample),to:'office'})
  assert.ok(renamed.includes('Отправить отчёт +office @work'))
  assert.ok(renamed.includes('Заметка о +work'))
  assert.equal(analyze(entry.checkLine,renamed).length,1)
}
async function testSuite() {
  const sources=['command.kk','command.json','cases.json','README.md','projects.todo.txt','today.todo.txt']
  for(const name of sources) fs.copyFileSync(path.join(source,name),path.join(tmp,name))
  const original=read('command.json')
  const config=JSON.parse(original)
  const expected=config.name+'-'+config.version+'.vsix'
  if(process.argv.includes('--packaged')) {
    await checkHost(fs.readFileSync(path.join(release,expected)))
    console.log('Packaged Todo Studio passed shared host checks and 288 combinations.')
    return
  }
  const version='0.10.1'
  const pin=JSON.parse(fs.readFileSync(path.join(root,'tools/sdk-pins.json')))[version]
  const sdk=await extractSdk(path.join(release,'koka-vscode-sdk-'+version+'.tgz'),tmp,pin,version)
  for(const changes of [{files:{}},{files:{language:'*'}},{files:{language:'plaintext',extension:'txt'}},
    {files:null},{onSave:'bad'},{assist:['@@']},{symbols:{languages:['plaintext']}},
    {diagnostics:{extensions:['.other']}}]) {
    write('command.json',JSON.stringify({...config,...changes}))
    assert.ok(cli(['--list'],false))
  }
  for(const arg of [{choices:[]},{choices:['a','a']},{choices:['']},{choices:['a'],default:'b'},{type:'int',choices:['a']}]) {
    const modified=JSON.parse(original)
    Object.assign(modified.commands[2].args[0],arg)
    write('command.json',JSON.stringify(modified))
    assert.ok(cli(['--list'],false))
  }
  write('command.json',original)
  const list=cli(['--list'])
  for(const part of ['format-line','check-line','symbol-role','suggestions','toggle','tag','task','help']) assert.ok(list.includes(part))
  assert.match(cli(['--command','tag','--arg','unknown','--selection','[ ] Call'],false),/work/)
  assert.match(cli(['--command','task','--arg','5','--selection','Call'],false),/от 0 до 3/)
  assert.equal(cli(['--command','task','--selection','Позвонить +work','--arg','1','--arg','false']),'[ ] Позвонить +work #high')
  assert.equal(cli(['--command','tag','--selection','[ ] Позвонить +work #high','--arg','phone']),'[ ] Позвонить +work #high @phone')
  assert.match(cli(['--test']),/34$/)
  const name=cli(['--pack'])
  assert.equal(name,expected)
  const bytes=read(name)
  await checkHost(bytes)
  const archive={}
  for(const rel of [...sources,...fs.readdirSync(sdk,{recursive:true}).sort().map(f=>'package/'+f)]) {
    if(fs.statSync(path.join(tmp,rel)).isFile()) archive['Todo-Studio/'+rel.replaceAll('\\','/')]=read(rel)
  }
  const zip=zipSync(archive,{mtime:new Date(2020,0,1)})
  if(process.argv.includes('--build')) {
    fs.writeFileSync(path.join(release,name),bytes)
    fs.writeFileSync(path.join(release,'Todo-Studio.zip'),zip)
  } else {
    assert.ok(bytes.equals(fs.readFileSync(path.join(release,name))))
    assert.ok(Buffer.from(zip).equals(fs.readFileSync(path.join(release,'Todo-Studio.zip'))))
  }
  console.log('Todo Studio passed: 34 examples, 288 combinations, shared buffers, edits, formatting, diagnostics, completions, navigation and disposal.')
}
try { await testSuite() } finally {fs.rmSync(tmp,{recursive:true,force:true})}
