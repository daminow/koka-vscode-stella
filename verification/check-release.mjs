import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {unzipSync} from 'fflate'
import {sha} from '../tools/archives.mjs'
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url))), release=path.join(root,'outputs/release')
const [dirArg,winDir] = process.argv.slice(2)
if(!dirArg) throw Error('Expected macOS and browser reports directory; pass Windows reports for cross-platform acceptance')
const directory=path.resolve(dirArg)
const read=name=>fs.readFileSync(path.join(release,name))
const receipt=name=>JSON.parse(fs.readFileSync(path.join(directory,name)))
function verify(script,...args) {execFileSync(process.execPath,[path.join(root,script),...args],{cwd:root,stdio:'inherit'})}
verify('tools/verify-artifacts.mjs')
verify('verification/check-hosts.mjs',directory,'darwin')
if(winDir) verify('verification/check-hosts.mjs',path.resolve(winDir),'win32')
verify('verification/check-playground.mjs',directory)
const vsix=read('stella-koka-0.4.4.vsix'), contents=unzipSync(vsix)
const server=receipt('packaged-server.json'), sdk=sha(read('koka-vscode-sdk-0.10.1.tgz'))
assert.equal(server.vsixSha256,sha(vsix))
assert.equal(server.serverSha256,sha(contents['extension/dist/server.cjs']))
assert.equal(server.order.serverSha256,server.serverSha256)
assert.equal(server.order.status,'passed')
assert.equal(server.order.cycles.length,3)
assert.equal(server.lessons.lessons,3)
const life=receipt('lifecycle.json')
assert.equal(life.extensionSha256,sha(contents['extension/dist/extension.cjs']))
assert.equal(life.sdkSha256,sdk)
assert.equal(life.status,'passed')
assert.equal(life.fixtureServerSha256,sha(fs.readFileSync(path.join(root,'apps/stella/test/fixtures/lifecycle-server.cjs'))))
assert.equal(life.checks.staleDiagnosticsRejected,'passed')
assert.equal(life.checks.cleanRestartCycles,20)
verify('tools/host-cleanup.test.cjs')
const modified=receipt('document-command.json')
assert.equal(modified.sdkSha256,sdk)
const variants=modified.checks.filter(row=>row.installed)
assert.deepEqual(variants.map(row=>row.variant),['release','revised'])
assert.notEqual(variants[0].installed.value,variants[1].installed.value)
for(const row of variants) {
  assert.equal(row.installed.status,'passed')
  assert.equal(row.host.positive,row.installed.value)
}
verify('apps/stella/test/sdk-surface.mjs')
verify('examples/server-consumer/check.mjs')
verify('verification/audit-delivery.mjs')
console.log('Verified release platforms: '+(winDir?'macOS arm64, Windows x64':'macOS arm64'))
