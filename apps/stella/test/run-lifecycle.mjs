import {unzipSync} from 'fflate'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {fileURLToPath} from 'node:url'
import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
import {editorProcess} from '../../../tools/host.mjs'
import {extractSdk,sha} from '../../../tools/archives.mjs'
const app = fileURLToPath(new URL('../',import.meta.url))
const [editor,output] = process.argv.slice(2)
if (!editor) throw Error('Expected VS Code application directory')
const tmp = fs.mkdtempSync(path.join(process.platform==='darwin'?'/tmp':os.tmpdir(),'st-life-'))
try {
  const extension = path.join(tmp,'extension'), dist=path.join(extension,'dist')
  // The client under test must be exactly the one distributed in the VSIX.
  // Only the server is replaced, to deterministically exercise failures.
  const root = path.resolve(app,'../..')
  const release = path.join(root,'outputs/release')
  const pkg = JSON.parse(fs.readFileSync(path.join(app,'package.json')))
  const vsix = fs.readFileSync(path.join(release,pkg.name+'-'+pkg.version+'.vsix'))
  const entries = unzipSync(vsix)
  for (const [member,data] of Object.entries(entries)) {
    if (!member.startsWith('extension/')) continue
    const name = member.slice('extension/'.length)
    if (!/^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-][a-zA-Z0-9._-]*$/.test(name))
      throw Error('Unexpected packaged path: '+member)
    if (name==='dist/server.cjs') continue
    const file = path.join(extension,name)
    fs.mkdirSync(path.dirname(file),{recursive:true})
    fs.writeFileSync(file,data,{flag:'wx'})
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(extension,'package.json')))
  assert.equal(manifest.name,pkg.name)
  assert.equal(manifest.publisher,pkg.publisher)
  assert.equal(manifest.version,pkg.version)
  assert.equal(manifest.main.replace(/^\.\//,''),'dist/extension.cjs')
  fs.copyFileSync(path.join(app,'test/fixtures/lifecycle-server.cjs'),path.join(dist,'server.cjs'))
  const sdk = JSON.parse(fs.readFileSync(path.join(dist,'build.json'))).sdkSha256
  const sdkVersion = JSON.parse(fs.readFileSync(path.join(root,'packages/vscode-sdk/package.json'))).version
  const pins = JSON.parse(fs.readFileSync(path.join(root,'tools/sdk-pins.json')))
  assert.match(sdk,/^[a-f0-9]{64}$/)
  assert.equal(sdk,pins[sdkVersion])
  const sdkPath = await extractSdk(path.join(release,'koka-vscode-sdk-'+sdkVersion+'.tgz'),
    path.join(tmp,'sdk'),sdk,sdkVersion)
  const require = createRequire(path.join(app,'package.json'))
  require('esbuild').buildSync({absWorkingDir:app,entryPoints:['test/navigation-probe.cjs'],outfile:path.join(dist,'navigation-probe.cjs'),
    alias:{'@koka-vscode/sdk':path.join(sdkPath,'host.cjs')},bundle:true,platform:'node',format:'cjs',target:'node20',external:['vscode']})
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
  assert.equal(result.checks.cleanRestartCycles,20)
  assert.equal(result.checks.staleDiagnosticsRejected,'passed')
  result.vsixSha256=sha(vsix)
  result.platform=process.platform
  result.profileShutdown=shutdown
  result.extensionSha256=sha(fs.readFileSync(path.join(dist,'extension.cjs')))
  result.fixtureServerSha256=sha(fs.readFileSync(path.join(dist,'server.cjs')))
  result.sdkSha256=sdk
  if (output) {
    fs.mkdirSync(path.dirname(output),{recursive:true})
    fs.writeFileSync(output,JSON.stringify(result,null,2)+'\n')
  }
  console.log(result.status)
} catch (error) {
  const receipt = path.join(tmp,'primary/lifecycle-result.json')
  if (fs.existsSync(receipt)) console.error(fs.readFileSync(receipt,'utf8').slice(0,4000))
  throw error
} finally {fs.rmSync(tmp,{recursive:true,force:true,maxRetries:5,retryDelay:200})}
