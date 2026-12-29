import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { zipSync, strToU8 } from 'fflate'

function xml(value) {
  return String(value).replace(/[&<>"']/g, ch => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&apos;'})[ch])
}

export function packVsix(out, manifest, entries) {
  const name = xml(manifest.name), version = xml(manifest.version), publisher = xml(manifest.publisher)
  const files = Object.fromEntries(Object.entries(entries).sort().map(([file, bytes]) => ['extension/' + file, bytes]))
  files['extension/package.json'] = strToU8(JSON.stringify(manifest, null, 2) + '\n')
  files['extension.vsixmanifest'] = strToU8(`<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
<Metadata><Identity Id="${name}" Version="${version}" Language="en-US" Publisher="${publisher}"/>
<DisplayName>${xml(manifest.displayName)}</DisplayName><Description>${xml(manifest.description)}</Description>
<Properties><Property Id="Microsoft.VisualStudio.Code.Engine" Value="${xml(manifest.engines.vscode)}"/></Properties></Metadata>
<Installation><InstallationTarget Id="Microsoft.VisualStudio.Code"/></Installation><Dependencies/>
<Assets><Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/>
<Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true"/></Assets></PackageManifest>`)
  const types = {vsixmanifest:'text/xml', json:'application/json', mjs:'text/javascript', cjs:'text/javascript', md:'text/markdown', txt:'text/plain', kk:'text/plain', stella:'text/plain'}
  files['[Content_Types].xml'] = strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    Object.entries(types).map(([ext, type]) => `<Default Extension="${ext}" ContentType="${type}"/>`).join('') + '</Types>')
  fs.mkdirSync(path.dirname(out), {recursive:true})
  const tmp = out + '.' + randomUUID() + '.tmp'
  try {
    fs.writeFileSync(tmp, zipSync(files, {level:9, mtime:new Date(2000,0,1)}))
    fs.renameSync(tmp, out)
  } finally { fs.rmSync(tmp, {force:true}) }
}
