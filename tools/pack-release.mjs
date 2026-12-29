import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {zipSync,unzipSync} from 'fflate'
import {sha} from './archives.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
const read=name=>fs.readFileSync(path.join(root,name))
const version=JSON.parse(read('apps/stella/package.json')).version
const stella='stella-koka-'+version+'.vsix'
const checker='stella-check-'+version+'.cjs'
const starter='Koka-Starter.zip'
const browser='stella-playground.html'
const files={}
const add=name=>{files[name]=read('outputs/release/'+name)}
for(const name of [stella,checker,browser,starter,'koka-vscode-sdk-0.10.1.tgz','stella-server-sdk-0.2.2.tar.gz',
  'koka-learning-0.2.2.vsix','koka-terms-0.2.2.vsix','editor-effect-example-0.1.3.vsix']) add(name)
for(const example of ['Commit-Subject','Git-Helper','Markdown-Tools','Todo-Format','Todo-Doctor','Todo-Tags','Todo-Projects','Todo-Studio']){
  const name=example.toLowerCase()
  const config=JSON.parse(read('examples/'+name+'/command.json'))
  assert.equal(config.name,name)
  add(name+'-'+config.version+'.vsix')
  add(example+'.zip')
}
const packaged=unzipSync(files[stella])
const lessons=['README.md','01-first.md','02-return-type.md','03-names.md','errors.md',
  'lessons/01-first.stella','lessons/02-return-type.stella','lessons/03-names.stella']
const classroom={}
for(const name of lessons){
  classroom[name]=read('docs/ru/stella/'+name)
  assert.deepEqual(classroom[name],Buffer.from(packaged['extension/assets/learn/'+name]))
}
for(const name of ['Stella-LICENSE.txt','Reference-Stella-LICENSE.txt','ThirdPartyNotices.txt']){
  files[name]=Buffer.from(packaged['extension/assets/'+name])
  assert.ok(files[name].length)
  classroom[name]=files[name]
}
for(const name of [stella,checker,browser]) classroom[name]=files[name]
function bundle(folder,entries){
  const archive={}
  for(const name of Object.keys(entries).sort()){
    assert.match(name,/^(?:lessons\/)?[a-zA-Z0-9._-]+$/)
    archive[folder+'/'+name]=entries[name]
  }
  const bytes=zipSync(archive,{level:6,mtime:new Date(2000,0,1)})
  const extracted=unzipSync(bytes)
  assert.deepEqual(Object.keys(extracted),Object.keys(archive))
  for(const [name,data] of Object.entries(archive)) assert.ok(Buffer.from(extracted[name]).equals(data),name)
  return bytes
}
const folder='Koka-Stella-'+version
files['Stella-Classroom-'+version+'.zip']=bundle('Stella-Classroom-'+version,classroom)
files[folder+'.zip']=bundle(folder,{...files,'README.md':read('docs/release-kit.md')})
files['SHA256SUMS.txt']=Buffer.from(Object.keys(files).sort().map(name=>sha(files[name])+'  '+name+'\n').join(''))
if(process.argv[2]){
  const dir=path.resolve(process.argv[2])
  fs.mkdirSync(dir)
  for(const [name,data] of Object.entries(files)) fs.writeFileSync(path.join(dir,name),data,{flag:'wx'})
}
console.log('Verified '+Object.keys(files).length+' release assets for '+version)
