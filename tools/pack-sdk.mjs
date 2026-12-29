import fs from 'node:fs'
import os from 'node:os'
import {createRequire} from 'node:module'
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
const stage = fs.mkdtempSync(path.join(os.tmpdir(),'koka-pack-'))
try {
  const sources = ['package.json','README.md','host.cjs','language-session.cjs','command-host.cjs','arguments.cjs','selection.cjs','save.cjs','diagnostics.cjs','assist.cjs','symbols.cjs',
    ...fs.readdirSync(path.join(sdk,'vscode')).filter(s=>s.endsWith('.kk')).sort().map(s=>'vscode/'+s)]
  fs.mkdirSync(path.join(stage,'vscode'))
  for (const source of sources) fs.copyFileSync(path.join(sdk,source),path.join(stage,source))
  // Bundle only the packaging tools. Extension users do not need npm or esbuild.
  const esbuild = createRequire(path.join(root,'apps/stella/package.json'))('esbuild')
  await esbuild.build({absWorkingDir:root,entryPoints:['packages/vscode-sdk/command.mjs'],
    outfile:path.join(stage,'command.mjs'),bundle:true,format:'esm',target:'node22',platform:'node',
    alias:{fflate:path.join(root,'node_modules/fflate/esm/browser.js')},legalComments:'eof'})
  fs.copyFileSync(path.join(root,'apps/stella/licenses/Koka.txt'),path.join(stage,'Koka.txt'))
  fs.copyFileSync(path.join(root,'node_modules/fflate/LICENSE'),path.join(stage,'fflate.txt'))
  await tar.c({file:temp,cwd:stage,portable:true,noMtime:true,gzip:true,prefix:'package'},
    [...sources,'command.mjs','Koka.txt','fflate.txt'])
  fs.renameSync(temp,file)
} finally {fs.rmSync(temp,{force:true});fs.rmSync(stage,{recursive:true,force:true})}
fs.writeFileSync(file + '.sha256', sha(fs.readFileSync(file)) + '  ' + name + '\n')
console.log(name)
