import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {spawnSync} from 'node:child_process'
export const compilerVersion = '3.2.9'

export function resolveCompiler() {
  const name = process.platform === 'win32' ? 'koka.exe' : 'koka'
  const candidates = process.env.KOKA_COMPILER ? [process.env.KOKA_COMPILER] : [
    'koka',
    path.join(os.homedir(),'.local/share/koka/toolchains','v'+compilerVersion,'bin',name),
    ...(process.env.LOCALAPPDATA ? [path.join(process.env.LOCALAPPDATA,'koka','bin',name),path.join(process.env.LOCALAPPDATA,'bin',name)] : [])
  ]
  for (const executable of candidates) {
    if (path.isAbsolute(executable) && !fs.existsSync(executable)) continue
    const result = spawnSync(executable,['--version'],{encoding:'utf8',timeout:15000})
    if (result.error?.code==='ENOENT') continue
    if (result.error) throw result.error
    const version=result.stdout.match(/^version:\s*(\d+\.\d+\.\d+)\s*$/m)?.[1]
    if (result.status!==0 || version!==compilerVersion) throw Error('Требуется Koka '+compilerVersion+'. Проверь KOKA_COMPILER или PATH.')
    return executable
  }
  throw Error('Установи Koka '+compilerVersion+' или укажи путь в KOKA_COMPILER.')
}
