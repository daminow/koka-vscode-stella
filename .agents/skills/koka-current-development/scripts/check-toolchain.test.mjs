import assert from 'node:assert/strict'
import {test} from 'node:test'
import {stable,check} from './check-toolchain.mjs'
const valid={draft:false,prerelease:false,tag_name:'v3.2.9',html_url:'https://github.com/koka-lang/koka/releases/tag/v3.2.9'}
test('Stable release identity and channel',()=>{
  assert.equal(stable(valid),'3.2.9')
  for(const delta of [{draft:true},{prerelease:true},{prerelease:undefined},{tag_name:'dev'},{html_url:'https://example.org/release'}]) assert.throws(()=>stable({...valid,...delta}))
})
test('Pin, latest, unknown and offline checks',async()=>{
  for (const [installed,latest,expected,offline,code] of [
    ['3.2.8','3.2.9','3.2.9',false,1],['3.2.9','3.3.0','3.2.9',false,1],['3.2.9','3.2.9','3.2.9',false,0],
    ['3.2.9','3.3.0','3.2.9',true,0],['3.2.9',null,'3.2.9',false,2],['3.2.9','3.2.9','latest',false,2]]) {
    const [exit,data]=await check({expected,offline},()=>installed,()=>{if(!latest) throw Error('offline');return latest})
    assert.equal(exit,code)
    if (offline || code===2) assert.equal(data.latest_verified,false)
  }
})
