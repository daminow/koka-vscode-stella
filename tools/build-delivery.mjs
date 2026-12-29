import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import {extractSdk} from './archives.mjs'
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'sdk-consumer-'))
const pins=JSON.parse(fs.readFileSync(path.join(root,'tools/sdk-pins.json')))
function run(script,args=[],env={}) {
  execFileSync(process.execPath,[path.join(root,script),...args],{cwd:root,stdio:'inherit',env:{...process.env,...env}})
}
try {
  run('tools/pack-sdk.mjs')
  run('tools/pack-server.mjs')
  run('tools/pack-starter.mjs')
  const sdk=await extractSdk(path.join(root,'outputs/release/koka-vscode-sdk-0.10.1.tgz'),temp,pins['0.10.1'],'0.10.1')
  run('tools/verify-archive.mjs')
  run('tools/test-command.mjs',['--build'])
  run('tools/test-multi.mjs',['--build'])
  run('tools/test-selection.mjs',['--build'])
  run('tools/test-save.mjs',['--build'])
  run('tools/test-diagnostics.mjs',['--build'])
  run('tools/test-assist.mjs',['--build'])
  run('tools/test-symbols.mjs',['--build'])
  run('tools/test-suite.mjs',['--build'])
  run('apps/stella/scripts/build.cjs')
  run('apps/stella/scripts/package.mjs')
  run('apps/stella/playground/build.cjs')
  run('tools/build-companion.mjs',['terms'])
  run('tools/build-companion.mjs',['learning'])
  run('examples/editor-effect/build.mjs',[],{KOKA_SDK_DIR:sdk})
  run('examples/editor-effect/test.mjs')
  run('examples/editor-effect/package.mjs')
  run('tools/verify-artifacts.mjs')
} finally {fs.rmSync(temp,{recursive:true,force:true})}
