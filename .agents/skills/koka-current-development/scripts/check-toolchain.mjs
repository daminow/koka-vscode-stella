import {execFileSync} from 'node:child_process'
import {parseArgs} from 'node:util'
import {pathToFileURL} from 'node:url'

export function installed(compiler) {
  const match=execFileSync(compiler,['--version'],{encoding:'utf8',timeout:15000}).match(/^version:\s*(\d+\.\d+\.\d+)\s*$/m)
  if (!match) throw Error('Unsupported compiler version banner')
  return match[1]
}
export function stable(data) {
  if (data?.draft!==false || data?.prerelease!==false || !/^v\d+\.\d+\.\d+$/.test(data.tag_name) ||
      data.html_url!=='https://github.com/koka-lang/koka/releases/tag/'+data.tag_name) throw Error('Invalid stable release')
  return data.tag_name.slice(1)
}
async function latest() {
  const result=await fetch('https://api.github.com/repos/koka-lang/koka/releases/latest',{signal:AbortSignal.timeout(15000)})
  if (!result.ok) throw Error('GitHub returned '+result.status)
  const chunks=[]
  let total=0
  for await (const data of result.body) {
    total+=data.length
    if (total>524288) throw Error('Release response too large')
    chunks.push(data)
  }
  return stable(JSON.parse(Buffer.concat(chunks).toString()))
}
export async function check(options,readCompiler=installed,readLatest=latest) {
  try {
    if (!/^\d+\.\d+\.\d+$/.test(options.expected)) throw Error('Expected an exact compiler version')
    const version=readCompiler(options.compiler), release=options.offline?null:await readLatest()
    const result={installed:version,expected:options.expected,latest:release,latest_verified:release!==null,
      pin_matches:version===options.expected,stable_matches:release===null?null:version===release}
    return [result.pin_matches && result.stable_matches!==false?0:1,result]
  } catch(error) {return [2,{status:'unavailable',latest_verified:false,message:error.message.slice(0,240)}]}
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const {values}=parseArgs({options:{compiler:{type:'string',default:'koka'},expected:{type:'string'},offline:{type:'boolean'}}})
  const [code,result]=await check(values)
  console.log(JSON.stringify(result))
  process.exitCode=code
}
