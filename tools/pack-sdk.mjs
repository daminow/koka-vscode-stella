import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import * as tar from 'tar'
import {sha} from './archives.mjs'
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const sdk = path.join(root,'packages/vscode-sdk')
const version = JSON.parse(fs.readFileSync(path.join(sdk,'package.json'))).version
const name = 'koka-vscode-sdk-' + version + '.tgz'
const dir = path.join(root,'outputs/release')
const file = path.join(dir,name)
const temp = file + '.' + process.pid
try {
  await tar.c({file:temp,cwd:sdk,portable:true,noMtime:true,gzip:true,prefix:'package'},
    ['package.json','README.md','host.cjs','language-session.cjs',
      ...fs.readdirSync(path.join(sdk,'vscode')).filter(s=>s.endsWith('.kk')).sort().map(s=>'vscode/'+s)])
  fs.renameSync(temp,file)
} finally {fs.rmSync(temp,{force:true})}
fs.writeFileSync(file + '.sha256', sha(fs.readFileSync(file)) + '  ' + name + '\n')
console.log(name)
