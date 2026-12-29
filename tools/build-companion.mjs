import {resolveCompiler} from './compiler.mjs'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import {createRequire} from 'node:module'
import {readTar, extractSdk} from './archives.mjs'
import currentGeneration from '../apps/stella/scripts/generation.cjs'
import {packVsix} from './vsix.mjs'
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const target = process.argv[2]
if (!['terms','learning'].includes(target)) throw Error('Expected terms or learning')
const terms = target === 'terms'
const source = path.join(root, terms ? 'examples/terms' : 'apps/koka-learning')
const release = path.join(root,'outputs/release')
const manifest = JSON.parse(fs.readFileSync(path.join(source,'package.json')))
const compiler = resolveCompiler()
const temp = fs.mkdtempSync(path.join(os.tmpdir(),'koka-companion-'))
const runtime = path.join(temp,'koka')
const entries = {}
function add(name, file) {entries[name] = fs.readFileSync(file)}
function compile(entry, dirs) {
  execFileSync(compiler,['--target=jsnode','-j1','-O2','-v0','--library',
    ...dirs.map(dir=>'--include='+dir),'--outputdir='+runtime,path.join(source,entry)],{stdio:'inherit'})
}
try {
  const pins = JSON.parse(fs.readFileSync(path.join(root,'tools/sdk-pins.json')))
  const version = terms ? '0.10.1' : '0.2.1'
  const sdk = await extractSdk(path.join(release,'koka-vscode-sdk-'+version+'.tgz'),temp,pins[version],version)
  add('README.md',path.join(source,'README.md'))
  if (terms) {
    const server = path.join(temp,'server')
    const files = await readTar(path.join(release,'stella-server-sdk-0.2.2.tar.gz'),
      '7bb7a21a1caad934e6a11629f27b82179ce66a6faa76a2f907b7b15227638944',
      name => ['server.cjs','stella/server/hover.kk'].includes(name))
    for (const [name,bytes] of files) {
      const file = path.join(server,name)
      fs.mkdirSync(path.dirname(file),{recursive:true})
      fs.writeFileSync(file,bytes)
    }
    for (const name of ['sample.terms','model.kk','guide-command.kk']) add(name,path.join(source,name))
    compile('model.kk',[source,server])
    compile('guide-command.kk',[source,sdk])
    const require = createRequire(path.join(root,'apps/stella/package.json'))
    const sdkAdapter = {
      name:'vscode-sdk',
      setup(build) {
        build.onResolve({filter:/^@koka-vscode\/sdk$/},()=>({path:'host.cjs',namespace:'vscode-sdk'}))
        build.onResolve({filter:/^\.\/language-session\.cjs$/,namespace:'vscode-sdk'},()=>({path:'language-session.cjs',namespace:'vscode-sdk'}))
        build.onResolve({filter:/^node:/,namespace:'vscode-sdk'},args=>({path:args.path,external:true}))
        build.onLoad({filter:/\.cjs$/,namespace:'vscode-sdk'},args=>({contents:fs.readFileSync(path.join(sdk,args.path),'utf8'),loader:'js'}))
      },
    }
    const bundle = await require('esbuild').build({absWorkingDir:root,preserveSymlinks:true,bundle:true,entryPoints:[path.join(source,'extension.cjs')],
      write:false,platform:'node',format:'cjs',target:'node20',external:['vscode'],
      plugins:[sdkAdapter],
      nodePaths:[path.join(root,'apps/stella/node_modules')],legalComments:'eof'})
    entries['dist/extension.cjs'] = bundle.outputFiles[0].contents
    add('dist/main.cjs',path.join(source,'main.cjs'))
    add('dist/server-sdk.cjs',path.join(server,'server.cjs'))
    add('ThirdPartyNotices.txt',path.join(currentGeneration(),'assets/ThirdPartyNotices.txt'))
  } else {
    compile('notes.kk',[source,sdk])
    for (const name of ['extension.cjs','signature.cjs','effects.kk']) add(name,path.join(source,name))
    for (const name of fs.readdirSync(path.join(source,'practice'),{recursive:true}).sort()) {
      if (name.endsWith('.kk')) add('practice/'+name.split(path.sep).join('/'),path.join(source,'practice',name))
    }
    for (const name of ['host.cjs','language-session.cjs']) add('sdk/'+name,path.join(sdk,name))
    add('ThirdPartyNotices.txt',path.join(root,'apps/stella/licenses/Koka.txt'))
  }
  for (const name of fs.readdirSync(runtime).sort()) {
    if (name.endsWith('.mjs')) add((terms?'dist/':'')+'koka/'+name,path.join(runtime,name))
  }
  packVsix(path.join(release,manifest.name+'-'+manifest.version+'.vsix'),manifest,entries)
} finally {fs.rmSync(temp,{recursive:true,force:true})}
