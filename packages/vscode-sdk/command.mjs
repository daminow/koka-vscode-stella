import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {parseArgs} from 'node:util'
import {execFileSync} from 'node:child_process'
import {resolveCompiler} from '../../tools/compiler.mjs'
import {packVsix} from '../../tools/vsix.mjs'

const sdk = path.dirname(fileURLToPath(import.meta.url))
const read = name => fs.readFileSync(path.join(sdk,name))
const license = () => fs.existsSync(path.join(sdk,'Koka.txt')) ? read('Koka.txt') :
  fs.readFileSync(path.join(sdk,'../../apps/stella/licenses/Koka.txt'))
import {isDeepStrictEqual} from 'node:util'
import navigation from './symbols.cjs'
import assistance from './assist.cjs'
import diagnostics from './diagnostics.cjs'
import save from './save.cjs'
import selection from './selection.cjs'
import decoder from './arguments.cjs'
const {decode,argumentsFor}=decoder
const help = `node package/command.mjs --list
node package/command.mjs [--command ID] [--arg ЗНАЧЕНИЕ ...] (--line "Текст" | --empty | --selection "Выделение")
node package/command.mjs (--complete "Текст" | --hover "Текст") [--at N]
node package/command.mjs (--definition TEXT | --references TEXT [--include-declaration] | --rename TEXT --to NAME) [--row N] [--at N]
node package/command.mjs --check "Текст для проверки"
node package/command.mjs --document "Текст документа"
node package/command.mjs --test | --pack
Для отрицательного числа используй --arg=-5. Вместо --arg можно указать --args '[1,true]'.`
function json(name) {
  try {return JSON.parse(fs.readFileSync(name,'utf8'))}
  catch {throw Error('Проверь файл '+name+' и синтаксис JSON в текущей папке.')}
}
function checked(value, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Ожидается объект JSON.')
  for (const key of Object.keys(value)) if (!allowed.includes(key)) throw Error('Неизвестное поле '+key)
  return value
}
function title(value) {
  if (typeof value !== 'string' || !value.trim() || /[\x00-\x1f]/.test(value)) throw Error('Укажи название команды в title одной строкой.')
  return value
}
function unique(value,seen,field) {
  if (typeof value !== 'string' || !/^[a-z][a-z0-9]*(?:-[a-z][a-z0-9]*)*$/.test(value))
    throw Error(field+' — используй строчные латинские буквы и цифры, например check-title.')
  if (seen.has(value)) throw Error('Повторяется '+field+' '+value)
  seen.add(value)
}
function configuration(pack) {
  if (!pack && !fs.existsSync('command.json')) return {commands:[{id:'run',handler:'label',args:[]}]}
  const config = checked(json('command.json'),['publisher','name','version','title','commands','onSave','diagnostics','assist','symbols','files'])
  const {publisher,name,version} = config
  for (const id of [publisher,name]) {
    if (typeof id !== 'string' || !/^[a-z][a-z0-9-]{0,62}$/.test(id)) throw Error('Для name и publisher используй строчные латинские буквы, цифры и дефис. Начни с буквы.')
  }
  if (typeof version !== 'string' || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) throw Error('Укажи version, например 0.1.0.')
  const displayName=title(config.title)
  const files=config.files===undefined ? undefined : checked(config.files,['language','extension'])
  if (files && (typeof files.language!=='string' || !/^[a-zA-Z0-9][a-zA-Z0-9_+.-]*$/.test(files.language) ||
      (files.extension!==undefined && (typeof files.extension!=='string' || !/^(?:\.[a-z0-9][a-z0-9_-]*)+$/.test(files.extension)))))
    throw Error('В files укажи language и при необходимости extension, например .todo.txt.')
  function filter(field,setting) {
    if (config[field]===undefined) return undefined
    const allowed=['languages','extensions']
    if (field==='assist') allowed.push('triggers')
    if (field==='symbols') allowed.push('prefix','scope')
    const value=config[field]
    const options=value===true || (field==='onSave' && value==='lines') ? {} :
      field==='assist' && Array.isArray(value) ? {triggers:value} : checked(value,allowed)
    if (files && ('languages' in options || 'extensions' in options))
      throw Error('Используй общий files или отдельные фильтры для '+field+'.')
    const {triggers,prefix='',scope='document'}=options
    const languages=files?[files.language]:options.languages
    const extensions=files?(files.extension?[files.extension]:undefined):options.extensions
    function validate(list,pattern,key) {
      if (!Array.isArray(list) || !list.length || new Set(list).size!==list.length ||
          list.some(value=>typeof value!=='string' || !pattern.test(value)))
        throw Error('Проверь '+field+'.'+key+' — нужен непустой список без повторов и масок.')
    }
    validate(languages,/^[a-zA-Z0-9][a-zA-Z0-9_+.-]*$/,'languages')
    if (extensions!==undefined) validate(extensions,/^(?:\.[a-z0-9][a-z0-9_-]*)+$/,'extensions')
    const result={languages,extensions,setting:publisher+'.'+name+'.'+setting}
    if (field==='onSave' && value==='lines') result.lines=true
    if (field==='assist') {
      if (triggers!==undefined) {
        validate(triggers,/^[\p{P}\p{S}]$/u,'triggers')
        if (triggers.some(t=>t.length!==1 || t==='-' || t==='_'))
          throw Error('В assist.triggers нужны одиночные знаки, например @ или #.')
      }
      result.triggers=triggers ?? []
    }
    if (field==='symbols') {
      if (typeof prefix!=='string' || (prefix && (prefix.length!==1 || !/^[\p{P}\p{S}]$/u.test(prefix) || prefix==='-' || prefix==='_')))
        throw Error('symbols.prefix — один знак, например +, или пустая строка.')
      if (!['document','workspace'].includes(scope)) throw Error('symbols.scope — document или workspace.')
      if (scope==='workspace' && !extensions) throw Error('Для поиска по папке укажи symbols.extensions.')
      Object.assign(result,{prefix,scope})
    }
    return result
  }
  const rule=filter('onSave','formatOnSave')
  const lint=filter('diagnostics','diagnostics')
  const assist=filter('assist','assist')
  const symbols=filter('symbols','symbols')
  const legacy=config.commands===undefined && !rule && !lint && !assist && !symbols
  const list=legacy ? [{id:'run',title:displayName}] : config.commands===undefined ? [] : config.commands
  if (!Array.isArray(list) || (!list.length && !rule && !lint && !assist && !symbols)) throw Error('commands должен быть непустым массивом.')
  const ids=new Set()
  const commands=list.map(item=>{
    const {id,args=[],edit=false}=checked(item,['id','title','args','edit'])
    if (typeof edit !== 'boolean' && edit!=='lines') throw Error('Для edit укажи true, false или "lines".')
    unique(id,ids,'id')
    if (['prefix','infix','infixl','infixr','module','import','pub','fun','fn','if','then','else','match','val','var','type','return'].includes(id))
      throw Error(id+' — служебное слово Koka. Измени id и имя функции, например на add-tag.')
    if (!Array.isArray(args)) throw Error(id+': args должен быть массивом.')
    let optional=false
    const names=new Set()
    const params=args.map(param=>{
      const spec=checked(param,['name','type','prompt','default','min','max','choices'])
      unique(spec.name,names,'name')
      const type=spec.type===undefined?'string':spec.type
      if (!['string','int','bool'].includes(type)) throw Error(spec.name+' — выбери string, int или bool.')
      for (const bound of ['min','max']) {
        if (!Object.hasOwn(spec,bound)) continue
        if (type!=='int') throw Error('min и max доступны только для int.')
        decode({type,name:spec.name+'.'+bound},spec[bound])
      }
      if (spec.min>spec.max) throw Error(spec.name+' — min больше max.')
      if (spec.choices!==undefined && (type!=='string' || !Array.isArray(spec.choices) ||
          !spec.choices.length || new Set(spec.choices).size!==spec.choices.length ||
          spec.choices.some(v=>typeof v!=='string' || !v.trim() || /[\r\n\0]/.test(v))))
        throw Error(spec.name+' — choices должен быть непустым списком разных строк для string.')
      if (spec.prompt!==undefined) title(spec.prompt)
      if (Object.hasOwn(spec,'default')) {
        optional=true
        decode({...spec,type},spec.default)
      } else if (optional) throw Error('Поставь обязательный аргумент '+spec.name+' перед необязательными.')
      return {...spec,type}
    })
    return {id,edit,files:edit?files:undefined,title:title(item.title),handler:legacy?'label':id,args:params}
  })
  const contributes={commands:commands.map(({id,title})=>({command:publisher+'.'+name+'.'+id,title}))}
  const meta={publisher,name,version,displayName,description:displayName,main:'./extension.cjs',
    engines:{vscode:'^1.110.1'},contributes}
  if (rule || lint || assist || symbols) {
    const hooks=[rule,lint,assist,symbols].filter(Boolean)
    meta.activationEvents=[...new Set(hooks.flatMap(h=>h.languages))].map(id=>'onLanguage:'+id)
    contributes.configuration={title:displayName,properties:{}}
    for (const hook of hooks) contributes.configuration.properties[hook.setting]={
      type:'boolean',default:true,scope:'resource',description:hook===symbols?'Enable definitions, references and rename.':hook===assist?'Show word completions and hover descriptions.':hook===lint?
        'Show diagnostics and quick fixes while typing.':'Format matching files on save.'
    }
    if (!commands.length) delete contributes.commands
  }
  return {commands,meta,rule,lint,assist,symbols}
}
function signature(cmd) {
  return (cmd.edit?'[--selection] ':'')+cmd.id+'('+cmd.args.map(s=>s.name+': '+(s.choices?s.choices.join('|'):s.type)+(Object.hasOwn(s,'default')?' = '+JSON.stringify(s.default):'')).join(', ')+')'
}
function entrySource(commands,rule,lint,assist,symbols) {
  // Interpolate only validated function identifiers. Values arrive at runtime.
  const imports = (symbols?'import vscode/symbols\n':'')+(assist?'import vscode/assist\n':'')+(lint?'import vscode/diagnostics\n':'')+(commands.every(c=>c.edit) ? '' : 'import vscode/editor\nimport vscode/bridge\n')
  return 'module entry\nimport command\n'+imports+'import std/num/int32\n'+commands.map((cmd,i)=>{
    const params=cmd.args.map((a,j)=>', arg'+j+' : '+(a.type==='int'?'int32':a.type)).join('')
    const call=cmd.args.map((a,j)=>'arg'+j+(a.type==='int'?'.int':'')).join(', ')
    if (cmd.edit) return `
pub fun run${i}(text : string${params}) : string
  command/${cmd.handler}(text${call?', '+call:''})
`
    return `
pub fun run${i}(host : editor-host, cancellation : signal, resolve : (string) -> ioc (),
            reject : (host-error) -> ioc ()${params}) : ioc ()
  run-label(host, cancellation, fn() { command/${cmd.handler}(${call}) }, resolve, reject)
`
  }).join('')+(rule?`
pub fun onSave(text : string) : string
  command/${rule.lines?'format-line':'format-document'}(text)
`:'')+(lint?`
pub fun checkLine(line : string) : vector<issue>
  command/check-line(line).vector
`:'')+(assist?`
pub fun suggestions(before : string, trigger : string) : vector<suggestion>
  command/suggestions(before,trigger).vector
`:'')+(symbols?`
pub fun symbolRole(before : string, name : string, after : string) : role
  command/symbol-role(before,name,after)
`:'')
}
function pack(dir,meta,commands,rule,lint,assist,symbols) {
  const entries = {'commands.json':Buffer.from(JSON.stringify(commands)),'arguments.cjs':read('arguments.cjs'),'selection.cjs':read('selection.cjs'),
    'extension.cjs':read('command-host.cjs'),'host.cjs':read('host.cjs'),
    'language-session.cjs':read('language-session.cjs'),'ThirdPartyNotices.txt':license(),
    'README.md':fs.existsSync('README.md') ? fs.readFileSync('README.md') : Buffer.from('# '+meta.displayName+'\n')}
  if (symbols) {
    entries['symbols.cjs']=read('symbols.cjs')
    entries['symbols.json']=Buffer.from(JSON.stringify(symbols))
  }
  if (assist) {
    entries['assist.cjs']=read('assist.cjs')
    entries['assist.json']=Buffer.from(JSON.stringify(assist))
  }
  if (lint) {
    entries['diagnostics.cjs']=read('diagnostics.cjs')
    entries['diagnostics.json']=Buffer.from(JSON.stringify(lint))
  }
  if (rule) {
    entries['save.cjs']=read('save.cjs')
    entries['save.json']=Buffer.from(JSON.stringify(rule))
  }
  for (const name of fs.readdirSync(dir).sort()) {
    if (name.endsWith('.mjs')) entries['runtime/'+name] = fs.readFileSync(path.join(dir,name))
  }
  if (!entries['runtime/entry.mjs']) throw Error('Нет скомпилированного модуля entry.mjs.')
  const out = meta.name+'-'+meta.version+'.vsix'
  packVsix(out,meta,entries)
  console.log(out)
}
async function main() {
  const {values} = parseArgs({options:{
    definition:{type:'string'},references:{type:'string'},rename:{type:'string'},to:{type:'string'},
    row:{type:'string'},'include-declaration':{type:'boolean'},complete:{type:'string'},hover:{type:'string'},at:{type:'string'},check:{type:'string'},document:{type:'string'},selection:{type:'string'},line:{type:'string'},empty:{type:'boolean'},test:{type:'boolean'},pack:{type:'boolean'},
    command:{type:'string'},arg:{type:'string',multiple:true},args:{type:'string'},list:{type:'boolean'},help:{type:'boolean',short:'h'}}})
  if (values.help || !Object.keys(values).length) return console.log(help)
  if ((values.pack || values.test || values.list) && Object.keys(values).length!==1) throw Error(help)
  const {commands,meta,rule,lint,assist,symbols}=configuration(values.pack)
  if (values.list) {
    if (symbols) console.log('[--definition, --references, --rename] symbol-role — '+symbols.scope+' '+symbols.languages.join(', ')+(symbols.extensions?' '+symbols.extensions.join(', '):''))
    if (assist) console.log('[--complete, --hover] suggestions — '+assist.languages.join(', ')+(assist.extensions?' '+assist.extensions.join(', '):'')+' '+assist.triggers.join(' '))
    if (lint) console.log('[--check] check-line — '+lint.languages.join(', ')+(lint.extensions?' '+lint.extensions.join(', '):''))
    if (rule) console.log('[--document] '+(rule.lines?'format-line':'format-document')+' — '+rule.languages.join(', ')+(rule.extensions?' '+rule.extensions.join(', '):''))
    return commands.forEach(cmd=>console.log(signature(cmd)+' — '+(cmd.title || 'label')))
  }
  if (!fs.existsSync('command.kk')) throw Error('Открой папку с command.kk и запусти команду из неё.')
  if (values.args!==undefined && values.arg) throw Error('Выбери --args или --arg.')
  let raw=values.arg
  if (values.args!==undefined) {
    try {raw=JSON.parse(values.args)} catch {throw Error('Для --args нужен массив JSON.')}
  }
  if (values.document!==undefined && Object.keys(values).length!==1)
    throw Error('Для --document не нужны другие параметры.')
  if (values.check!==undefined && Object.keys(values).length!==1)
    throw Error('Для --check не нужны другие параметры.')
  const operations=['definition','references','rename']
  const action=operations.find(key=>values[key]!==undefined)
  const symbolOptions=['row','to','include-declaration']
  let symbolCase
  if (action) {
    if (Object.keys(values).some(key=>![action,'at',...symbolOptions].includes(key)))
      throw Error('Выбери один режим поиска символов.')
    symbolCase={[action]:values[action]}
    for (const key of ['row','at']) if (values[key]!==undefined) {
      if (!/^(0|[1-9]\d*)$/.test(values[key])) throw Error('Проверь --'+key+'.')
      symbolCase[key]=Number(values[key])
    }
    if (values.to!==undefined) symbolCase.to=values.to
    if (values['include-declaration']) symbolCase.includeDeclaration=true
  } else if (symbolOptions.some(key=>values[key]!==undefined)) throw Error('Укажи --definition, --references или --rename.')
  const mode=values.complete!==undefined?'complete':values.hover!==undefined?'hover':undefined
  if (!action && values.at!==undefined && (!mode || !/^(0|[1-9]\d*)$/.test(values.at)))
    throw Error('--at требует целую позицию вместе с --complete или --hover.')
  if (mode && Object.keys(values).some(key=>key!==mode && key!=='at'))
    throw Error('Выбери --complete или --hover и при необходимости --at.')
  const cases=values.test ? json('cases.json') : values.pack ? [] :
    action ? [symbolCase] :
    mode ? [{[mode]:values[mode],at:values.at===undefined?undefined:Number(values.at)}] :
    values.check!==undefined ? [{check:values.check}] :
    values.document!==undefined ? [{document:values.document}] :
    [{command:values.command,selection:values.selection,line:values.line,empty:values.empty,args:raw}]
  if (!Array.isArray(cases) || (values.test && !cases.length)) throw Error('В cases.json нужен непустой массив проверок.')
  const requests=cases.map((row,n)=>{
    try {
      const operation=operations.find(key=>row?.[key]!==undefined)
      if (operation) {
        const keys=[operation,'at','row','expect']
        if (operation==='rename') keys.push('to')
        if (operation==='references') keys.push('includeDeclaration')
        checked(row,keys)
        if (!symbols) throw Error('Добавь symbols в command.json.')
        if (typeof row[operation]!=='string') throw Error('Укажи текст документа.')
        if (operation==='rename' && typeof row.to!=='string') throw Error('Укажи новое имя в to (--to).')
        if (row.includeDeclaration!==undefined && typeof row.includeDeclaration!=='boolean') throw Error('includeDeclaration — true или false.')
        if (values.test && row.expect===undefined) throw Error('Укажи expect.')
        return {row,operation}
      }
      if (row?.complete!==undefined || row?.hover!==undefined) {
        const kind=row.complete!==undefined?'complete':'hover'
        checked(row,[kind,'at','expect'])
        if (!assist) throw Error('Добавь assist в command.json для --complete и --hover.')
        const line=row[kind]
        assistance.validate(line,row.at===undefined?line?.length:row.at)
        if (values.test && (kind==='complete' ? !Array.isArray(row.expect) || !row.expect.every(x=>typeof x==='string') :
            row.expect!==null && typeof row.expect!=='string'))
          throw Error('Для complete укажи в expect список слов, для hover — строку или null.')
        return {row,kind}
      }
      if (row?.check!==undefined) {
        checked(row,['check','expect'])
        if (!lint) throw Error('Добавь diagnostics в command.json для --check.')
        if (typeof row.check!=='string' || (values.test && !Array.isArray(row.expect)))
          throw Error('check должен быть строкой, expect — массивом диагностик.')
        return {row,index:-2}
      }
      if (row?.document!==undefined) {
        checked(row,['document','expect'])
        if (!rule) throw Error('Добавь onSave в command.json для --document.')
        if (typeof row.document!=='string' || (values.test && typeof row.expect!=='string'))
          throw Error('document и expect должны быть строками.')
        return {row,index:-1}
      }
      checked(row,['line','empty','selection','expect','command','args'])
      if (values.test && typeof row.expect!=='string') throw Error('Укажи ожидаемую строку в expect.')
      const index=row.command===undefined && commands.length===1 ? 0 : commands.findIndex(c=>c.id===row.command)
      if (!commands.length) throw Error([symbols && 'Для symbols используй --definition, --references или --rename.',assist && 'Для assist используй --complete или --hover.',lint && 'Для diagnostics используй --check.',rule && 'Для onSave используй --document.'].filter(Boolean).join(' '))
      if (index<0) throw Error('Выбери команду: '+commands.map(signature).join(', '))
      if (commands[index].edit) {
        if (typeof row.selection!=='string' || !row.selection || row.line!==undefined || row.empty!==undefined)
          throw Error('Для редактирования нужен непустой текст в selection (--selection).')
        selection.checkSize(row.selection.length)
      } else if (row.selection!==undefined || (row.empty===true ? row.line!==undefined : row.empty!==undefined || typeof row.line!=='string' || /[\r\n]/.test(row.line)))
        throw Error('Задай одну строку line (--line) или empty со значением true (--empty).')
      const args=argumentsFor(commands[index],row.args===undefined?[]:row.args,!!values.arg)
      return {row,index,args}
    } catch (error) {throw Error((values.test?'Проверка '+(n+1)+'. ':'')+error.message)}
  })
  const compiler=resolveCompiler()
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'koka-command-'))
  try {
    const out=path.join(tmp,'out')
    fs.copyFileSync('command.kk',path.join(tmp,'command.kk'))
    fs.writeFileSync(path.join(tmp,'entry.kk'),entrySource(commands,rule,lint,assist,symbols))
    try {
      execFileSync(compiler,['--target=jsnode','-j1','-v0','-O2','--library','--include='+tmp,'--include='+sdk,
        '--outputdir='+out,path.join(tmp,'entry.kk')],{cwd:tmp,stdio:'inherit',timeout:90000})
    } catch (error) {
      if (!error.status) throw error
      throw Error('Проверь module command и сигнатуры в command.kk:\n'+(symbols?'import vscode/symbols\npub fun symbol-role(before : string, name : string, after : string) : role\n':'')+(assist?'import vscode/assist\npub fun suggestions(before : string, trigger : string) : list<suggestion>\n':'')+(lint?'import vscode/diagnostics\npub fun check-line(line : string) : list<issue>\n':'')+(rule?'pub fun '+(rule.lines?'format-line':'format-document')+'(text : string) : string\n':'')+commands.map(cmd=>
        'pub fun '+cmd.handler+'('+(cmd.edit?['text : string']:[]).concat(cmd.args.map((a,i)=>'arg'+i+' : '+a.type)).join(', ')+') : '+(cmd.edit?'':'vscode ')+'string').join('\n'))
    }
    if (values.pack) return pack(out,meta,commands,rule,lint,assist,symbols)
    const entry=await import(pathToFileURL(path.join(out,'entry.mjs')))
    const {default:{runKoka}}=await import(pathToFileURL(path.join(sdk,'host.cjs')))
    for (const [n,{row,index,args,kind,operation}] of requests.entries()) {
      let answer
      if (operation) {
        try { answer=navigation.preview(entry.symbolRole,symbols,operation,row) }
        catch (error) { throw Error((values.test?'Проверка '+(n+1)+'. ':'')+error.message) }
      } else if (kind) {
        try {
          const result=assistance.query(entry.suggestions,assist.triggers,kind,row[kind],row.at)
          answer=kind==='complete' ? result?.items.map(item=>item.label) ?? [] : result?.items[0].description ?? null
        } catch (error) { throw Error((values.test?'Проверка '+(n+1)+'. ':'')+error.message) }
      } else if (index===-2) {
        try { answer=diagnostics.analyze(entry.checkLine,row.check) }
        catch (error) { throw Error((values.test?'Проверка '+(n+1)+'. ':'')+error.message) }
      } else if (index===-1) {
        try { answer=save.format(entry.onSave,row.document,undefined,rule.lines) }
        catch (error) { throw Error((values.test?'Проверка '+(n+1)+'. ':'')+error.message) }
      } else if (commands[index].edit) answer=selection.transform(entry['run'+index],row.selection,args,commands[index].edit==='lines')
      else {
        const doc=row.empty ? undefined : Object.freeze({name:'sample.txt',uri:'file:///sample.txt',firstLine:row.line,version:1})
        const lines=[]
        const host={activeDocument:()=>doc,writeLine:text=>{lines.push(text)}}
        answer=await runKoka((signal,resolve,reject)=>{entry['run'+index](host,signal,resolve,reject,...args)})
        if (lines.length!==1 || lines[0]!==answer || typeof answer!=='string') throw Error('Верни одну строку. Вывод выполнится автоматически.')
      }
      if (!values.test) console.log((operation && operation!=='rename') || kind || index===-2?JSON.stringify(answer,null,2):answer)
      else if (!isDeepStrictEqual(answer,row.expect)) throw Error('Проверка '+(n+1)+' ('+(operation?operation:kind?kind:index===-2?'check-line':commands[index]?.id ?? (rule?.lines?'format-line':'format-document'))+'). Ожидалось '+JSON.stringify(row.expect)+', получено '+JSON.stringify(answer))
    }
    if (values.test) console.log('Пройдено проверок — '+cases.length)
  } finally {fs.rmSync(tmp,{recursive:true,force:true})}
}
main().catch(error=>{console.error(error.message);process.exitCode=1})
