'use strict';

const identifier = /^[\p{L}_][\p{L}\p{M}\p{N}_-]*$/u;
const maxText = 131072;
const maxFiles = 128;
const maxTotal = 1048576;

function scan(run,prefix,text) {
  if (typeof text!=='string' || text.length>maxText || !text.isWellFormed() || text.includes('\0'))
    throw new Error('Для поиска нужен текст до 131072 единиц UTF-16.');
  const rows=[];
  let offset=0;
  for (const [line,part] of text.split(/(?<=\n)|(?<=\r)(?!\n)/).entries()) {
    const source=part.replace(/[\r\n]+$/,'');
    if (source.length>16384) throw new Error('Слишком длинная строка для поиска символов.');
    for (const token of source.matchAll(/[\p{L}\p{M}\p{N}_-]+/gu)) {
      const name=token[0], start=token.index, end=start+name.length;
      const left=start-prefix.length;
      if (left<0 || !source.startsWith(prefix,left) || !identifier.test(name)) continue;
      const before=source.slice(0,left);
      if (prefix && (before.endsWith(prefix) || /[\p{L}\p{M}\p{N}_-]$/u.test(before))) continue;
      const role=run(before,name,source.slice(end));
      if (role==='skip') continue;
      if (role!=='definition' && role!=='reference') throw new Error('Проверь результат symbol-role.');
      rows.push({name,role,line,start,end,offset:offset+start});
      if (rows.length>5000) throw new Error('Слишком много символов в документе.');
    }
    offset+=part.length;
  }
  return rows;
}

function locate(rows,line,at,prefix) {
  return rows.find(r=>r.line===line && r.start-prefix.length<=at && at<=r.end);
}
function resolve(files,target,mode,include) {
  const matches=[];
  for (const file of files) for (const row of file.rows)
    if (row.name===target.name) matches.push({file,row});
  const declarations=matches.filter(({row})=>row.role==='definition');
  if (mode==='definition') return declarations.length===1 ? declarations : [];
  if (mode==='references') return include?matches:matches.filter(({row})=>row.role==='reference');
  if (declarations.length!==1)
    throw new Error(declarations.length?'Найдено несколько определений.':'Не найдено определение символа.');
  return matches;
}

function replace(text,rows,to) {
  const pieces=[];
  let last=0;
  for (const row of rows) {
    pieces.push(text.slice(last,row.offset),to);
    last=row.offset+row.name.length;
  }
  return pieces.join('')+text.slice(last);
}

// Reclassify the proposed text. Reject captures and names that change syntax.
function plan(run,prefix,files,target,to) {
  if (!target) throw new Error('Установи курсор на символ.');
  if (typeof to!=='string' || to.length>128 || !identifier.test(to))
    throw new Error('Новое имя без префикса должно начинаться с буквы или _, до 128 единиц UTF-16.');
  const changes=resolve(files,target,'rename');
  if (target.name===to) return [];
  if (changes.length>5000) throw new Error('Слишком много замен.');
  for (const file of files) {
    if (file.rows.some(r=>r.name===to)) throw new Error('Новое имя уже используется.');
    const hits=file.rows.filter(r=>r.name===target.name);
    if (!hits.length) continue;
    const updated=scan(run,prefix,replace(file.text,hits,to));
    let delta=0;
    for (const [i,row] of file.rows.entries()) {
      const next=updated[i], name=row.name===target.name?to:row.name;
      if (!next || next.offset!==row.offset+delta || next.name!==name || next.role!==row.role)
        throw new Error('Новое имя меняет смысл документа.');
      delta+=name.length-row.name.length;
    }
    if (updated.length!==file.rows.length) throw new Error('Изменился набор символов.');
  }
  return changes;
}

function preview(run,rule,mode,row) {
  const text=row[mode], rows=scan(run,rule.prefix,text);
  const line=row.row===undefined?0:row.row;
  const source=text.split(/\r\n|\r|\n/)[line];
  const at=row.at===undefined?source?.length:row.at;
  if (!Number.isInteger(line) || source===undefined || !Number.isInteger(at) || at<0 ||
      at>source.length || !source.slice(0,at).isWellFormed()) throw new Error('Проверь позицию row и at в UTF-16.');
  const target=locate(rows,line,at,rule.prefix);
  const files=[{rows,text}];
  if (mode==='rename') return replace(text,plan(run,rule.prefix,files,target,row.to).map(m=>m.row),row.to);
  const results=target?resolve(files,target,mode,row.includeDeclaration):[];
  const locations=results.map(({row:{line,start,end}})=>({line,start,end}));
  return mode==='definition'?locations[0]??null:locations;
}

function install(api,owner,rule,run) {
  const {workspace:ws,languages}=api;
  const selector=rule.languages.map(language=>({language,scheme:'file'}));
  const prepared=new WeakMap();
  const range=r=>new api.Range(r.line,r.start,r.line,r.end);
  const allowed=uri=>uri.scheme==='file' && (!rule.extensions ||
    rule.extensions.some(ext=>uri.path.toLowerCase().endsWith(ext))) &&
    ws.getConfiguration(undefined,uri).get(rule.setting,true)===true;
  const matches=doc=>!doc.isClosed && rule.languages.includes(doc.languageId) && allowed(doc.uri);
  const folderKey=uri=>ws.getWorkspaceFolder(uri)?.uri.toString();
  function snapshot(doc) {
    if (doc.offsetAt(doc.lineAt(doc.lineCount-1).range.end)>maxText) throw new Error('Файл слишком большой.');
    const version=doc.version, text=doc.getText();
    return {doc,version,text,rows:scan(run,rule.prefix,text)};
  }
  async function inventory(folder,token) {
    const uris=new Map();
    function add(uri) {
      if (allowed(uri) && folderKey(uri)===folder.uri.toString()) uris.set(uri.toString(),uri);
      if (uris.size>maxFiles) throw new Error('В папке больше 128 подходящих файлов.');
    }
    for (const ext of rule.extensions) {
      const suffix=ext.replace(/[a-z]/g,c=>'['+c+c.toUpperCase()+']');
      const pattern=new api.RelativePattern(folder,'**/*'+suffix);
      const found=await ws.findFiles(pattern,undefined,maxFiles+1,token);
      if (token.isCancellationRequested || owner.signal.aborted) return [];
      if (found.length>maxFiles) throw new Error('Слишком много файлов. Сузь область поиска.');
      for (const uri of found) add(uri);
    }
    for (const doc of ws.textDocuments) if (!doc.isClosed) add(doc.uri);
    // Limit local searches to real files inside this root, without symlink aliases.
    const {realpath}=require('node:fs/promises');
    const path=require('node:path');
    const root=await realpath(folder.uri.fsPath);
    const safe=[];
    for (const uri of uris.values()) {
      if (token.isCancellationRequested || owner.signal.aborted) return [];
      const relative=path.relative(folder.uri.fsPath,uri.fsPath);
      if (relative==='..' || relative.startsWith('..'+path.sep) || path.isAbsolute(relative)) continue;
      const actual=await realpath(uri.fsPath);
      if (path.relative(path.resolve(root,relative),actual)==='') safe.push(uri);
    }
    return safe.sort((a,b)=>a.toString().localeCompare(b.toString()));
  }
  async function request(doc,pos,token,mode,options={}) {
    const stopped=()=>owner.signal.aborted || token.isCancellationRequested;
    if (stopped() || !matches(doc)) return;
    const first=snapshot(doc), files=[first];
    const target=locate(first.rows,pos.line,pos.character,rule.prefix);
    const previous=prepared.get(doc);
    if (mode==='prepare') prepared.delete(doc);
    if (mode==='rename' && previous) {
      prepared.delete(doc);
      if (previous.version!==doc.version || previous.offset!==target?.offset || previous.name!==target?.name)
        throw new Error('Документ изменился. Начни переименование заново.');
    }
    if (!target) return;
    const folder=rule.scope==='workspace'?ws.getWorkspaceFolder(doc.uri):undefined;
    let total=first.text.length;
    if (folder) {
      const uris=await inventory(folder,token);
      if (stopped() || !uris.some(uri=>uri.toString()===doc.uri.toString())) return;
      for (const uri of uris) {
        if (stopped() || doc.version!==first.version) return;
        if (uri.toString()===doc.uri.toString()) continue;
        let other=ws.textDocuments.find(d=>!d.isClosed && d.uri.toString()===uri.toString());
        if (!other) {
          const stat=await ws.fs.stat(uri);
          if (stopped()) return;
          if (stat.size>maxText*4) throw new Error('Файл слишком большой для поиска.');
          other=await ws.openTextDocument(uri);
        }
        if (stopped()) return;
        if (!matches(other)) continue;
        const file=snapshot(other);
        total+=file.text.length;
        if (total>maxTotal) throw new Error('Общий размер файлов превышает лимит поиска.');
        files.push(file);
      }
      if (mode==='rename' && !stopped()) {
        const latest=await inventory(folder,token);
        if (stopped()) return;
        if (latest.length!==uris.length || latest.some((uri,i)=>uri.toString()!==uris[i].toString()))
          throw new Error('Список файлов изменился. Повтори переименование.');
      }
    }
    if (stopped()) return;
    if (files.some(f=>!matches(f.doc) || f.doc.version!==f.version ||
        (folder && folderKey(f.doc.uri)!==folder.uri.toString()))) {
      if (mode==='rename' || mode==='prepare') throw new Error('Документ изменился. Повтори переименование.');
      return;
    }
    if (mode==='rename') {
      if (previous && (previous.files.length!==files.length || previous.files.some((prior,i)=>
          prior.doc!==files[i].doc || prior.version!==files[i].version)))
        throw new Error('Файлы изменились. Начни переименование заново.');
      const changes=plan(run,rule.prefix,files,target,options.to);
      const edit=new api.WorkspaceEdit();
      for (const {file,row} of changes) edit.replace(file.doc.uri,range(row),options.to);
      return edit;
    }
    const items=resolve(files,target,mode,options.includeDeclaration);
    if (mode==='prepare') {
      prepared.set(doc,{version:first.version,offset:target.offset,name:target.name,
        files:files.map(f=>({doc:f.doc,version:f.version}))});
      return {range:range(target),placeholder:target.name};
    }
    const locations=items.map(({file,row})=>new api.Location(file.doc.uri,range(row)));
    return mode==='definition'?locations[0]:locations;
  }
  owner.use(languages.registerDefinitionProvider(selector,{
    provideDefinition:(doc,pos,token)=>request(doc,pos,token,'definition')
  }));
  owner.use(languages.registerReferenceProvider(selector,{
    provideReferences:(doc,pos,context,token)=>request(doc,pos,token,'references',context)
  }));
  owner.use(languages.registerRenameProvider(selector,{
    prepareRename:(doc,pos,token)=>request(doc,pos,token,'prepare'),
    provideRenameEdits:(doc,pos,to,token)=>request(doc,pos,token,'rename',{to})
  }));
}
module.exports={install,preview};
