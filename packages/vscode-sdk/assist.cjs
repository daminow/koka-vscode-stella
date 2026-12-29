'use strict';

const limit = 16384;
const fold = text => text.normalize('NFC').toLowerCase();

function validate(line, at) {
  if (typeof line !== 'string' || line.length > limit || /[\0\r\n]/.test(line) || !line.isWellFormed())
    throw new Error('Введи одну строку до 16384 единиц UTF-16.');
  if (!Number.isInteger(at) || at < 0 || at > line.length || !line.slice(0,at).isWellFormed())
    throw new Error('at — позиция UTF-16 от 0 до конца строки. Не разделяй символ.');
}

// Use the prefix to filter but replace the complete token, including any suffix.
// Trigger punctuation stays in the document and is included in the hover range.
function query(run, triggers, mode, line, at = line.length) {
  validate(line,at);
  const hover = mode === 'hover';
  const cursor = hover && triggers.includes(line[at]) ? at+1 : at;
  let start=cursor, end=cursor;
  for (const match of line.matchAll(/[\p{L}\p{M}\p{N}_-]+/gu)) {
    if (match.index > cursor) break;
    if (match.index+match[0].length >= cursor) {
      start=match.index;
      end=start+match[0].length;
      break;
    }
  }
  const trigger = triggers.length ? line[start-1] : '';
  if (triggers.length && !triggers.includes(trigger)) return undefined;
  const left=start-trigger.length;
  const before=line.slice(0,left);
  if (trigger && (/[\p{L}\p{M}\p{N}_-]$/u.test(before) || triggers.includes(before.at(-1)))) return undefined;
  if (hover && end===start) return undefined;
  const entries = run(before,trigger);
  if (!Array.isArray(entries) || entries.length>200)
    throw new Error('suggestions должна вернуть список не более чем из 200 подсказок.');
  const needle=fold(line.slice(start,hover?end:cursor));
  const seen=new Set(), items=[];
  for (const entry of entries) {
    const {label,description}=entry;
    if (typeof label!=='string' || label.length>128 || !/^[\p{L}\p{N}_][\p{L}\p{M}\p{N}_-]*$/u.test(label))
      throw new Error('В suggest укажи слово без триггера, до 128 единиц UTF-16.');
    if (typeof description!=='string' || !description.trim() || !description.isWellFormed() ||
        description.length>4096 || description.includes('\0'))
      throw new Error('Добавь текст подсказки для '+label+' до 4096 единиц UTF-16.');
    const key=fold(label);
    if (seen.has(key)) throw new Error('Повторяется подсказка '+label);
    seen.add(key);
    if (hover ? key===needle : key.startsWith(needle)) items.push(entry);
  }
  return items.length ? {start:hover?left:start,end,items} : undefined;
}

function install(api,owner,rule,run,source) {
  const selector=rule.languages.map(language=>({language,scheme:'file'}));
  let warned=false;
  function lookup(mode,doc,pos,token) {
    const active=()=>!owner.signal.aborted && !token.isCancellationRequested && !doc.isClosed;
    if (!active() || doc.uri.scheme!=='file' || !rule.languages.includes(doc.languageId) ||
        (rule.extensions && !rule.extensions.some(ext=>doc.uri.path.toLowerCase().endsWith(ext))) ||
        api.workspace.getConfiguration(undefined,doc.uri).get(rule.setting,true)!==true) return;
    const version=doc.version;
    try {
      const line=doc.lineAt(pos.line).text;
      if (line.length>limit) return;
      const result=query(run,rule.triggers,mode,line,pos.character);
      if (!result || !active() || doc.version!==version) return;
      const range=new api.Range(pos.line,result.start,pos.line,result.end);
      if (mode==='hover') {
        const content=new api.MarkdownString();
        content.isTrusted=false;
        content.supportHtml=false;
        content.appendText(result.items[0].description);
        return new api.Hover(content,range);
      }
      return result.items.map(({label,description},i)=>{
        const item=new api.CompletionItem(label,api.CompletionItemKind.Keyword);
        item.range=range;
        item.insertText=label;
        item.documentation=description;
        item.sortText=String(i).padStart(3,'0');
        return item;
      });
    } catch {
      if (!warned && active()) {
        warned=true;
        void api.window.showWarningMessage(source+' — проверь suggestions через --complete или --hover.');
      }
    }
  }
  owner.use(api.languages.registerCompletionItemProvider(selector,{
    provideCompletionItems:(doc,pos,token)=>lookup('complete',doc,pos,token)
  },...rule.triggers));
  owner.use(api.languages.registerHoverProvider(selector,{
    provideHover:(doc,pos,token)=>lookup('hover',doc,pos,token)
  }));
}
module.exports={install,query,validate};
