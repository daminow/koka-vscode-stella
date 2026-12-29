import {resolveCompiler} from '../../tools/compiler.mjs'
import fs from 'node:fs'
import {createHash, randomUUID} from 'node:crypto'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const sdk = path.resolve(process.env.KOKA_SDK_DIR || path.join(here, '../../packages/vscode-sdk'))
const compiler = resolveCompiler()
if (!fs.existsSync(path.join(sdk, 'vscode/editor.kk'))) {
  throw Error('Не найден vscode/editor.kk. Открой проект целиком или укажи KOKA_SDK_DIR с распакованным SDK.')
}
if (!fs.readFileSync(path.join(sdk,'vscode/editor.kk'),'utf8').includes('pub fun run-label(')) {
  throw Error('Нужен клиентский SDK 0.2.2 с run-label. Проверь KOKA_SDK_DIR или убери эту переменную для встроенного SDK.')
}
const runtime = path.join(here, '.runtime')
fs.mkdirSync(runtime, {recursive: true})
export let output
const generation = fs.mkdtempSync(path.join(runtime, 'generation-'))
try {
  execFileSync(compiler, ['--target=jsnode', '-j1', '-O2', '-v0', '--library',
    '--include=' + here, '--include=' + sdk, '--outputdir=' + generation, path.join(here, 'entry.kk')], {stdio: 'inherit'})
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
  output = path.join(runtime,id)
  const pointer = path.join(runtime,'pointer-' + randomUUID())
  try {
    fs.writeFileSync(pointer,id)
    fs.renameSync(pointer,path.join(runtime,'current.txt'))
  } finally { fs.rmSync(pointer,{force:true}) }
} catch (error) {
  fs.rmSync(generation, {recursive: true, force: true})
  throw error
}
