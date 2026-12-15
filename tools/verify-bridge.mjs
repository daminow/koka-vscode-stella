import {resolveCompiler} from './compiler.mjs'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import sdk from '../packages/vscode-sdk/host.cjs'
const source = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const temp = fs.mkdtempSync(path.join(os.tmpdir(),'guide-check-'))
try {
  execFileSync(resolveCompiler(),['--target=jsnode','-j1','-v0','--library',
    '--include='+path.join(source,'examples/terms'),'--include='+(process.env.KOKA_SDK_DIR || path.join(source,'packages/vscode-sdk')),
    '--outputdir='+temp,path.join(source,'examples/terms/guide-command.kk')],{stdio:'inherit'})
  const {run} = await import(pathToFileURL(path.join(temp,'guide_dash_command.mjs')))
  function wait(operation,signal) {
    return sdk.runKoka((token,resolve,reject) => {run({guideOperation:()=>operation},token,resolve,reject)}, {signal})
  }
  const owner = sdk.createOwner()
  const controller = new AbortController()
  let opened = 0, releaseRead
  const vscode = { Uri:{joinPath:()=> 'extension:/README.md'}, window:{showTextDocument:()=> {opened++}},
    workspace:{openTextDocument:()=>new Promise(resolve=>{releaseRead=resolve})} }
  const pending = wait(sdk.openPackagedGuide(vscode,{extensionUri:'extension:/'},owner),controller.signal)
  const failure = Error('cannot open')
  await assert.rejects(wait(sdk.promiseOperation(()=>Promise.reject(failure),()=>undefined),owner.signal),e=>e===failure)
  controller.abort()
  await assert.rejects(pending,e=>e.code==='CANCELLED')
  releaseRead({})
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(opened,0)
  vscode.workspace.openTextDocument = async () => ({})
  await wait(sdk.openPackagedGuide(vscode,{extensionUri:'extension:/'},owner),owner.signal)
  assert.equal(opened,1)
  owner.dispose()
  console.log('Concurrent failure, cancellation, late response and separate successful command passed')
} finally {fs.rmSync(temp,{recursive:true,force:true})}
