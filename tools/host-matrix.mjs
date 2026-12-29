import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
const [lower,target,directory,platform=process.platform]=process.argv.slice(2)
if(!lower || !target || !directory || !['darwin','win32'].includes(platform)) throw Error('Expected lower and target editor directories and a receipt directory')
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url))), release=path.join(root,'outputs/release')
fs.mkdirSync(directory,{recursive:true})
const products={examples:'commit-subject-0.1.0.vsix',todo:'todo-studio-0.1.1.vsix',stella:'stella-koka-0.4.4.vsix',editor:'editor-effect-example-0.1.3.vsix',terms:'koka-terms-0.2.2.vsix',learning:'koka-learning-0.2.2.vsix'}
for(const [version,editor] of [['1.110.1',lower],['1.150.0',target]]) {
  const cases=['examples','todo','editor','terms','stella','restricted','reference-definitions']
  cases.push('learning')
  if (editor===target) cases.push('old-server')
  for(const kind of cases) {
    const vsix=path.join(release,products[kind] || products.stella)
    const report=path.join(directory,kind+'-'+version+'.json')
    execFileSync(process.execPath,[path.join(root,'tools/test-installed.mjs'),editor,vsix,kind,report],{stdio:'inherit',timeout:330000})
    const observed=JSON.parse(fs.readFileSync(report))
    if ((observed.version??observed.editor)!==version) throw Error('Unexpected editor version')
  }
}
execFileSync(process.execPath,[path.join(root,'verification/check-hosts.mjs'),directory,platform],{stdio:'inherit'})
