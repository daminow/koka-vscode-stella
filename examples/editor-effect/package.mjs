import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {packVsix} from '../../tools/vsix.mjs'
const here = path.dirname(fileURLToPath(import.meta.url))
const read = file => fs.readFileSync(path.join(here, file))
const metadata = JSON.parse(read('package.json'))
delete metadata.scripts
const generation = read('.runtime/current.txt').toString().trim()
if (!/^generation-[0-9a-f]{64}$/.test(generation)) throw Error('Invalid compiled generation')
const runtime = path.join(here, '.runtime', generation)
const entries = {'extension.cjs': read('extension.cjs'), 'README.md': read('README.md'),
  'ThirdPartyNotices.txt': read('../../apps/stella/licenses/Koka.txt'), '.runtime/current.txt':Buffer.from('generation-release')}
for (const name of fs.readdirSync(runtime).sort()) {
  if (name.endsWith('.mjs') || ['host.cjs','language-session.cjs'].includes(name)) entries['.runtime/generation-release/' + name] = fs.readFileSync(path.join(runtime,name))
}
for (const name of ['entry.mjs', 'host.cjs', 'language-session.cjs']) {
  if (!entries['.runtime/generation-release/' + name]) throw Error('Missing ' + name + '. Run npm run build:example.')
}
packVsix(path.join(here, '../../outputs/release', metadata.name + '-' + metadata.version + '.vsix'), metadata, entries)
