import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'
import {createRequire} from 'node:module'
const load = createRequire(import.meta.url)
const {chromium,firefox,webkit,expect} = load('@playwright/test')
const [file,engine='chromium',report] = process.argv.slice(2)
if (!file || !['chromium','firefox','webkit'].includes(engine)) throw Error('Usage: node test-browser.mjs HTML chromium|firefox|webkit [REPORT]')
const tasks = JSON.parse(fs.readFileSync(new URL('./curriculum.json',import.meta.url)))
const browser = await ({chromium,firefox,webkit})[engine].launch({headless:true,executablePath:process.env.PLAYGROUND_BROWSER || undefined})
const work = fs.mkdtempSync(path.join(os.tmpdir(),'stella-browser-'))
try {
  const page = await browser.newPage({viewport:{width:1440,height:950},acceptDownloads:true})
  const errors = [], remote = []
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',req=>{if (/^https?:/.test(req.url())) remote.push(req.url())})
  await page.goto(pathToFileURL(path.resolve(file)).href)
  const button = name=>page.getByRole('button',{name,exact:true})
  const status = page.locator('#status'), code = page.locator('#code')
  await expect(page.getByRole('heading',{name:'Умный турникет'})).toBeVisible()
  await expect(status).toContainText('Ошибок типов не найдено')
  await page.locator('#run').click()
  await expect(status).toHaveText('Пройдено 0 из 2.')
  await page.locator('#hint summary').click()
  await expect(page.locator('#hint-text')).toBeVisible()
  for (const task of tasks) {
    await button(task.title).click()
    if (task.id==='signal') {
      await expect(status).toContainText('Исправь ошибки')
      await page.locator('#diagnostics button').first().click()
      await expect(code).toBeFocused()
    }
    await page.locator('#solution summary').click()
    await expect(page.locator('#solution-code')).toHaveText(task.solution.trim(),{useInnerText:true})
    await page.locator('#apply-solution').click()
    await page.locator('#run').click()
    await expect(status).toHaveText('Пройдено '+task.cases.length+' из '+task.cases.length+'.')
    await expect(page.locator('#cases li')).toHaveCount(task.cases.length)
  }
  const done = tasks.length+' из '+tasks.length
  await expect(page.locator('#progress')).toHaveText(done)
  await button('Табло очереди, проверено').click()
  await page.locator('#reset').click()
  await expect(code).toHaveValue(tasks[3].starter)
  await page.locator('#undo').click()
  await expect(code).toHaveValue(tasks[3].solution)
  await page.reload()
  await expect(page.getByRole('heading',{name:'Табло очереди'})).toBeVisible()
  await expect(code).toHaveValue(tasks[3].solution)
  await expect(page.locator('#progress')).toHaveText(done)
  const [download] = await Promise.all([page.waitForEvent('download'),page.locator('#download').click()])
  assert.equal(download.suggestedFilename(),'queue.stella')
  const target = path.join(work,'queue.stella')
  await download.saveAs(target)
  assert.equal(fs.readFileSync(target,'utf8'),tasks[3].solution)
  await code.fill('language core;\nfn main(n : Nat) -> Nat { return main(n) }\n')
  await page.locator('#run').click()
  await expect(page.locator('#cases')).toContainText('Вычисление остановлено.')
  await code.evaluate(editor=>{editor.value='я'.repeat(20000);editor.dispatchEvent(new Event('input'))})
  await expect(status).toHaveText('Вставь код короче 32 КиБ.')
  await code.fill(tasks[3].solution)
  await page.locator('#run').click()
  await button('Умный турникет, проверено').click()
  await page.locator('#run').click()
  await expect(status).toHaveText('Пройдено 2 из 2.')
  await page.setViewportSize({width:390,height:844})
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth))
  await expect(page.getByRole('button',{name:/^Проверить(?:\s|$)/u})).toBeVisible()
  const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content')
  assert.ok(csp.includes("connect-src 'none'") && csp.includes('worker-src blob:') && !csp.includes("'unsafe-eval'"))
  assert.match(JSON.parse(await page.locator('#license-notices').textContent()), /MIT License/)
  assert.deepEqual(errors,[])
  assert.deepEqual(remote,[])
  const data = {engine,browser:browser.version(),exerciseCount:tasks.length,htmlSha256:createHash('sha256').update(fs.readFileSync(file)).digest('hex'),
    checks:['offline-file','visible-hint','incorrect-solution','diagnostic-navigation','all-exercise-solutions','reset-and-undo','draft-and-progress-after-reload','local-download','evaluation-budget','input-byte-budget','stale-results-refused','mobile-layout','no-network']}
  if (report) fs.writeFileSync(report,JSON.stringify(data,null,2)+'\n')
  console.log(JSON.stringify(data))
} finally {await browser.close();fs.rmSync(work,{recursive:true,force:true})}
