import fs from 'node:fs'
import path from 'node:path'
import {execFileSync,spawn} from 'node:child_process'
import {setTimeout as delay} from 'node:timers/promises'
export function editorProcess(app,work) {
  const windows = process.platform === 'win32'
  const binary = path.join(app,windows?'Code.exe':'Contents/MacOS/Code')
  let cli = path.join(app,windows?'resources/app/out/cli.js':'Contents/Resources/app/out/cli.js')
  if (windows && !fs.existsSync(cli)) {
    const paths = fs.readdirSync(app,{withFileTypes:true}).filter(p=>p.isDirectory()).map(p=>path.join(app,p.name,'resources/app/out/cli.js')).filter(p=>fs.existsSync(p))
    if (paths.length!==1) throw Error('Cannot identify the Windows editor CLI')
    cli = paths[0]
  }
  const allowed = new Set(['HOME','USER','PATH','TMPDIR','LANG','SHELL','LOGNAME','LC_ALL','SYSTEMROOT','WINDIR','COMSPEC','USERPROFILE','LOCALAPPDATA','APPDATA','TEMP','TMP'])
  const env = Object.fromEntries(Object.entries(process.env).filter(([key])=>allowed.has(key.toUpperCase())))
  function invoke(args,extra={}) {
    execFileSync(binary,args,{cwd:work,env:{...env,...extra},stdio:'inherit',timeout:windows?300000:160000})
  }
  async function test(args, receipt, extra={}) {
    const child = spawn(binary,args,{cwd:work,env:{...env,...extra},stdio:'inherit'})
    let ended = false, exitCode, signal, launchError
    child.once('error', error => {launchError=error; ended=true})
    child.once('exit', (code,sig) => {exitCode=code; signal=sig; ended=true})
    const started = Date.now(), limit = windows?300000:160000
    let received, stoppedByHarness=false, forced=false
    try {
      while (!ended && Date.now()-started < limit) {
        if (fs.existsSync(receipt)) {
          received ??= Date.now()
          if (Date.now()-received > 6000) {
            stoppedByHarness=true
            child.kill('SIGTERM')
            break
          }
        }
        await delay(200)
      }
      if (!ended && !stoppedByHarness) throw Error('Timed out waiting for '+receipt)
      for (let i=0;!ended && i<40;i++) await delay(150)
      if (!ended && stoppedByHarness) {
        forced=true
        child.kill('SIGKILL')
        for (let i=0;!ended && i<40;i++) await delay(150)
      }
      if (!ended) throw Error('Test editor did not stop')
      if (launchError) throw launchError
      if ((!stoppedByHarness && (signal || exitCode!==0)) || !fs.existsSync(receipt)) throw Error('Editor failed before completing its receipt: '+receipt)
      if (forced) return 'force-closed-by-test-runner'
      return stoppedByHarness?'closed-by-test-runner':'exited'
    } finally {if (!ended) child.kill('SIGKILL')}
  }
  return {cli,invoke,test}
}
