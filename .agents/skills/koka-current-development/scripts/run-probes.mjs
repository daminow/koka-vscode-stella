import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {spawnSync} from 'node:child_process'
import {parseArgs} from 'node:util'
import assert from 'node:assert/strict'
import {installed} from './check-toolchain.mjs'
const {values}=parseArgs({options:{compiler:{type:'string',default:'koka'},expected:{type:'string'},'work-dir':{type:'string',default:os.tmpdir()}}})
assert.equal(installed(values.compiler),values.expected)
fs.mkdirSync(values['work-dir'],{recursive:true})
const tmp=fs.mkdtempSync(path.resolve(values['work-dir'],'koka-probes-'))
const cases={core:'ready\nfailed: invalid input\n',effects:'42\n',foreign:'KOKA\ncallback: ok\n',library:'','wrong-type':'types do not match','wrong-effect':'effects do not match'}
try {
  const sources=fileURLToPath(new URL('../assets/probes/',import.meta.url))
  for(const name of Object.keys(cases)) fs.copyFileSync(path.join(sources,name+'.kk'),path.join(tmp,name+'.kk'))
  for (const optimization of [0,2]) {
    const out=path.join(tmp,'output-'+optimization)
    for (const [name,expected] of Object.entries(cases)) {
      const result=spawnSync(values.compiler,['--target=jsnode','-j1','-v0','--console=raw','-O'+optimization,
        '--include='+tmp,'--outputdir='+out,name==='library'?'--library':'--compile',path.join(tmp,name+'.kk')],{cwd:tmp,encoding:'utf8',timeout:60000})
      if (result.error) throw result.error
      const log=result.stdout+result.stderr
      if(name.startsWith('wrong-')) {
        assert.notEqual(result.status,0)
        for(const token of ['type error:',expected,name+'.kk(']) assert.ok(log.includes(token),log)
      } else {
        assert.equal(result.status,0,log)
        if(name==='library') {
          const lib=await import(pathToFileURL(path.join(out,'library.mjs')))
          assert.equal(lib.greet('Koka'),'Hello, Koka')
        } else {
          const ran=spawnSync(process.execPath,[path.join(out,name+'__main.mjs')],{cwd:tmp,encoding:'utf8',timeout:10000})
          assert.equal(ran.status,0,ran.stderr)
          assert.equal(ran.stdout.replaceAll('\r\n','\n'),expected)
          assert.equal(ran.stderr,'')
        }
      }
    }
  }
  console.log('12 compiler probes passed (jsnode, O0 and O2)')
} finally {fs.rmSync(tmp,{recursive:true,force:true})}
