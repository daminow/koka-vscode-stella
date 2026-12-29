import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import * as tar from 'tar'
import {gunzipSync} from 'node:zlib'
import {unzipSync} from 'fflate'
export const sha = bytes => createHash('sha256').update(bytes).digest('hex')

export function pinnedBytes(file, expected, maxBytes) {
  const info = fs.statSync(file)
  if (!info.isFile() || info.size > maxBytes) throw Error('Unexpected archive size: ' + path.basename(file))
  const bytes = fs.readFileSync(file)
  if (sha(bytes) !== expected) throw Error('Unexpected archive SHA-256: ' + path.basename(file))
  return bytes
}

// The caller supplies a release pin. Validate every selected name and collect
// bounded contents before writing anything into the destination.
export async function readTar(file, expected, select, maxBytes=4_000_000) {
  const bytes = pinnedBytes(file, expected, maxBytes)
  const files = new Map()
  let count = 0, size = 0
  for (const entry of tar.entriesSync(gunzipSync(bytes, {maxOutputLength:32_000_000}), {strict:true})) {
    if (++count > 3000) throw Error('Archive contains too many entries')
    const name = entry.path
    if (name.startsWith('/') || /[\\:\x00]/.test(name) || name.split('/').includes('..')) throw Error('Invalid archive path')
    if (entry.type !== 'File' || !select(name)) continue
    size += entry.size
    if (size > 20_000_000 || entry.size > 4_000_000 || files.has(name)) throw Error('Invalid archive contents')
    files.set(name,Buffer.from(entry.bytes()))
  }
  return files
}

export function referenceFiles(root) {
  const archive = pinnedBytes(path.join(root, 'inputs/stella-reference-0.1.3.vsix'),
    '3b76346759933d0bd43facf18a35c5482b3443856eb8e65795b74f0ad595b4a7', 10_000_000)
  const wanted = ['extension/out/language/main.cjs', 'extension/LICENSE.txt']
  const entries = unzipSync(archive, {filter: file => wanted.includes(file.name)})
  if (!wanted.every(name => entries[name])) throw Error('Reference server files missing')
  return entries
}

export async function extractSdk(file, destination, expected, version) {
  const required = ['package.json','host.cjs','language-session.cjs',
    'vscode/bridge.kk','vscode/document.kk','vscode/session.kk','vscode/workbench.kk']
  const match = /^0\.(\d+)\.\d+$/.exec(version)
  if (!match) throw Error('Unsupported SDK version')
  const minor = Number(match[1])
  if (minor >= 2) required.push('vscode/editor.kk','vscode/guide.kk')
  if (minor >= 3) required.push('command.mjs','command-host.cjs','Koka.txt','fflate.txt','README.md')
  if (minor >= 4) required.push('arguments.cjs')
  if (minor >= 5) required.push('selection.cjs')
  if (minor >= 6) required.push('save.cjs')
  if (minor >= 7) required.push('diagnostics.cjs','vscode/diagnostics.kk')
  if (minor >= 8) required.push('assist.cjs','vscode/assist.kk')
  if (minor >= 9) required.push('symbols.cjs','vscode/symbols.kk')
  if (minor >= 10) required.push('vscode/extension.kk')
  const files = await readTar(file, expected, name => required.some(p => name === 'package/' + p))
  for (const name of required) if (!files.has('package/' + name)) throw Error('Missing SDK file ' + name)
  const metadata = JSON.parse(files.get('package/package.json'))
  if (metadata.name !== '@koka-vscode/sdk' || metadata.version !== version) throw Error('SDK manifest mismatch')
  for (const [name, bytes] of files) {
    const dest = path.join(destination, name)
    fs.mkdirSync(path.dirname(dest), {recursive:true})
    fs.writeFileSync(dest,bytes)
  }
  return path.join(destination,'package')
}
