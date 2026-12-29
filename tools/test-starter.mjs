import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {unzipSync} from 'fflate'
import assert from 'node:assert/strict'

const directory = fs.mkdtempSync(path.join(os.tmpdir(),'Koka урок '))
const root = path.join(directory,'Koka-Starter')
const example = path.join(root,'examples/editor-effect')
const env = {...process.env}
delete env.KOKA_SDK_DIR
function preview(args, cwd = root, success = true) {
  const result = spawnSync(process.execPath,['preview.mjs',...args],{cwd,env,encoding:'utf8',timeout:90000})
  if (result.error) throw result.error
  assert.equal(result.status, success ? 0 : 1, result.stdout+result.stderr)
  return (success ? result.stdout : result.stderr).trim()
}
try {
  const files = unzipSync(fs.readFileSync(new URL('../outputs/release/Koka-Starter.zip',import.meta.url)))
  for (const [name,data] of Object.entries(files)) {
    const file = path.resolve(directory,name)
    assert.ok(file.startsWith(root+path.sep))
    fs.mkdirSync(path.dirname(file),{recursive:true})
    fs.writeFileSync(file,data,{flag:'wx'})
  }
  assert.match(preview(['--help']),/--empty/)
  assert.match(preview(['--empty','--name','test.kk'],root,false),/--name/)
  assert.match(preview(['--name','foo\/bar'],root,false),/без пути/)
  assert.equal(preview(['--name','урок №2.kk','--expect','урок №2.kk']),'урок №2.kk')
  const lesson = path.join(example,'lesson.kk')
  const original = fs.readFileSync(lesson,'utf8')
  fs.writeFileSync(lesson,original.replace('file-name-or','first-line-or'))
  const lines = preview(['--check'],example)
  assert.match(lines,/lesson\.kk → "module lesson"/)
  assert.match(lines,/урок №2\.kk → ""/)
  assert.match(lines,/Без файла → "Нет открытого файла"/)
  assert.equal(preview(['--line','Привет','--expect','Привет']),'Привет')
  assert.match(preview(['--expect','other'],root,false),/Ожидалось/)
  const pointer = path.join(example,'.runtime/current.txt')
  const before = fs.readFileSync(pointer,'utf8')
  fs.writeFileSync(lesson,original.replace('file-name-or("Нет открытого файла")','42'))
  assert.match(preview([],root,false),/Сборка не удалась/)
  assert.equal(fs.readFileSync(pointer,'utf8'),before)
  fs.writeFileSync(lesson,original)
  assert.equal(preview(['--empty']),'Нет открытого файла')
  console.log('Starter passed: Unicode paths, inputs, edited lesson, empty editor, empty line, failure and recovery.')
} finally {
  fs.rmSync(directory,{recursive:true,force:true})
}
