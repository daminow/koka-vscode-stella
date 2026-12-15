import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {unzipSync} from 'fflate'
import {sha,referenceFiles} from '../tools/archives.mjs'
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url))),release=path.join(root,'outputs/release')
const version=JSON.parse(fs.readFileSync(path.join(root,'apps/stella/package.json'))).version
const file=fs.readFileSync(path.join(release,'stella-koka-'+version+'.vsix'))
const packed=unzipSync(file)
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'stella-ipc-'))
try {
  const fixtures=path.join(root,'apps/stella/test')
  const server=path.join(temp,'server.cjs'), reference=path.join(temp,'reference-0.1.3.cjs')
  fs.writeFileSync(server,packed['extension/dist/server.cjs'])
  fs.writeFileSync(reference,packed['extension/dist/reference-0.1.3.cjs'])
  assert.deepEqual(Buffer.from(referenceFiles(root)['extension/out/language/main.cjs']),fs.readFileSync(reference))
  const run=(script,...args)=>JSON.parse(execFileSync(process.execPath,[path.join(fixtures,script),...args],{encoding:'utf8',timeout:85000}))
  const ipc=run('ipc.cjs',server), compatible=run('ipc.cjs',server,'--reference-definitions'), legacy=run('ipc.cjs',reference,'--legacy')
  for(const res of [ipc,compatible]) {
    assert.deepEqual(new Set(res.symbolReferenceChecks),new Set(['declaration-toggle','separate-bindings','unused','invalid-position','outside-workspace','unsaved-edit','closed']))
    assert.deepEqual(new Set(res.completionChecks),new Set(['local-binding','excluded-binding-from-another-function']))
    assert.ok(res.treeChecks.includes('max-bytes-and-recovery'))
    for(const check of ['known-diagnostic','same-file-edit','unknown-diagnostic','unsaved-edit','closed']) assert.ok(res.codeActionChecks.includes(check))
  }
  assert.deepEqual(new Set(compatible.referenceChecks),new Set(['bounded-concurrency','outside-workspace-refused']))
  assert.equal(legacy.hoverNat,null);assert.equal(legacy.hoverBool,null);assert.deepEqual(legacy.diagnostics['wrong-type'],[])
  const order=run('diagnostic-order.cjs',server)
  assert.equal(order.status,'passed')
  assert.equal(order.cycles.length,3)
  const lessons=run('teaching.cjs',path.join(release,'stella-check-'+version+'.cjs'))
  const report={vsixSha256:sha(file),serverSha256:sha(fs.readFileSync(server)),lessons,ipc,compatible,legacy,order}
  if(process.argv[2]) fs.writeFileSync(process.argv[2],JSON.stringify(report,null,2)+'\n')
  console.log('Packaged IPC, historical server, reference definitions, diagnostic order and lessons passed')
} finally {fs.rmSync(temp,{recursive:true,force:true})}
