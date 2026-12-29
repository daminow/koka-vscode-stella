import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import * as tar from 'tar'
import {extractSdk,sha} from './archives.mjs'
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const work = fs.mkdtempSync(path.join(os.tmpdir(),'koka-sdk-test-'))
try {
  const versions = JSON.parse(fs.readFileSync(path.join(root,'tools/sdk-pins.json')))
  for (const [version,digest] of Object.entries(versions)) {
    const file = path.join(root,'outputs/release','koka-vscode-sdk-'+version+'.tgz')
    const installed = await extractSdk(file,path.join(work,version),digest,version)
    assert.equal(JSON.parse(fs.readFileSync(path.join(installed,'package.json'))).version,version)
    await assert.rejects(extractSdk(file,path.join(work,'wrong-pin'),'0'.repeat(64),version),/SHA-256/)
  }
  const sdk = path.join(work,'0.10.1/package'), partial = path.join(work,'missing.tgz')
  const names = fs.readdirSync(sdk,{recursive:true}).filter(s=>fs.statSync(path.join(sdk,s)).isFile() && path.basename(s)!=='workbench.kk')
  await tar.c({file:partial,cwd:sdk,gzip:true,prefix:'package'},names)
  const dest = path.join(work,'incomplete')
  await assert.rejects(extractSdk(partial,dest,sha(fs.readFileSync(partial)),'0.10.1'),/Missing SDK file vscode\/workbench.kk/)
  assert.equal(fs.existsSync(dest),false)
  console.log('All SDK versions, pin mismatch and incomplete package checked')
} finally {fs.rmSync(work,{recursive:true,force:true})}
