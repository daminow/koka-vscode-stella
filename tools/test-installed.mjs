import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {fileURLToPath} from 'node:url'
import {editorProcess} from './host.mjs'
import {createHash} from 'node:crypto'
import {referenceFiles} from './archives.mjs'
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const [appArg,vsixArg,kind='editor',reportFile] = process.argv.slice(2)
const examples = kind === 'examples'
const todo = kind === 'todo'
const learning = kind === 'learning'
const stella = ['stella','restricted','reference-definitions','old-server'].includes(kind)
if (!appArg || !vsixArg || !(stella || ['terms','editor','learning','todo','examples'].includes(kind))) throw Error('Usage: node tools/test-installed.mjs EDITOR_DIR VSIX editor|terms|todo|examples|stella|restricted|reference-definitions|old-server [REPORT]')
const app = path.resolve(appArg), vsix = path.resolve(vsixArg)
const work = fs.mkdtempSync(path.join(process.platform==='darwin'?'/tmp':os.tmpdir(),'koka-install-'))
const {cli,invoke,test} = editorProcess(app,work)
const ext = path.join(work,'ext'), profile=path.join(work,'profile'), driver=path.join(work,'driver'), fixture=path.join(work,'fixture')
for (const dir of [ext,path.join(profile,'User'),driver,fixture]) fs.mkdirSync(dir,{recursive:true})
const example = path.join(root,todo?'examples/todo-studio':kind==='editor'?'examples/editor-effect':learning?'apps/koka-learning':'examples/terms')
if (stella) {
  for (const name of ['identity.stella','references.stella']) fs.copyFileSync(path.join(root,'apps/stella/test/fixtures',name),path.join(fixture,name))
  fs.copyFileSync(path.join(root,'docs/ru/stella/lessons/01-first.stella'),path.join(fixture,'01-first.stella'))
  for (const name of ['driver.cjs','package.json','host.cjs']) fs.copyFileSync(path.join(root,'apps/stella/test/driver',name),path.join(driver,name))
  if (kind==='restricted' || kind==='reference-definitions') fs.writeFileSync(path.join(fixture,kind),'')
} else if (examples) {
  fs.writeFileSync(path.join(fixture,'draft.txt'),'Fix login')
  fs.writeFileSync(path.join(fixture,'sample.todo.txt'),'project +work\n[]Call Lee')
  fs.copyFileSync(path.join(root,'tools/examples-host.cjs'),path.join(driver,'test.cjs'))
  fs.writeFileSync(path.join(driver,'package.json'),JSON.stringify({name:'examples-test-driver',publisher:'local',version:'0.0.1',engines:{vscode:'^1.110.1'}}))
} else {
  if(todo) fs.copyFileSync(path.join(example,'projects.todo.txt'),path.join(fixture,'projects.todo.txt'))
  const sample = todo?'today.todo.txt':kind==='editor'?'lesson.kk':learning?'effects.kk':'sample.terms'
  fs.copyFileSync(path.join(example,kind==='editor'?'fixture':'',sample),path.join(fixture,sample))
  fs.copyFileSync(path.join(example,kind==='editor'?'host-test.cjs':learning?'test/host.cjs':'host.cjs'),path.join(driver,'test.cjs'))
  fs.writeFileSync(path.join(driver,'package.json'),JSON.stringify({name:'host-test-driver',publisher:'local',version:'0.0.1',engines:{vscode:'^1.110.1'}}))
}
fs.writeFileSync(path.join(profile,'User/settings.json'),JSON.stringify({'telemetry.telemetryLevel':'off','extensions.autoUpdate':false,'update.mode':'none','workbench.startupEditor':'none','security.workspace.trust.startupPrompt':'never','editor.inlineSuggest.enabled':false,'stellaKoka.definitionEngine':kind==='reference-definitions'?'reference-0.1.3':'bundled'}))
if (learning) {
  if (!process.env.KOKA_COMPILER || !process.env.KOKA_OFFICIAL_VSIX) throw Error('Set KOKA_COMPILER and KOKA_OFFICIAL_VSIX')
  fs.writeFileSync(path.join(driver,'package.json'),JSON.stringify({name:'host-test-driver',publisher:'local',version:'0.0.1',engines:{vscode:'^1.110.1'},main:'./runner.cjs',activationEvents:['onStartupFinished']}))
  fs.writeFileSync(path.join(driver,'runner.cjs'), "exports.activate = () => { require('./test.cjs').run().catch(error => console.error(error)); };\n")
  const official = fs.readFileSync(process.env.KOKA_OFFICIAL_VSIX)
  if (createHash('sha256').update(official).digest('hex') !== '720527dc355a50c916faf9d4d78484b8df3134da86c77a3134a13ecec716ffdc') throw Error('Unexpected official VSIX')
  const settings = path.join(profile,'User/settings.json')
  fs.writeFileSync(settings,JSON.stringify({...JSON.parse(fs.readFileSync(settings)),
    'koka.languageServer.compiler':fs.realpathSync(process.env.KOKA_COMPILER),
    'koka.languageServer.compilerArguments':['--target=jsnode','-j1']}))
  const samples = path.join(profile,'User/globalStorage/koka.language-koka/v3.2.9/samples')
  fs.mkdirSync(samples,{recursive:true})
  fs.copyFileSync(path.join(fixture,'effects.kk'),path.join(samples,'effects.kk'))
}
const base = ['--user-data-dir='+profile,'--extensions-dir='+ext]
const receipt = learning ? path.join(driver,'report.json') : path.join(fixture,todo?'todo-result.json':kind==='terms'?'terms-result.json':'result.json')
if (learning) invoke([cli,...base,'--install-extension',process.env.KOKA_OFFICIAL_VSIX,'--force'],{ELECTRON_RUN_AS_NODE:'1'})
const packages=examples ? ['commit-subject','git-helper','markdown-tools','todo-format','todo-doctor','todo-tags','todo-projects']
  .map(name=>path.join(path.dirname(vsix),name+'-0.1.0.vsix')) : [vsix]
if(examples && packages[0]!==vsix) throw Error('Expected the commit-subject package first')
invoke([cli,...base,...packages.flatMap(file=>['--install-extension',file]),'--force'],{ELECTRON_RUN_AS_NODE:'1'})
if (kind==='old-server') {
  const candidates = fs.readdirSync(ext).filter(p=>p.startsWith('stella-koka.stella-koka-'))
  if (candidates.length!==1) throw Error('Expected one installed Stella')
  fs.writeFileSync(path.join(ext,candidates[0],'dist/server.cjs'),referenceFiles(root)['extension/out/language/main.cjs'])
  fs.writeFileSync(path.join(fixture,'reference'),'')
}
const profileShutdown = await test([...base,...(kind==='restricted'?[]:['--disable-workspace-trust']),'--disable-telemetry','--skip-welcome','--skip-release-notes','--extensionDevelopmentPath='+driver,...(learning?[]:['--extensionTestsPath='+path.join(driver,stella?'host.cjs':'test.cjs')]),fixture],receipt,{KOKA_INSTALLED_ROOT:ext,KOKA_TEST_RECEIPT:receipt})
const report = JSON.parse(fs.readFileSync(receipt))
if (report.error || !report.checks?.length) throw Error('Extension host verification failed: '+JSON.stringify(report))
if (learning) {
  report.officialVsixSha256=createHash('sha256').update(fs.readFileSync(process.env.KOKA_OFFICIAL_VSIX)).digest('hex')
  report.compilerSha256=createHash('sha256').update(fs.readFileSync(process.env.KOKA_COMPILER)).digest('hex')
}
if(examples) report.packageHashes=Object.fromEntries(packages.map(file=>[path.basename(file),createHash('sha256').update(fs.readFileSync(file)).digest('hex')]))
report.profileShutdown = profileShutdown
report.vsixSha256 = createHash('sha256').update(fs.readFileSync(vsix)).digest('hex')
console.log(JSON.stringify(report))
if (reportFile) fs.mkdirSync(path.dirname(reportFile),{recursive:true})
if (reportFile) fs.writeFileSync(reportFile,JSON.stringify(report,null,2)+'\n')
fs.rmSync(work,{recursive:true,force:true})
