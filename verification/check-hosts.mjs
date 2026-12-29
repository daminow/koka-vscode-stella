import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {unzipSync} from 'fflate'
import {sha} from '../tools/archives.mjs'
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url))), release=path.join(root,'outputs/release')
const [dirArg,platform,selected] = process.argv.slice(2)
if(!dirArg || !['darwin','win32'].includes(platform)) throw Error('Usage: node verification/check-hosts.mjs REPORT_DIRECTORY darwin|win32')
const dir=path.resolve(dirArg)
const read=name=>fs.readFileSync(path.join(release,name))
const versions=['1.110.1','1.150.0']
const build=read('stella-koka-0.4.4.vsix'), packed=unzipSync(build)
const sdk=sha(read('koka-vscode-sdk-0.10.1.tgz'))
const binaries={examples:'commit-subject-0.1.0.vsix',todo:'todo-studio-0.1.1.vsix',editor:'editor-effect-example-0.1.3.vsix',terms:'koka-terms-0.2.2.vsix',learning:'koka-learning-0.2.2.vsix'}
if(selected) assert.ok(versions.includes(selected))
for(const version of selected?[selected]:versions) {
  const cases=['examples','todo','stella','restricted','reference-definitions','editor','terms']
  cases.push('learning')
  if (version===versions[1]) cases.push('old-server')
  for(const kind of cases) {
    const file=path.join(dir,kind+'-'+version+'.json')
    const result=JSON.parse(fs.readFileSync(file))
    assert.equal(result.version??result.editor,version,file)
    assert.equal(result.platform,platform,file)
    assert.equal(result.vsixSha256,sha(binaries[kind]?read(binaries[kind]):build),file)
    let checks
    if(kind==='examples') {
      checks=['commit-subject','git-helper','markdown-tools','todo-format','todo-doctor','todo-tags','todo-projects']
      for(const name of checks){
        const vsix=name+'-0.1.0.vsix'
        assert.equal(result.packageHashes[vsix],sha(read(vsix)),vsix)
      }
    }
    else if(kind==='todo') checks=['activation','diagnostics','quick-fix','stale-fix','format-on-save','commands',
      'multi-selection','completion','hover','definition','references','workspace-rename','unsaved-edit']
    else if(kind==='editor') checks=['active-document','no-editor']
    else if(kind==='terms') checks=['hover','definition','diagnostics','unsaved-edit','limit-and-recovery','packaged-guide']
    else if(kind==='learning') {
      assert.equal(result.official,'3.2.3')
      assert.equal(result.officialVsixSha256,'720527dc355a50c916faf9d4d78484b8df3134da86c77a3134a13ecec716ffdc')
      assert.match(result.compilerSha256,/^[a-f0-9]{64}$/)
      checks=['official-pure-signature','compiler-console-effect','user-defined-effect','offline-guide']
    }
    else {
      assert.equal(result.architecture,platform==='win32'?'x64':'arm64')
      assert.equal(result.sdkSha256,sdk)
      assert.equal(result.serverSha256,sha(packed[kind==='old-server'?'extension/dist/reference-0.1.3.cjs':'extension/dist/server.cjs']))
      checks=['installed-extension','stella-snippet','textmate-keyword']
      if(kind==='restricted') {
        assert.equal(result.trusted,false)
        checks.push('restricted-start-refused','zero-server-processes')
      } else if (kind==='old-server') {
        checks.push('one-server-process','definition','reference-server-compatibility')
      } else {
        assert.equal(result.trusted,true)
        assert.notEqual(result.bufferDigest,result.diskDigest)
        checks.push('one-server-process','definition','type-error-range','hover-Nat-Bool','stale-selection-refused','unsaved-restart','utf16-tree-selection','symbol-references','symbol-references-unsaved','offline-learning-guide','diagnostic-help-link','first-lesson-hover')
        if(kind==='reference-definitions') checks.push('reference-definitions-with-packaged-types','reference-definition-unsaved-restart')
      }
    }
    for(const check of checks) assert.ok(result.checks.includes(check),file+' missing '+check)
  }
}
console.log('Verified installed '+platform+' receipts for '+(selected||'both editor versions'))
