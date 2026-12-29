import currentGeneration from './generation.cjs'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {packVsix} from '../../../tools/vsix.mjs'
const here = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const manifest = JSON.parse(fs.readFileSync(path.join(here,'package.json')))
for (const key of ['private','scripts','devDependencies']) delete manifest[key]
const generation = currentGeneration()
const inputs = {'README.md':fs.readFileSync(path.join(here,'README.md'))}
function addTree(dir) {
  for (const file of fs.readdirSync(path.join(generation,dir),{withFileTypes:true})) {
    const child = dir + '/' + file.name
    if (file.isDirectory()) addTree(child)
    else if (file.isFile()) inputs[child] = fs.readFileSync(path.join(generation,child))
  }
}
addTree('assets')
for (const name of ['extension.cjs','build.json','server.cjs','reference-0.1.3.cjs']) inputs['dist/'+name] = fs.readFileSync(path.join(generation,'dist',name))
addTree('dist/koka')
packVsix(path.join(here,'../../outputs/release', manifest.name + '-' + manifest.version + '.vsix'),manifest,inputs)

fs.copyFileSync(path.join(generation,'dist/stella-check.cjs'),path.join(here,'../../outputs/release','stella-check-'+manifest.version+'.cjs'))
