import fs from 'node:fs'
import {createHash, randomUUID} from 'node:crypto'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const sdk = path.resolve(process.env.KOKA_SDK_DIR || path.join(here, '../../packages/vscode-sdk'))
const compiler = process.env.KOKA_COMPILER || 'koka'
const version = execFileSync(compiler, ['--version'], {encoding: 'utf8'})
if (!/version:\s*3\.2\.9\b/i.test(version)) throw Error('Use Koka 3.2.9')
const runtime = path.join(here, '.runtime')
fs.mkdirSync(runtime, {recursive: true})
const generation = fs.mkdtempSync(path.join(runtime, 'generation-'))
try {
  execFileSync(compiler, ['--target=jsnode', '-j1', '-O2', '-v0', '--library',
    '--include=' + here, '--include=' + sdk, '--outputdir=' + generation, path.join(here, 'lesson.kk')], {stdio: 'inherit'})
  for (const file of ['host.cjs', 'language-session.cjs']) fs.copyFileSync(path.join(sdk, file), path.join(generation, file))
  const hash = createHash('sha256')
  for (const name of fs.readdirSync(generation).sort()) {
    const file = path.join(generation,name)
    if (name.endsWith('.kki')) fs.unlinkSync(file)
    else hash.update(name).update('\0').update(fs.readFileSync(file))
  }
  const id = 'generation-' + hash.digest('hex')
  try { fs.renameSync(generation,path.join(runtime,id)) }
  catch (error) {
    if (!['EEXIST','ENOTEMPTY','EPERM'].includes(error.code) || !fs.existsSync(path.join(runtime,id))) throw error
    fs.rmSync(generation,{recursive:true,force:true})
  }
  const pointer = path.join(runtime,'pointer-' + randomUUID())
  try {
    fs.writeFileSync(pointer,id)
    fs.renameSync(pointer,path.join(runtime,'current.txt'))
  } finally { fs.rmSync(pointer,{force:true}) }
} catch (error) {
  fs.rmSync(generation, {recursive: true, force: true})
  throw error
}
