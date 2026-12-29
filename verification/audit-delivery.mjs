import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import {unzipSync} from 'fflate'
import {sha,readTar} from '../tools/archives.mjs'
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const textExt=new Set(['.md','.json','.kk','.cjs','.mjs','.js','.ts','.py','.sh','.txt','.html','.css','.xml','.vsixmanifest','.stella','.terms','.yaml','.yml','.code-workspace','.sha256'])
const provenance=/(?:co-authored-by\s*:.*(?:openai|chatgpt|codex|gpt)|(?:generated|written|created|produced|prepared|reviewed)\s+(?:by|with|using)\s+(?:an?\s+)?(?:ai|openai|chatgpt|codex|gpt)|\b(?:ai|openai|chatgpt|codex|gpt)[ -](?:generated|assisted|written|created)\b|\b(?:ai|assistant)\s+transcript\b)/i
const operatorPath=new RegExp('/'+'(?:Users/[^/\\s]+/|private/tmp/)|file://'+'/Users/')
const control=/[\u00ad\u034f\u061c\u200b-\u200d\u2060\ufeff\u202a-\u202e\u2066-\u2069]/
const decode=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true})
let count=0
function inspect(label,text) {
  count++
  if (control.test(text) || provenance.test(text) || operatorPath.test(text)) throw Error('Review unexpected text or operator path: '+label)
}
function inspectMember(archive,name,bytes) {
  inspect(archive,name)
  if (textExt.has(path.extname(name))) inspect(archive+' / '+name,decode.decode(bytes))
}
function archiveSources(relative='') {
  const sources=[]
  const generated = new Set(['node_modules','.git','.koka','.vscode-test','.tmp','.runtime','__pycache__'])
  for (const entry of fs.readdirSync(path.join(root,relative),{withFileTypes:true})) {
    const name=relative ? relative+'/'+entry.name : entry.name
    if (generated.has(entry.name) || name==='apps/stella/dist' || name==='apps/stella/assets') continue
    if (entry.isDirectory()) sources.push(...archiveSources(name))
    else if (entry.isFile()) sources.push(name)
  }
  return sources
}
const files=fs.existsSync(path.join(root,'.git'))
  ? execFileSync('git',['ls-files','-z','--cached','--others','--exclude-standard'],{cwd:root,encoding:'utf8'}).split('\0').filter(Boolean)
  : archiveSources()
for(const name of files) {
  const full=path.join(root,name)
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) continue
  inspect('filename',name)
  if(textExt.has(path.extname(name)) || name==='.gitignore') inspect(name,decode.decode(fs.readFileSync(full)))
  else if(name.endsWith('.vsix') || name.endsWith('.zip')) {
    const seen=new Set()
    const content=unzipSync(fs.readFileSync(full),{filter(entry) {
      if(seen.has(entry.name)) throw Error('Duplicate entry: '+name)
      seen.add(entry.name)
      return true
    }})
    for(const [member,bytes] of Object.entries(content)) inspectMember(name,member,bytes)
  } else if(name.endsWith('.tar.gz') || name.endsWith('.tgz')) {
    const contents=await readTar(full,sha(fs.readFileSync(full)),()=>true,16_000_000)
    for(const [member,bytes] of contents) inspectMember(name,member,bytes)
  }
}
console.log('Portable source and archive checks passed: '+count+' text entries and names')
