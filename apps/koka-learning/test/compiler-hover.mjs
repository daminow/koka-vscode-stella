import {resolveCompiler} from '../../../tools/compiler.mjs'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {createRequire} from 'node:module'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
const require=createRequire(new URL('../../stella/package.json',import.meta.url))
const {createMessageConnection,StreamMessageReader,StreamMessageWriter}=require('vscode-jsonrpc/node')
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'koka-hover-'))
const text=fs.readFileSync(fileURLToPath(new URL('../effects.kk',import.meta.url)),'utf8')
const file=path.join(dir,'effects.kk'),uri=pathToFileURL(file).href
fs.writeFileSync(file,text)
const proc=spawn(resolveCompiler(),['--language-server','--target=jsnode','-j1','--lsstdio'],{cwd:dir,stdio:['pipe','pipe','ignore']})
const closed=once(proc,'exit')
const connection=createMessageConnection(new StreamMessageReader(proc.stdout),new StreamMessageWriter(proc.stdin))
const timeout=setTimeout(()=>proc.kill(),45000)
try {
  connection.listen()
  const init=await connection.sendRequest('initialize',{processId:null,rootUri:pathToFileURL(dir).href,capabilities:{}})
  assert.ok(init.capabilities.hoverProvider)
  await connection.sendNotification('initialized',{})
  await connection.sendNotification('textDocument/didOpen',{textDocument:{uri,languageId:'koka',version:1,text}})
  const patterns={double:/-> int\n/,say:/console\/console \(\)/,answer:/-> ask int/}
  for(const [name,expected] of Object.entries(patterns)) {
    const line=text.split('\n').findIndex(v=>v.startsWith('pub fun '+name+'('))
    let hover
    for(let i=0;i<20 && !hover;i++) {
      hover=await connection.sendRequest('textDocument/hover',{textDocument:{uri},position:{line,character:9}})
      if (!hover) await delay(100)
    }
    assert.ok(hover?.contents.value.includes('fun '+name+' '),name)
    assert.match(hover.contents.value,expected)
  }
  console.log('Compiler hover: pure function, console effect and user effect passed')
} finally {
  clearTimeout(timeout)
  connection.dispose()
  proc.kill()
  if (proc.exitCode===null && proc.signalCode===null) await closed
  fs.rmSync(dir,{recursive:true,force:true})
}
