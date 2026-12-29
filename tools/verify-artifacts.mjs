import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {unzipSync} from 'fflate'
import {sha,readTar} from './archives.mjs'
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const release = path.join(root,'outputs/release')
const pins = JSON.parse(fs.readFileSync(path.join(root,'tools/sdk-pins.json')))
assert.equal(sha(fs.readFileSync(path.join(release,'koka-vscode-sdk-0.2.1.tgz'))),pins['0.2.1'])
assert.equal(sha(fs.readFileSync(path.join(release,'koka-vscode-sdk-0.2.2.tgz'))),pins['0.2.2'])
assert.equal(sha(fs.readFileSync(path.join(release,'koka-vscode-sdk-0.3.0.tgz'))),pins['0.3.0'])
const serverSdk=await readTar(path.join(release,'stella-server-sdk-0.2.2.tar.gz'),
  '7bb7a21a1caad934e6a11629f27b82179ce66a6faa76a2f907b7b15227638944',()=>true)
assert.deepEqual([...serverSdk.keys()].sort(),['README.md','package.json','server.cjs','stella/server/hover.kk'])
for(const [name,bytes] of serverSdk)
  assert.deepEqual(bytes,fs.readFileSync(path.join(root,'packages/stella-server-sdk',name)),name)
const toolchain = JSON.parse(fs.readFileSync(path.join(release,'toolchain.json')))
assert.equal(toolchain.lockfileSha256,sha(fs.readFileSync(path.join(root,'apps/stella/package-lock.json'))))
const starter = unzipSync(fs.readFileSync(path.join(release,'Koka-Starter.zip')))
for (const name of ['preview.mjs','examples/editor-effect/preview.mjs','packages/vscode-sdk/vscode/editor.kk','examples/editor-effect/lesson.kk','examples/editor-effect/entry.kk',
  'examples/editor-effect/build.mjs','packages/vscode-sdk/host.cjs','tools/compiler.mjs']) {
  assert.deepEqual(Buffer.from(starter['Koka-Starter/'+name]),fs.readFileSync(path.join(root,name)))
}
for (const project of ['apps/stella','examples/terms','examples/editor-effect','apps/koka-learning']) {
  const pkg = JSON.parse(fs.readFileSync(path.join(root,project,'package.json')))
  const name = pkg.name+'-'+pkg.version+'.vsix'
  const bytes = fs.readFileSync(path.join(release,name)), entries = unzipSync(bytes)
  const files = Object.keys(entries)
  const manifest = JSON.parse(Buffer.from(entries['extension/package.json']).toString())
  assert.equal(manifest.version,pkg.version)
  assert.equal(manifest.publisher,pkg.publisher)
  assert.ok(entries['extension/'+manifest.main.replace(/^\.\//,'')])
  assert.ok(files.some(s=>s.endsWith('ThirdPartyNotices.txt')))
  assert.ok(files.every(s=>!s.endsWith('.py') && !s.includes('node_modules/') && !s.endsWith('.kki')))
  for (const [, target] of Buffer.from(entries['extension/README.md']).toString().matchAll(/\]\(([^ )]+)\)/g)) {
    if (/^https?:/.test(target) || target.startsWith('#')) continue
    const child='extension/'+target.split('#')[0]
    assert.ok(entries[child] || (child.endsWith('/') && files.some(file=>file.startsWith(child))), name+' missing '+target)
  }
  if (project==='examples/terms') {
    for (const [member,source] of [['model.kk','examples/terms/model.kk'],['dist/main.cjs','examples/terms/main.cjs'],
      ['dist/server-sdk.cjs','packages/stella-server-sdk/server.cjs']]) {
      assert.deepEqual(Buffer.from(entries['extension/'+member]),fs.readFileSync(path.join(root,source)),source)
    }
  }
  if (project==='examples/editor-effect') {
    for (const name of ['host.cjs','language-session.cjs']) {
      assert.deepEqual(Buffer.from(entries['extension/.runtime/generation-release/'+name]),
        fs.readFileSync(path.join(root,'packages/vscode-sdk',name)),name)
    }
  }
  if (project==='apps/stella') {
    const guide=Buffer.from(entries['extension/README.md'])
    assert.deepEqual(guide,fs.readFileSync(path.join(root,project,'README.md')),'Repackage the updated Stella README')
    assert.ok(guide.toString().includes('koka-vscode-sdk-0.10.1.tgz'),'Check the SDK in the Stella build instructions')
    const build = JSON.parse(Buffer.from(entries['extension/dist/build.json']).toString())
    assert.equal(build.sdkSha256,pins['0.10.1'])
    assert.ok(build.modules.includes('outline.mjs'))
    for (const name of build.modules) assert.ok(entries['extension/dist/koka/'+name])
    for (const name of ['README.md','01-first.md','02-return-type.md','03-names.md','errors.md',
      'lessons/01-first.stella','lessons/02-return-type.stella','lessons/03-names.stella']) {
      assert.deepEqual(Buffer.from(entries['extension/assets/learn/'+name]),fs.readFileSync(path.join(root,'docs/ru/stella',name)))
    }
    assert.ok(files.every(name=>!/(^|\/)(?:node_modules|\.git|\.env)(?:\/|$)|\.(?:map|kki)$/.test(name)))
  }
  console.log(sha(bytes)+'  '+name)
}

const example = unzipSync(fs.readFileSync(path.join(release,'Commit-Subject.zip')))
for (const name of ['command.kk','command.json','README.md','cases.json']) {
  assert.deepEqual(Buffer.from(example['Commit-Subject/'+name]),fs.readFileSync(path.join(root,'examples/commit-subject',name)))
}
const subject = unzipSync(fs.readFileSync(path.join(release,'commit-subject-0.1.0.vsix')))
const config = JSON.parse(Buffer.from(example['Commit-Subject/command.json']).toString())
const metadata = JSON.parse(Buffer.from(subject['extension/package.json']).toString())
assert.equal(metadata.version,config.version)
assert.equal(metadata.contributes.commands[0].command,config.publisher+'.'+config.name+'.run')
assert.deepEqual(Buffer.from(subject['extension/extension.cjs']),Buffer.from(example['Commit-Subject/package/command-host.cjs']))
assert.ok(subject['extension/runtime/entry.mjs'])
assert.equal(sha(fs.readFileSync(path.join(release,'commit-subject-0.1.0.vsix'))),'c9d4c512483dcc53359bfd1fc6356d662b050845a6e805d3ee67eb40593332e0')
assert.equal(sha(fs.readFileSync(path.join(release,'koka-vscode-sdk-0.4.0.tgz'))),pins['0.4.0'])
const gitSource=unzipSync(fs.readFileSync(path.join(release,'Git-Helper.zip')))
const gitPackage=unzipSync(fs.readFileSync(path.join(release,'git-helper-0.1.0.vsix')))
for(const name of ['command.kk','command.json','README.md','cases.json']) {
  assert.deepEqual(Buffer.from(gitSource['Git-Helper/'+name]),fs.readFileSync(path.join(root,'examples/git-helper',name)))
}
for(const name of ['command-host.cjs','arguments.cjs','host.cjs','language-session.cjs']) {
  const bytes=Buffer.from(gitSource['Git-Helper/package/'+name])
  assert.deepEqual(Buffer.from(gitPackage['extension/'+(name==='command-host.cjs'?'extension.cjs':name)]),bytes)
}
const gitConfig=JSON.parse(Buffer.from(gitSource['Git-Helper/command.json']))
const gitMeta=JSON.parse(Buffer.from(gitPackage['extension/package.json']))
assert.equal(gitMeta.version,gitConfig.version)
assert.deepEqual(gitMeta.contributes.commands,gitConfig.commands.map(({id,title})=>({
  command:gitConfig.publisher+'.'+gitConfig.name+'.'+id,title
})))
assert.ok(gitPackage['extension/runtime/entry.mjs'])
assert.equal(JSON.parse(Buffer.from(gitPackage['extension/commands.json'])).length,4)
assert.equal(sha(fs.readFileSync(path.join(release,'git-helper-0.1.0.vsix'))),'60fabbb65c884660e0de0596fe883393d66d43f3ecc7782188bb82a90464079c')
assert.equal(sha(fs.readFileSync(path.join(release,'Git-Helper.zip'))),'dc4d06f1b764b27a81303600998a47907b20a6fe7587794abd88a0843fd8c2e7')
assert.equal(sha(fs.readFileSync(path.join(release,'koka-vscode-sdk-0.5.0.tgz'))),pins['0.5.0'])
const markdown=unzipSync(fs.readFileSync(path.join(release,'Markdown-Tools.zip')))
const installed=unzipSync(fs.readFileSync(path.join(release,'markdown-tools-0.1.0.vsix')))
for (const name of ['command.kk','command.json','cases.json','README.md'])
  assert.deepEqual(Buffer.from(markdown['Markdown-Tools/'+name]),fs.readFileSync(path.join(root,'examples/markdown-tools',name)))
for (const name of ['command-host.cjs','selection.cjs','arguments.cjs','host.cjs','language-session.cjs']) {
  const bytes=Buffer.from(markdown['Markdown-Tools/package/'+name])
  assert.deepEqual(Buffer.from(installed['extension/'+(name==='command-host.cjs'?'extension.cjs':name)]),bytes)
}
assert.ok(installed['extension/runtime/entry.mjs'])
assert.equal(JSON.parse(Buffer.from(installed['extension/commands.json'])).filter(c=>c.edit).length,4)
assert.equal(sha(fs.readFileSync(path.join(release,'Markdown-Tools.zip'))),'06bb31ead2b892ab9010917a03d504559f4bc3f9e9c1117417f8910412848043')
assert.equal(sha(fs.readFileSync(path.join(release,'markdown-tools-0.1.0.vsix'))),'0757b8ca72528b3ab8db1c13bf6e4b37c616648a1a05e8e99ce3331370f06b98')
assert.equal(sha(fs.readFileSync(path.join(release,'koka-vscode-sdk-0.6.0.tgz'))),pins['0.6.0'])
const todo=unzipSync(fs.readFileSync(path.join(release,'Todo-Format.zip')))
const formatter=unzipSync(fs.readFileSync(path.join(release,'todo-format-0.1.0.vsix')))
for (const name of ['command.kk','command.json','cases.json','README.md'])
  assert.deepEqual(Buffer.from(todo['Todo-Format/'+name]),fs.readFileSync(path.join(root,'examples/todo-format',name)))
for (const name of ['command-host.cjs','save.cjs','selection.cjs','arguments.cjs','host.cjs','language-session.cjs']) {
  const bytes=Buffer.from(todo['Todo-Format/package/'+name])
  assert.deepEqual(Buffer.from(formatter['extension/'+(name==='command-host.cjs'?'extension.cjs':name)]),bytes)
}
assert.ok(formatter['extension/runtime/entry.mjs'])
const todoConfig=JSON.parse(Buffer.from(todo['Todo-Format/command.json']))
assert.deepEqual(JSON.parse(Buffer.from(formatter['extension/save.json'])),{
  ...todoConfig.onSave,setting:todoConfig.publisher+'.'+todoConfig.name+'.formatOnSave'
})
assert.equal(sha(fs.readFileSync(path.join(release,'Todo-Format.zip'))),'4b265d6778539109c44a0409585d1e7b7db3b0e9072f983053fb8d98235197dd')
assert.equal(sha(fs.readFileSync(path.join(release,'todo-format-0.1.0.vsix'))),'cad9acb8db8536bc1e04b7da506fef24d1a20f753480b754b5bcd70d32f956eb')
assert.equal(sha(fs.readFileSync(path.join(release,'koka-vscode-sdk-0.7.0.tgz'))),pins['0.7.0'])
const doctor=unzipSync(fs.readFileSync(path.join(release,'Todo-Doctor.zip')))
const checker=unzipSync(fs.readFileSync(path.join(release,'todo-doctor-0.1.0.vsix')))
for (const name of ['command.kk','command.json','cases.json','README.md'])
  assert.deepEqual(Buffer.from(doctor['Todo-Doctor/'+name]),fs.readFileSync(path.join(root,'examples/todo-doctor',name)))
for (const name of ['command-host.cjs','diagnostics.cjs','selection.cjs','arguments.cjs','host.cjs','language-session.cjs']) {
  const bytes=Buffer.from(doctor['Todo-Doctor/package/'+name])
  assert.deepEqual(Buffer.from(checker['extension/'+(name==='command-host.cjs'?'extension.cjs':name)]),bytes)
}
assert.ok(checker['extension/runtime/entry.mjs'])
const doctorConfig=JSON.parse(Buffer.from(doctor['Todo-Doctor/command.json']))
assert.deepEqual(JSON.parse(Buffer.from(checker['extension/diagnostics.json'])),{
  ...doctorConfig.diagnostics,setting:doctorConfig.publisher+'.'+doctorConfig.name+'.diagnostics'
})
assert.equal(sha(fs.readFileSync(path.join(release,'Todo-Doctor.zip'))),'166e9ff281d72dc901fa5ab44cf0de50e5c661b718fa247558eb1f15cdf027d4')
assert.equal(sha(fs.readFileSync(path.join(release,'todo-doctor-0.1.0.vsix'))),'b3a60f873194b220b81fdda533df324e478e009ca62291cf742ec8bb273e5d49')
assert.equal(sha(fs.readFileSync(path.join(release,'koka-vscode-sdk-0.8.0.tgz'))),pins['0.8.0'])
const tags=unzipSync(fs.readFileSync(path.join(release,'Todo-Tags.zip')))
const tagPackage=unzipSync(fs.readFileSync(path.join(release,'todo-tags-0.1.0.vsix')))
for (const name of ['command.kk','command.json','cases.json','README.md'])
  assert.deepEqual(Buffer.from(tags['Todo-Tags/'+name]),fs.readFileSync(path.join(root,'examples/todo-tags',name)))
for (const name of ['command-host.cjs','assist.cjs','selection.cjs','arguments.cjs','host.cjs','language-session.cjs']) {
  const bytes=Buffer.from(tags['Todo-Tags/package/'+name])
  assert.deepEqual(Buffer.from(tagPackage['extension/'+(name==='command-host.cjs'?'extension.cjs':name)]),bytes)
}
assert.ok(tagPackage['extension/runtime/entry.mjs'])
const tagsConfig=JSON.parse(Buffer.from(tags['Todo-Tags/command.json']))
assert.deepEqual(JSON.parse(Buffer.from(tagPackage['extension/assist.json'])),{
  ...tagsConfig.assist,setting:tagsConfig.publisher+'.'+tagsConfig.name+'.assist'
})
assert.equal(sha(fs.readFileSync(path.join(release,'Todo-Tags.zip'))),'4ab16db76b6195ed9e5e692853772b3f73f3e01686be323459244ce5804e2365')
assert.equal(sha(fs.readFileSync(path.join(release,'todo-tags-0.1.0.vsix'))),'9c8742fe6b5f11e46c930244750be809f9fe65b1f46c31ad48f5c43f95a0688d')
assert.equal(sha(fs.readFileSync(path.join(release,'koka-vscode-sdk-0.9.0.tgz'))),pins['0.9.0'])
const projectFiles=unzipSync(fs.readFileSync(path.join(release,'Todo-Projects.zip')))
const projectPackage=unzipSync(fs.readFileSync(path.join(release,'todo-projects-0.1.0.vsix')))
for (const name of ['command.kk','command.json','cases.json','README.md'])
  assert.deepEqual(Buffer.from(projectFiles['Todo-Projects/'+name]),fs.readFileSync(path.join(root,'examples/todo-projects',name)))
for (const name of ['command-host.cjs','symbols.cjs','selection.cjs','arguments.cjs','host.cjs','language-session.cjs']) {
  const bytes=Buffer.from(projectFiles['Todo-Projects/package/'+name])
  assert.deepEqual(Buffer.from(projectPackage['extension/'+(name==='command-host.cjs'?'extension.cjs':name)]),bytes)
}
assert.ok(projectPackage['extension/runtime/entry.mjs'])
const projectFilesConfig=JSON.parse(Buffer.from(projectFiles['Todo-Projects/command.json']))
assert.deepEqual(JSON.parse(Buffer.from(projectPackage['extension/symbols.json'])),{
  ...projectFilesConfig.symbols,setting:projectFilesConfig.publisher+'.'+projectFilesConfig.name+'.symbols'
})
assert.equal(sha(fs.readFileSync(path.join(release,'Todo-Projects.zip'))),'bdf0df03a49bca73b44690b6f7d452555c9f95b9be74613a1691a87bb64077e7')
assert.equal(sha(fs.readFileSync(path.join(release,'todo-projects-0.1.0.vsix'))),'b391ab88b13957a48fddc8cdeb3c4ce1205b92e47b7e9b3b3ba4dc56a0f2a8f8')
assert.equal(sha(fs.readFileSync(path.join(release,'koka-vscode-sdk-0.10.1.tgz'))),pins['0.10.1'])
const studio=unzipSync(fs.readFileSync(path.join(release,'Todo-Studio.zip')))
const studioPackage=unzipSync(fs.readFileSync(path.join(release,'todo-studio-0.1.1.vsix')))
for (const name of ['command.kk','command.json','cases.json','README.md','projects.todo.txt','today.todo.txt'])
  assert.deepEqual(Buffer.from(studio['Todo-Studio/'+name]),fs.readFileSync(path.join(root,'examples/todo-studio',name)))
for (const name of ['command-host.cjs','symbols.cjs','assist.cjs','diagnostics.cjs','save.cjs','selection.cjs','arguments.cjs','host.cjs','language-session.cjs']) {
  const bytes=fs.readFileSync(path.join(root,'packages/vscode-sdk',name))
  assert.deepEqual(Buffer.from(studio['Todo-Studio/package/'+name]),bytes)
  assert.deepEqual(Buffer.from(studioPackage['extension/'+(name==='command-host.cjs'?'extension.cjs':name)]),bytes)
}
assert.ok(studioPackage['extension/runtime/entry.mjs'])
for(const name of ['editor','extension','diagnostics','assist','symbols']) {
  const rel='vscode/'+name+'.kk'
  assert.deepEqual(Buffer.from(studio['Todo-Studio/package/'+rel]),fs.readFileSync(path.join(root,'packages/vscode-sdk',rel)))
}
const studioConfig=JSON.parse(Buffer.from(studio['Todo-Studio/command.json']))
const studioMeta=JSON.parse(Buffer.from(studioPackage['extension/package.json']))
assert.deepEqual(studioMeta.contributes.commands,studioConfig.commands.map(({id,title})=>({
  command:studioConfig.publisher+'.'+studioConfig.name+'.'+id,title
})))
for(const name of ['symbols','assist','diagnostics','save']) {
  const rule=JSON.parse(Buffer.from(studioPackage['extension/'+name+'.json']))
  assert.deepEqual(rule.languages,[studioConfig.files.language])
  assert.deepEqual(rule.extensions,[studioConfig.files.extension])
}

// Check every bundled SDK file, including the compiler driver and licenses.
const current=JSON.parse(fs.readFileSync(path.join(root,'packages/vscode-sdk/package.json'))).version
for (const [folder,entries,version] of [
  ['Koka-Starter',starter,current],['Commit-Subject',example,'0.3.0'],['Git-Helper',gitSource,'0.4.0'],
  ['Markdown-Tools',markdown,'0.5.0'],['Todo-Format',todo,'0.6.0'],['Todo-Doctor',doctor,'0.7.0'],
  ['Todo-Tags',tags,'0.8.0'],['Todo-Projects',projectFiles,'0.9.0'],['Todo-Studio',studio,current]
]) {
  const prefix=folder+(folder==='Koka-Starter'?'/packages/vscode-sdk/':'/package/')
  const sdk=await readTar(path.join(release,'koka-vscode-sdk-'+version+'.tgz'),pins[version],()=>true)
  const bundled=Object.keys(entries).filter(name=>name.startsWith(prefix))
  assert.equal(bundled.length,sdk.size,folder)
  for(const name of bundled) {
    const relative=name.slice(prefix.length)
    assert.deepEqual(Buffer.from(entries[name]),sdk.get('package/'+relative),name)
    if(version===current && /\.(?:cjs|kk|json|md)$/.test(relative))
      assert.deepEqual(Buffer.from(entries[name]),fs.readFileSync(path.join(root,'packages/vscode-sdk',relative)),name)
  }
}
console.log('All nine source bundles match their pinned SDK archives.')
