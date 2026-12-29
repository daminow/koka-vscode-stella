import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {pathToFileURL} from 'node:url'

const point = (line,character) => ({line,character})
class Range {
  constructor(line,start,last,end) {
    this.start=point(line,start)
    this.end=point(last,end)
  }
  get isEmpty(){return this.isEqual({start:this.end,end:this.end})}
  isEqual(other){return ['start','end'].every(k=>this[k].line===other[k].line && this[k].character===other[k].character)}
  intersection(other) {
    const earlier=(a,b)=>a.line<b.line || (a.line===b.line && a.character<b.character)
    return earlier(this.end,other.start)||earlier(other.end,this.start)?undefined:this
  }
}

function localUri(fsPath) {
  const url=pathToFileURL(fsPath)
  return {fsPath,scheme:'file',path:url.pathname,toString:()=>url.href}
}

function document(uri,text) {
  return {
    uri,text,languageId:'plaintext',version:1,isDirty:false,isClosed:false,isUntitled:false,eol:1,
    get lineCount(){return this.text.split('\n').length},
    lineAt(n) {
      const text=this.text.split('\n')[n]
      return {text,range:new Range(n,0,n,text.length)}
    },
    offsetAt({line,character}) {
      assert.ok(character>=0 && character<=this.lineAt(line).text.length)
      return this.text.split('\n').slice(0,line).reduce((n,s)=>n+s.length+1,character)
    },
    positionAt(offset) {
      const lines=this.text.slice(0,offset).split('\n')
      return point(lines.length-1,lines.at(-1).length)
    },
    getText(range){return range?this.text.slice(this.offsetAt(range.start),this.offsetAt(range.end)):this.text}
  }
}

// Test all hooks in one extension host. Every accepted edit changes the same
// unsaved buffer and raises a change event, regardless of which hook made it.
export async function checkSuiteHost(api,extension,pkg,tmp) {
  const base=path.join(tmp,'Checklist integration')
  fs.mkdirSync(base)
  const folder={uri:localUri(base)}
  const tasks=localUri(path.join(base,'tasks.todo.txt'))
  const projects=localUri(path.join(base,'projects.todo.txt'))
  fs.writeFileSync(tasks.fsPath,'[ ] Disk +old')
  fs.writeFileSync(projects.fsPath,'project +work')
  const doc=document(tasks,'[]Call +work\n[]Plan @wo')
  doc.isDirty=true
  const documents=[doc], warnings=[], output=[]
  const reports=new Map(),commands=new Map(),providers=new Map(),listeners=new Map()
  function register(map,key,value) {
    assert.ok(!map.has(key),'Duplicate registration: '+String(key))
    map.set(key,value)
    return {dispose:()=>assert.ok(map.delete(key))}
  }
  const listen=event=>fn=>register(listeners,Symbol(event),fn)
  function emit(event,arg) {
    for(const [key,fn] of [...listeners]) if(key.description===event) fn(arg)
  }
  function change(target,edits) {
    if(!edits.length) return
    const changes=edits.map(({range,newText})=>({
      start:target.offsetAt(range.start),end:target.offsetAt(range.end),newText
    })).sort((a,b)=>b.start-a.start)
    let text=target.text,limit=text.length
    for(const {start,end,newText} of changes) {
      assert.ok(start<=end && end<=limit)
      text=text.slice(0,start)+newText+text.slice(end)
      limit=start
    }
    target.text=text
    target.version++
    target.isDirty=true
    emit('change',{document:target,contentChanges:edits})
  }
  function apply(edit) {
    for(const [uri,edits] of edit.entries) {
      const target=documents.find(d=>d.uri.toString()===uri.toString())
      assert.ok(target)
      change(target,edits)
    }
    return true
  }
  const editor={document:doc,selections:[],async edit(build,options){
    assert.deepEqual(options,{undoStopBefore:true,undoStopAfter:true})
    const edits=[]
    build({replace:(range,newText)=>edits.push({range,newText})})
    change(doc,edits)
    return true
  }}
  const provider=name=>(selector,value)=>{
    assert.deepEqual(selector,[{scheme:'file',language:'plaintext'}])
    return register(providers,name,value)
  }
  Object.assign(api,{
    Range, EndOfLine:{LF:1,CRLF:2},DiagnosticSeverity:{Error:0},CodeActionKind:{QuickFix:{value:'quickfix'}},
    CompletionItemKind:{Keyword:13},
    CompletionItem:class {constructor(label,kind){Object.assign(this,{label,kind})}},
    CodeAction:class {constructor(title,kind){Object.assign(this,{title,kind})}},
    Diagnostic:class {constructor(range,message,severity){Object.assign(this,{range,message,severity})}},
    MarkdownString:class {value='';appendText(s){this.value+=s;return this}},
    Hover:class {constructor(contents,range){Object.assign(this,{contents,range})}},
    Location:class {constructor(uri,range){Object.assign(this,{uri,range})}},
    RelativePattern:class {constructor(folder,pattern){Object.assign(this,{folder,pattern})}},
    TextEdit:{replace:(range,newText)=>({range,newText})},
    WorkspaceEdit:class {
      entries=new Map()
      replace(uri,range,newText) {
        if(!this.entries.has(uri)) this.entries.set(uri,[])
        this.entries.get(uri).push({range,newText})
      }
    },
    CancellationTokenSource:class {token={};cancel(){this.token.isCancellationRequested=true};dispose(){}},
    commands:{registerCommand:(id,fn)=>register(commands,id,fn)},
    window:{
      activeTextEditor:editor,
      onDidChangeActiveTextEditor:listen('active'),onDidChangeTextEditorSelection:listen('select'),
      showWarningMessage:m=>warnings.push(m),showInputBox:async()=>undefined,showQuickPick:async()=>undefined,
      createOutputChannel:()=>({appendLine:s=>output.push(s),show(){},dispose(){}})
    },
    workspace:{
      textDocuments:documents,getConfiguration:()=>({get:(_key,fallback)=>fallback}),
      getWorkspaceFolder:()=>folder,findFiles:async()=>[tasks,projects],
      fs:{stat:uri=>fs.promises.stat(uri.fsPath)},
      async openTextDocument(uri) {
        assert.equal(uri.fsPath,projects.fsPath)
        const opened=document(uri,fs.readFileSync(uri.fsPath,'utf8'))
        documents.push(opened)
        emit('open',opened)
        return opened
      },
      applyEdit:async edit=>apply(edit),
      onDidOpenTextDocument:listen('open'),onDidChangeTextDocument:listen('change'),
      onDidCloseTextDocument:listen('close'),onDidChangeConfiguration:listen('settings'),
      onWillSaveTextDocument:listen('save')
    },
    languages:{
      registerDefinitionProvider:provider('definition'),registerReferenceProvider:provider('references'),
      registerRenameProvider:provider('rename'),registerCodeActionsProvider:provider('actions'),
      registerCompletionItemProvider:provider('complete'),registerHoverProvider:provider('hover'),
      createDiagnosticCollection:()=>({
        set:(uri,items)=>reports.set(uri,items),delete:uri=>reports.delete(uri),dispose:()=>reports.clear()
      })
    }
  })
  const context={subscriptions:[]}
  const run=(name,...args)=>commands.get(pkg.publisher+'.'+pkg.name+'.'+name)(...args)
  const token={isCancellationRequested:false},cancelled={isCancellationRequested:true}
  async function save() {
    const promises=[]
    emit('save',{document:doc,reason:1,waitUntil:p=>promises.push(p)})
    assert.equal(promises.length,1)
    const edits=await promises[0]
    change(doc,edits)
    return edits
  }
  await extension.activate(context)
  assert.equal(context.subscriptions.length,1)
  try {
    assert.equal(providers.size,6)
    const help=await run('help')
    assert.ok(help.trim())
    assert.deepEqual(output,[help])

    await delay(180)
    const diagnostics=reports.get(tasks)
    assert.ok(diagnostics?.length>=2)
    const actionAt=line=>providers.get('actions').provideCodeActions(doc,new Range(line,1,line,1),{diagnostics},token)[0].command
    const fix=actionAt(0),stale=actionAt(1)
    const execute=action=>commands.get(action.command)(...action.arguments)
    assert.equal(await execute(fix),true)
    assert.equal(doc.text,'[ ] Call +work\n[]Plan @wo')
    assert.equal(await execute(stale),false)
    assert.equal(reports.has(tasks),false)
    assert.ok((await save()).length)
    assert.equal(doc.text,'[ ] Call +work\n[ ] Plan @wo')
    assert.deepEqual(await save(),[])

    const complete=providers.get('complete').provideCompletionItems
    const atEnd=point(1,doc.lineAt(1).text.length)
    assert.equal(await complete(doc,atEnd,cancelled),undefined)
    const choice=(await complete(doc,atEnd,token)).find(i=>i.label==='work')
    change(doc,[{range:choice.range,newText:choice.insertText}])
    assert.equal(doc.lineAt(1).text,'[ ] Plan @work')
    const hover=await providers.get('hover').provideHover(doc,atEnd,token)
    assert.equal(hover.contents.value,choice.documentation)
    assert.equal(hover.contents.isTrusted,false)
    assert.equal(doc.getText(hover.range),'@work')

    editor.selections=[doc.lineAt(0).range]
    assert.equal(await run('tag'),false)
    await assert.rejects(run('tag','custom'),{code:'INVALID_COMMAND_ARGUMENTS'})
    api.window.showQuickPick=async choices=>{
      assert.deepEqual(choices,['work','home','phone','waiting'])
      return 'work'
    }
    assert.equal(await run('tag'),true)
    assert.equal(doc.lineAt(0).text,'[ ] Call +work @work')
    editor.selections=[doc.lineAt(0).range,doc.lineAt(1).range]
    assert.equal(await run('toggle'),true)
    assert.equal(doc.text,'[x] Call +work @work\n[x] Plan @work')

    const pos=point(0,doc.lineAt(0).text.indexOf('+work')+1)
    const definition=providers.get('definition').provideDefinition
    assert.equal(await definition(doc,pos,cancelled),undefined)
    const target=await definition(doc,pos,token)
    assert.equal(target.uri.toString(),projects.toString())
    const declarations=documents.find(d=>d.uri===projects)
    assert.equal(declarations.getText(target.range),'work')
    const refs=providers.get('references').provideReferences
    const found=await refs(declarations,target.range.start,{includeDeclaration:false},token)
    assert.equal(found.length,1)
    assert.equal(found[0].uri.toString(),tasks.toString())
    assert.equal(doc.getText(found[0].range),'work')
    const rename=providers.get('rename')
    assert.equal((await rename.prepareRename(doc,pos,token)).placeholder,'work')
    const edits=await rename.provideRenameEdits(doc,pos,'office',token)
    assert.equal(edits.entries.size,2)
    assert.equal(declarations.text,'project +work')
    assert.equal(apply(edits),true)
    assert.equal(declarations.text,'project +office')
    assert.equal(doc.text,'[x] Call +office @work\n[x] Plan @work')
    assert.equal(fs.readFileSync(tasks.fsPath,'utf8'),'[ ] Disk +old')
    assert.equal(fs.readFileSync(projects.fsPath,'utf8'),'project +work')
    assert.deepEqual(await save(),[])
    await delay(180)
    assert.equal(reports.get(tasks)?.length??0,0)
    assert.deepEqual(warnings,[])
    const messages=[]
    api.window.showInformationMessage=m=>messages.push(m)
    const previous=doc.text
    doc.languageId='markdown'
    assert.equal(await run('toggle'),false)
    doc.languageId='plaintext'
    const originalUri=doc.uri
    doc.uri=localUri(path.join(base,'unrelated.txt'))
    assert.equal(await run('toggle'),false)
    doc.uri=originalUri
    assert.equal(messages.length,2)
    assert.equal(doc.text,previous)
    api.window.showQuickPick=async()=>{emit('select',{textEditor:editor});return 'home'}
    editor.selections=[doc.lineAt(0).range]
    await assert.rejects(run('tag'),{code:'STALE_SELECTION'})
    assert.equal(doc.text,previous)
    change(doc,[{range:new Range(0,0,1,doc.lineAt(1).text.length),newText:'Buy tea +office\n  Call +office'}])
    editor.selections=[new Range(0,0,1,doc.lineAt(1).text.length)]
    api.window.showInputBox=async options=>{
      assert.match(options.validateInput('4'),/от 0 до 3/)
      assert.equal(options.validateInput('1'),undefined)
      return '1'
    }
    api.window.showQuickPick=async choices=>{
      assert.deepEqual(choices,['false','true'])
      return 'true'
    }
    assert.equal(await run('task'),true)
    assert.equal(doc.text,'[x] Buy tea +office #high\n  [x] Call +office #high')
    assert.deepEqual(await save(),[])
    assert.equal((await refs(declarations,point(0,10),{includeDeclaration:false},token)).length,2)
    assert.deepEqual(warnings,[])
  } finally {
    context.subscriptions[0].dispose()
  }
  assert.equal(commands.size+providers.size+listeners.size+reports.size,0)
}
