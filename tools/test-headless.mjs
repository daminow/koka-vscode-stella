import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'

const root=fileURLToPath(new URL('../',import.meta.url))
// The document consumer enters installed mode only with an editor path.
// Keep every argument explicit and never forward additional command-line flags.
const groups={
  core:[
    ['--test','tools/host-cleanup.test.cjs','tools/activation.test.cjs','tools/lifecycle.test.cjs',
      'tools/terms.test.cjs','apps/stella/test/session.test.cjs'],
    ['tools/verify-archive.mjs'],['tools/verify-artifacts.mjs'],['tools/pack-release.mjs'],['verification/check-server.mjs'],
    ['tools/test-suite.mjs','--packaged'],['apps/koka-learning/test/signature.cjs'],
    ['verification/audit-delivery.mjs']
  ],
  learning:[
    ['apps/koka-learning/test/compiler-hover.mjs'],
    ['apps/koka-learning/test/practice.mjs']
  ],
  sdk:[
    ['apps/stella/test/sdk-surface.mjs'],['tools/verify-bridge.mjs'],
    ['examples/server-consumer/check.mjs'],['examples/document-command/check.mjs'],
    ['examples/editor-effect/build.mjs'],['--test','examples/editor-effect/test.mjs'],
    ['examples/editor-effect/negative-test.mjs'],['tools/test-starter.mjs']
  ],
  extensions:[
    ...['command','multi','selection','save','diagnostics','assist','symbols'].map(name=>['tools/test-'+name+'.mjs','--current']),
    ['tools/test-suite.mjs']
  ]
}
const selected=process.argv.slice(2)
if(selected.some(name=>!Object.hasOwn(groups,name))) throw Error('Expected core, learning, sdk or extensions')
for(const group of selected.length?new Set(selected):Object.keys(groups)) {
  for(const args of groups[group]) {
    console.log('Checking '+args.join(' '))
    execFileSync(process.execPath,args,{cwd:root,stdio:'inherit'})
  }
}
