import {resolveCompiler} from '../../tools/compiler.mjs'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {execFileSync} from 'node:child_process'
import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
import {extractSdk,sha} from '../../tools/archives.mjs'
import {packVsix} from '../../tools/vsix.mjs'
import {editorProcess} from '../../tools/host.mjs'
const source = path.dirname(fileURLToPath(import.meta.url)), root=path.resolve(source,'../..')
const [app,reportFile] = process.argv.slice(2)
const work=fs.mkdtempSync(path.join(process.platform==='darwin'?'/tmp':os.tmpdir(),'koka-doc-'))
const identity='fn main(n: Nat) -> Nat { return n }'
const pins=JSON.parse(fs.readFileSync(path.join(root,'tools/sdk-pins.json')))
const receipts=[]
try {
  const sdk = await extractSdk(path.join(root,'outputs/release/koka-vscode-sdk-0.10.1.tgz'),work,pins['0.10.1'],'0.10.1')
  for (const [variant,optimization,prefix] of [['debug','0','Koka document '],['release','2','Koka document '],['revised','2','Koka revised document ']]) {
    const dir=path.join(work,variant)
    fs.mkdirSync(path.join(dir,'sdk'),{recursive:true})
    for (const name of ['package.json','extension.cjs','host-test.cjs']) fs.copyFileSync(path.join(source,name),path.join(dir,name))
    for (const name of ['host.cjs','language-session.cjs']) fs.copyFileSync(path.join(sdk,name),path.join(dir,'sdk',name))
    const original=fs.readFileSync(path.join(source,'document-report.kk'),'utf8')
    assert.equal(original.split('Koka document ').length,2)
    fs.writeFileSync(path.join(dir,'document-report.kk'),original.replace('Koka document ',prefix))
    for (const name of ['sample.stella','other.stella']) fs.writeFileSync(path.join(dir,name),identity+'\n')
    const generated=path.join(dir,'generated')
    execFileSync(resolveCompiler(),['--target=jsnode','-j1','-O'+optimization,'-v0','--library',
      '--include='+dir,'--include='+sdk,'--outputdir='+generated,path.join(dir,'document-report.kk')],{timeout:80000})
    const {describe,describe_active}=await import(pathToFileURL(path.join(generated,'document_dash_report.mjs')))
    const adapter=createRequire(import.meta.url)(path.join(dir,'sdk/host.cjs'))
    const expected=prefix+'sample.stella: '+identity
    assert.equal(describe('sample.stella',identity),expected)
    const snapshot={name:'sample.stella',firstLine:identity}
    const run=fn=>adapter.runKoka((signal,resolve,reject)=>{describe_active(snapshot,signal,adapter.promiseOperation(fn,()=>undefined),resolve,reject)})
    assert.equal(await run(async()=>{}),expected)
    const failure=Error('read failed')
    await assert.rejects(run(()=>Promise.reject(failure)),e=>e===failure)
    const record={variant,node:true}
    if (app) {
      const {cli,invoke,test}=editorProcess(path.resolve(app),work)
      const location=path.join(dir,'ext'),base=['--user-data-dir='+path.join(dir,'profile'),'--extensions-dir='+location]
      const flags=['--disable-workspace-trust','--disable-telemetry','--skip-welcome','--skip-release-notes','--disable-updates']
      record.devProfileShutdown = await test([...base,...flags,'--disable-extensions','--extensionDevelopmentPath='+dir,'--extensionTestsPath='+path.join(dir,'host-test.cjs')],path.join(dir,'host-result.json'))
      const result=JSON.parse(fs.readFileSync(path.join(dir,'host-result.json')))
      assert.equal(result.status,'passed')
      assert.equal(result.positive,expected)
      assert.match(result.negative,/NO_ACTIVE_DOCUMENT/)
      record.host=result
      if (variant!=='debug') {
        const manifest=JSON.parse(fs.readFileSync(path.join(dir,'package.json')))
        delete manifest.private
        manifest.description='Report the active document using the Koka SDK.'
        const product=path.join(dir,'document-report-'+variant+'.vsix')
        const entries={
          'README.md':fs.readFileSync(path.join(source,'README.md')),
          'ThirdPartyNotices.txt':fs.readFileSync(path.join(root,'apps/stella/licenses/Koka.txt')),
        }
        for (const file of ['extension.cjs','sdk/host.cjs','sdk/language-session.cjs',
          ...fs.readdirSync(generated).filter(v=>v.endsWith('.mjs')).map(v=>'generated/'+v)]) entries[file]=fs.readFileSync(path.join(dir,file))
        packVsix(product,manifest,entries)
        const driver=path.join(dir,'driver')
        fs.mkdirSync(driver)
        fs.writeFileSync(path.join(driver,'extension-root.txt'),location)
        fs.copyFileSync(path.join(dir,'sample.stella'),path.join(driver,'sample.stella'))
        fs.copyFileSync(path.join(source,'installed-test.cjs'),path.join(driver,'installed-test.cjs'))
        fs.writeFileSync(path.join(driver,'package.json'),JSON.stringify({name:'document-test-driver',publisher:'local',version:'0.0.1',engines:{vscode:'^1.148.0'}}))
        invoke([cli,...base,'--install-extension',product,'--force'],{ELECTRON_RUN_AS_NODE:'1'})
        record.installedProfileShutdown = await test([...base,...flags,'--extensionDevelopmentPath='+driver,'--extensionTestsPath='+path.join(driver,'installed-test.cjs')],path.join(driver,'installed-result.json'))
        const result=JSON.parse(fs.readFileSync(path.join(driver,'installed-result.json')))
        assert.equal(result.status,'passed');assert.equal(result.value,expected)
        record.installed=result
        record.vsixSha256=sha(fs.readFileSync(product))
      }
    }
    receipts.push(record)
  }
  const result={sdkSha256:pins['0.10.1'],checks:receipts}
  if (reportFile) fs.writeFileSync(reportFile,JSON.stringify(result,null,2)+'\n')
  console.log('Passed document-command variants: '+receipts.map(v=>v.variant).join(', '))
} finally {fs.rmSync(work,{recursive:true,force:true})}
