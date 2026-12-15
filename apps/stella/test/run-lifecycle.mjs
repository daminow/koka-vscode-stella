import currentGeneration from '../scripts/generation.cjs'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {fileURLToPath} from 'node:url'
import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
import {editorProcess} from '../../../tools/host.mjs'
import {sha} from '../../../tools/archives.mjs'
const app = fileURLToPath(new URL('../',import.meta.url))
const [editor,output] = process.argv.slice(2)
if (!editor) throw Error('Expected VS Code application directory')
const tmp = fs.mkdtempSync(path.join(process.platform==='darwin'?'/tmp':os.tmpdir(),'st-life-'))
try {
  const extension = path.join(tmp,'extension'), dist=path.join(extension,'dist')
  fs.mkdirSync(dist,{recursive:true})
  fs.copyFileSync(path.join(app,'package.json'),path.join(extension,'package.json'))
  fs.cpSync(path.join(currentGeneration(),'assets'),path.join(extension,'assets'),{recursive:true,dereference:true})
  fs.cpSync(path.join(currentGeneration(),'dist/koka'),path.join(dist,'koka'),{recursive:true})
  fs.copyFileSync(path.join(currentGeneration(),'dist/extension.cjs'),path.join(dist,'extension.cjs'))
  fs.copyFileSync(path.join(app,'test/fixtures/lifecycle-server.cjs'),path.join(dist,'server.cjs'))
  const sdk = JSON.parse(fs.readFileSync(path.join(currentGeneration(),'dist/build.json'))).sdkSha256
  const require = createRequire(path.join(app,'package.json'))
  require('esbuild').buildSync({absWorkingDir:app,entryPoints:['test/navigation-probe.cjs'],outfile:path.join(dist,'navigation-probe.cjs'),
    alias:{'@koka-vscode/sdk':path.join(app,'.tmp','sdk-'+sdk,'package/host.cjs')},bundle:true,platform:'node',format:'cjs',target:'node20',external:['vscode']})
  for (const name of ['primary','secondary']) {
    const folder=path.join(tmp,name)
    fs.mkdirSync(folder)
    fs.writeFileSync(path.join(folder,'sample.stella'),'language core;\n')
    fs.writeFileSync(path.join(folder,'lifecycle-control.json'),'{}')
  }
  const workspace=path.join(tmp,'lifecycle.code-workspace')
  fs.writeFileSync(workspace,JSON.stringify({folders:[{path:'primary'}]}))
  const profile=path.join(tmp,'profile')
  fs.mkdirSync(path.join(profile,'User'),{recursive:true})
  fs.writeFileSync(path.join(profile,'User/settings.json'),JSON.stringify({'telemetry.telemetryLevel':'off','extensions.autoUpdate':false,'update.mode':'none','workbench.startupEditor':'none'}))
  const shutdown = await editorProcess(path.resolve(editor),tmp).test(['--disable-workspace-trust','--disable-extensions','--disable-telemetry','--skip-welcome','--skip-release-notes','--user-data-dir='+profile,
    '--extensions-dir='+path.join(tmp,'ext'),'--extensionDevelopmentPath='+extension,'--extensionTestsPath='+path.join(app,'test/lifecycle-host.cjs'),workspace],path.join(tmp,'primary/lifecycle-result.json'),{STELLA_LIFECYCLE_PARENT_MARKER:'sentinel'})
  const result=JSON.parse(fs.readFileSync(path.join(tmp,'primary/lifecycle-result.json')))
  assert.equal(result.status,'passed')
  result.profileShutdown=shutdown
  result.extensionSha256=sha(fs.readFileSync(path.join(dist,'extension.cjs')))
  result.fixtureServerSha256=sha(fs.readFileSync(path.join(dist,'server.cjs')))
  result.sdkSha256=sdk
  if (output) fs.writeFileSync(output,JSON.stringify(result,null,2)+'\n')
  console.log(result.status)
} finally {fs.rmSync(tmp,{recursive:true,force:true})}
