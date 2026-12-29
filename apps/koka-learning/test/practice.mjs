import {resolveCompiler} from '../../../tools/compiler.mjs'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
const practice = fileURLToPath(new URL('../practice/',import.meta.url))
const temp = fs.mkdtempSync(path.join(os.tmpdir(),'koka-practice-'))
const tasks = {
  delivery:[['0','3','10'],['5','11','25']],
  scoreboard:[['Ready','Ready'],['Score 7','Score 12']],
  mission:[['WAIT','WAIT'],['WAIT','GO']],
}
try {
  for (const [name, expectations] of Object.entries(tasks)) {
    for (const [index,expected] of expectations.entries()) {
      const file = path.join(practice,index ? 'solutions' : '',name+'.kk')
      const output = execFileSync(resolveCompiler(),
        ['--target=jsnode','-j1','-O2','-v0','--execute','--outputdir='+path.join(temp,String(index),name),file],
        {timeout:90000,encoding:'utf8'})
      assert.deepEqual(output.trimEnd().split(/\r?\n/),expected,name)
    }
  }
  console.log('Six Koka exercises passed')
} finally {fs.rmSync(temp,{recursive:true,force:true})}
