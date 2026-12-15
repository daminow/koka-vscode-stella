import test from 'node:test'
import sdk from '../../packages/vscode-sdk/host.cjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const root = new URL('./.runtime/', import.meta.url)
const generation = fs.readFileSync(new URL('current.txt', root), 'utf8').trim()
const {run: entry} = await import(new URL(generation + '/lesson.mjs', root))
function run(host) { return sdk.runKoka((signal,resolve,reject)=>{entry(host,signal,resolve,reject)}) }
for (const name of [undefined, 'lesson.kk', 'урок №2.kk']) {
  test('Document: ' + String(name), async () => {
    const lines = []
    const label = await run({activeDocument: () => name ? {name} : undefined, writeLine: text => lines.push(text)})
    assert.equal(label, name ?? 'Нет открытого файла')
    assert.deepEqual(lines, [label])
  })
}
test('Preserve host failures', async () => {
  const error = Error('resource closed')
  await assert.rejects(() => run({activeDocument() {throw error}}), reason => reason === error)
})
test('Rejected asynchronous setup releases resources once', async () => {
  const {activateOwned} = await import('../../packages/vscode-sdk/host.cjs')
  const context = {subscriptions: []}
  let releases = 0
  const reason = Error('setup failed')
  await assert.rejects(activateOwned(context, async owner => {
    owner.use(() => {releases++})
    await Promise.resolve()
    throw reason
  }), err => err === reason)
  assert.equal(releases, 1)
  assert.deepEqual(context.subscriptions, [])
})
test('Disposal during startup cannot publish a ready extension', async () => {
  const {activateOwned} = await import('../../packages/vscode-sdk/host.cjs')
  const context = {subscriptions: []}
  let finish
  const startup = activateOwned(context, () => new Promise(resolve=>{finish=resolve}))
  context.subscriptions[0].dispose()
  finish('ready')
  await assert.rejects(startup, {code:'RESOURCE_CLOSED'})
  assert.deepEqual(context.subscriptions, [])
})
