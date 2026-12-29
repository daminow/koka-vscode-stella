import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {sha} from './archives.mjs'

const {GITHUB_ACTIONS,RUNNER_TEMP,GITHUB_SHA}=process.env
if(GITHUB_ACTIONS!=='true'||!RUNNER_TEMP||!GITHUB_SHA) throw Error('Run only on GitHub Actions')
const win=process.platform==='win32'
const version=process.argv[2]
const versions={
  '1.110.1':['738d5eb9412d4ae776096ea25e3a880c0f0f61ea4185e8bafd863e56b64e4528','56f6a719df2de015b11363b6496dfdb58eba47eff7ed6161b032ec93060631a3'],
  '1.150.0':['8c9d11299e55e46248c344542a9aa0b4943297ff06665fed4c3033b1c6e30f01','31a90ddefe68a95eb6164aa6e34e9fcbf565ca0fd500f9135fc85629ff1a8a33']
}
assert.ok(Object.hasOwn(versions,version))
assert.equal(process.platform+'-'+process.arch,win?'win32-x64':'darwin-arm64')
const temp=fs.mkdtempSync(path.join(RUNNER_TEMP,'host-'))
const reports=path.resolve('host-reports')
fs.mkdirSync(reports)
function run(program,...args) {
  execFileSync(program,args,{stdio:'inherit',windowsHide:true})
}
const node=(...args)=>run(process.execPath,...args)
function download(name,url,digest) {
  const file=path.join(temp,name)
  run(win?'curl.exe':'curl','-fsSL','--proto','=https','--retry','3','--max-time','210','--compressed','-o',file,url)
  assert.equal(sha(fs.readFileSync(file)),digest,name)
  return file
}
const zip=download('editor.zip','https://update.code.visualstudio.com/'+version+'/'+(win?'win32-x64-archive':'darwin-arm64')+'/stable',versions[version][win?0:1])
const editor=path.join(temp,win?'code':'Visual Studio Code.app')
if(win){
  fs.mkdirSync(editor)
  run('tar.exe','-xf',zip,'-C',editor)
} else run('ditto','-x','-k',zip,temp)
const platform=win?'windows-x64':'macos-arm64'
const archive=download('koka.tar.gz','https://github.com/koka-lang/koka/releases/download/v3.2.9/koka-v3.2.9-'+platform+'.tar.gz',
  win?'dabee57131f1ddc8eb23282f10f43bfd9dc386803a46f4ff357ccf65fe98ea74':'b71fe2237b5f6b11116e296497b9756136a6d2a2514dcbf022aa9f620f04c088')
const tools=path.join(temp,'koka')
fs.mkdirSync(tools)
run(win?'tar.exe':'tar','-xzf',archive,'-C',tools)
const compilers=fs.readdirSync(tools,{recursive:true}).map(f=>path.join(tools,f)).filter(f=>path.basename(f)===(win?'koka.exe':'koka') && fs.statSync(f).isFile())
assert.equal(compilers.length,1)
process.env.KOKA_COMPILER=compilers[0]
const failures=[]
function check(name,work){
  console.log('::group::'+name)
  try {work()} catch(error) {
    failures.push(name)
    console.error('::error::Failed '+name)
    console.error(error.message)
  } finally {console.log('::endgroup::')}
}
const products={examples:'commit-subject-0.1.0',editor:'editor-effect-example-0.1.3',terms:'koka-terms-0.2.2',todo:'todo-studio-0.1.1',learning:'koka-learning-0.2.2'}
const cases=['todo','examples','stella','restricted','reference-definitions','editor','terms','learning']
if(version==='1.150.0') cases.push('old-server')
for(const kind of cases) check(kind,()=>{
  if(kind==='learning'){
    process.env.KOKA_OFFICIAL_VSIX=download('language.vsix','https://marketplace.visualstudio.com/_apis/public/gallery/publishers/koka/vsextensions/language-koka/3.2.3/vspackage','720527dc355a50c916faf9d4d78484b8df3134da86c77a3134a13ecec716ffdc')
  }
  node('tools/test-installed.mjs',editor,'outputs/release/'+(products[kind]||'stella-koka-0.4.4')+'.vsix',kind,path.join(reports,kind+'-'+version+'.json'))
})
if(version==='1.150.0'){
  check('lifecycle',()=>node('apps/stella/test/run-lifecycle.mjs',editor,path.join(reports,'lifecycle.json')))
  check('document command',()=>node('examples/document-command/check.mjs',editor,path.join(reports,'document-command.json')))
}
check('editor example',()=>{node('examples/editor-effect/build.mjs');node('--test','examples/editor-effect/test.mjs')})
check('receipt verification',()=>node('verification/check-hosts.mjs',reports,process.platform,version))
assert.deepEqual(failures,[])
if(version==='1.150.0'){
  const read=name=>JSON.parse(fs.readFileSync(path.join(reports,name+'.json')))
  const life=read('lifecycle'), consumer=read('document-command')
  assert.equal(life.vscode,version)
  assert.equal(life.sdkSha256,consumer.sdkSha256)
  assert.deepEqual(consumer.checks.map(row=>row.variant),['debug','release','revised'])
  for(const row of consumer.checks){
    assert.equal(row.host.vscode,version)
    if(row.variant!=='debug'){
      assert.equal(row.installed.vscode,version)
      assert.equal(row.installed.value,row.host.positive)
    }
  }
  assert.notEqual(consumer.checks[1].installed.value,consumer.checks[2].installed.value)
}
fs.writeFileSync(path.join(reports,'run.json'),JSON.stringify({
  commit:GITHUB_SHA,version,platform:process.platform,arch:process.arch,
  editorSha256:versions[version][win?0:1],checks:cases
},null,2))
