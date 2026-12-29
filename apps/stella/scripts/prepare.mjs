import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {extractSdk, readTar, referenceFiles} from '../../../tools/archives.mjs'
const scripts = path.dirname(fileURLToPath(import.meta.url))
const project = path.resolve(scripts,'../../..')
const commit = '313051f622fefa8512c21ce1c7d1a4adfbaddd2c'
const digest = '6b8d57d3e3ff187cea0d062e32738bd51a8c64aea03beb6a3341af6a2612681f'
const fixed = ['LICENSE','langium-config.json','language-configuration.json','snippets/snippets.json','src/utils.ts']
const patchFile = path.join(scripts,'upstream-patches.json')

function replaceOnce(text, before, after) {
  if (text.split(before).length !== 2) throw Error('Unsupported upstream Stella source')
  return text.replace(before, () => after)
}

export async function prepareUpstream(file, directory) {
  const prefix = 'stella-experiment-' + commit + '/'
  const entries = await readTar(file, digest, name => {
    const rel = name.slice(prefix.length)
    return name.startsWith(prefix) && (fixed.includes(rel) || rel.startsWith('src/language/') || rel === 'syntaxes/stella.tmLanguage.json')
  })
  for (const [name,bytes] of entries) {
    const rel = name.slice(prefix.length), dest = path.join(directory,rel)
    fs.mkdirSync(path.dirname(dest), {recursive:true})
    let content = bytes
    if (rel === 'src/language/stella.langium') {
      // The pinned grammar declares a string token that no production consumes.
      const unused = bytes.toString().match(/^terminal STRING: .+;$/m);
      if (!unused) throw Error('Unexpected Stella grammar');
      content = replaceOnce(bytes.toString(), unused[0], '');
    } else if (rel === 'src/language/stella-module.ts') {
      content = 'import { DefaultDefinitionProvider, DefaultReferencesProvider } from "langium/lsp";\n' +
        replaceOnce(bytes.toString(),'    lsp: {\n','    lsp: {\n      DefinitionProvider: s => new DefaultDefinitionProvider(s),\n      ReferencesProvider: s => new DefaultReferencesProvider(s),\n')
    } else if (rel === 'src/language/type-system/stella-type-checker.ts') {
      content = JSON.parse(fs.readFileSync(patchFile)).reduce((text,[a,b]) => replaceOnce(text,a,b),bytes.toString())
    }
    fs.writeFileSync(dest,content)
  }
}

export function prepareReference(output, assets) {
  const entries = referenceFiles(project)
  fs.writeFileSync(path.join(output,'reference-0.1.3.cjs'),entries['extension/out/language/main.cjs'])
  fs.writeFileSync(path.join(assets,'Reference-Stella-LICENSE.txt'),entries['extension/LICENSE.txt'])
}

export async function prepareSdk(archive, target, digest) {
  const verify = JSON.parse(fs.readFileSync(path.join(project,'tools/sdk-pins.json')))
  const version = Object.keys(verify).find(key=>verify[key] === digest)
  if (!version) throw Error('SDK archive does not match a pinned version')
  return extractSdk(archive,target,digest,version)
}
