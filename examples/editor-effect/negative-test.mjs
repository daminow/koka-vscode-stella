import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
const dir = fs.mkdtempSync(path.join(os.tmpdir(),'koka-negative-'))
const sdk = process.env.KOKA_SDK_DIR || fileURLToPath(new URL('../../packages/vscode-sdk/',import.meta.url))
try {
  const file = path.join(dir,'wrong.kk')
  fs.writeFileSync(file,'module wrong\nimport vscode/editor\nfun bad() : total ()\n  write-line("hello")\n')
  const result = spawnSync(process.env.KOKA_COMPILER || 'koka',
    ['--target=jsnode','-j1','--library','--include='+dir,'--include='+sdk,'--outputdir='+dir,file],{encoding:'utf8',timeout:45000})
  if (result.error) throw result.error
  assert.notEqual(result.status,0)
  assert.match(result.stdout + result.stderr,/effects do not match[\s\S]*inferred effect:[^\n]*vscode[\s\S]*expected effect:\s*total/i)
  console.log('Pure function rejected for the expected vscode effect')
} finally {fs.rmSync(dir,{recursive:true,force:true})}
