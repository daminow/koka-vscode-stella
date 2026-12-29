import {parseArgs} from 'node:util'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'

const usage = 'node preview.mjs [--name "урок.kk"] [--line "module lesson"] [--expect "ответ"]\nnode preview.mjs --empty\nnode preview.mjs --check'

async function main() {
  const {values} = parseArgs({options:{
    name:{type:'string'}, line:{type:'string'}, expect:{type:'string'},
    empty:{type:'boolean'}, check:{type:'boolean'}, help:{type:'boolean',short:'h'}
  }})
  if (values.help) return console.log(usage)
  if ((values.empty && (values.name !== undefined || values.line !== undefined)) ||
      (values.check && Object.keys(values).length !== 1)) throw Error(usage)
  if (values.name !== undefined && (!values.name.trim() || /[/\\\r\n\0]/.test(values.name))) {
    throw Error('Укажи имя файла без пути, например --name "урок.kk".')
  }
  if (/[\r\n]/.test(values.line ?? '')) throw Error('Для --line нужна одна строка.')
  const {output} = await import('./build.mjs')
  const {default:sdk} = await import(pathToFileURL(output+'/host.cjs'))
  const {run} = await import(pathToFileURL(output+'/entry.mjs'))
  async function preview(name, firstLine) {
    const doc = name === undefined ? undefined : Object.freeze({
      name, firstLine, version:1, uri:'file:///preview/'+encodeURIComponent(name)
    })
    const lines = []
    const host = {activeDocument:()=>doc, writeLine:text=>{lines.push(text)},
      guideOperation(){throw Error('Для открытия справки нужен VS Code.')}}
    const answer = await sdk.runKoka((signal,resolve,reject)=>{run(host,signal,resolve,reject)})
    assert.equal(typeof answer,'string','Команда должна вернуть строку.')
    assert.deepEqual(lines,[answer],'Верни строку из функции. run-label сам выводит её один раз.')
    return answer
  }
  if (values.check) {
    for (const [name,line] of [['lesson.kk','module lesson'],['урок №2.kk',''],[undefined,undefined]]) {
      console.log((name ?? 'Без файла')+' → '+JSON.stringify(await preview(name,line)))
    }
    return
  }
  const answer = await preview(values.empty ? undefined : values.name ?? 'lesson.kk',values.line ?? 'module lesson')
  console.log(answer === '' ? '""' : answer)
  if (values.expect !== undefined && answer !== values.expect) throw Error('Ожидалось '+JSON.stringify(values.expect)+', получено '+JSON.stringify(answer))
}
main().catch(error=>{
  console.error(error.status ? 'Сборка не удалась. Проверь ошибку компилятора выше и файл lesson.kk.' : error.message)
  process.exitCode = 1
})
