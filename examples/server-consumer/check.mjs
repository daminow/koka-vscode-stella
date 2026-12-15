import {resolveCompiler} from '../../tools/compiler.mjs'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import {readTar} from '../../tools/archives.mjs'
const source = path.dirname(fileURLToPath(import.meta.url))
const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'server-consumer-'))
try {
  const members = await readTar(path.resolve(source,'../../outputs/release/stella-server-sdk-0.2.0.tar.gz'),
    'f5ba3c5c9db1f7dc17971aead543aa6a23328039e521a8cc170cb6e8e91d8206',name=>['server.cjs','stella/server/hover.kk','README.md','package.json'].includes(name))
  if (members.size!==4) throw Error('Incomplete server SDK')
  for (const [index,prefix] of ['Word: ','Token: '].entries()) {
    const work = path.join(tmp,String(index)), sdk=path.join(work,'sdk')
    for (const [name,bytes] of members) {
      const file = path.join(sdk,name)
      fs.mkdirSync(path.dirname(file),{recursive:true})
      fs.writeFileSync(file,bytes)
    }
    const main = path.join(work,'main.cjs')
    fs.copyFileSync(path.join(source,'main.cjs'),main)
    const text = fs.readFileSync(path.join(source,'server-consumer.kk'),'utf8')
    if (text.split('Word: ').length!==2) throw Error('Unexpected consumer fixture')
    fs.writeFileSync(path.join(work,'server-consumer.kk'),text.replace('Word: ',prefix))
    execFileSync(resolveCompiler(),['--target=jsnode','-j1','-O2','-v0','--library',
      '--include='+work,'--include='+sdk,'--outputdir='+path.join(work,'generated'),path.join(work,'server-consumer.kk')],{timeout:90000})
    execFileSync(process.execPath,[path.join(source,'smoke.cjs'),main,prefix],{stdio:'inherit',timeout:30000})
  }
} finally {fs.rmSync(tmp,{recursive:true,force:true})}
