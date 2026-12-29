import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {sha} from '../tools/archives.mjs'
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const input=process.argv[2]
if (!input) throw Error('Expected browser receipt directory')
const html=sha(fs.readFileSync(path.join(root,'outputs/release/stella-playground.html')))
const tasks=JSON.parse(fs.readFileSync(path.join(root,'apps/stella/playground/curriculum.json')))
for(const engine of ['chromium','firefox','webkit']) {
  const report=JSON.parse(fs.readFileSync(path.join(input,'playground-'+engine+'.json')))
  assert.equal(report.htmlSha256,html)
  assert.equal(report.engine,engine)
  assert.equal(report.exerciseCount,tasks.length)
  for(const name of ['offline-file','visible-hint','incorrect-solution','diagnostic-navigation','all-exercise-solutions','reset-and-undo','draft-and-progress-after-reload','local-download','evaluation-budget','input-byte-budget','stale-results-refused','mobile-layout','no-network']) assert.ok(report.checks.includes(name))
}
console.log('Three browser receipts match the released HTML')
