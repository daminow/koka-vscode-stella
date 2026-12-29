'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {spawnSync}=require('node:child_process');
const {unzipSync}=require('fflate');
const root=path.join(__dirname,'..');
const {version}=require('../examples/terms/package.json');
const zip=unzipSync(fs.readFileSync(path.join(root,'outputs/release/koka-terms-'+version+'.vsix')));

function query(text, line, character) {
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'terms-'));
  try {
    for(const [name,bytes] of Object.entries(zip)){
      if(!/^extension\/dist\/(main\.cjs|server-sdk\.cjs|koka\/[\w.-]+\.mjs)$/.test(name)) continue;
      const file=path.join(temp,name.slice('extension/dist/'.length));
      fs.mkdirSync(path.dirname(file),{recursive:true});
      fs.writeFileSync(file,bytes);
    }
    const textDocument={uri:'file:///example.terms',version:1,languageId:'koka-terms',text};
    const input=[
      {id:1,method:'initialize',params:{}},
      {method:'initialized',params:{}},
      {method:'textDocument/didOpen',params:{textDocument}},
      {id:2,method:'textDocument/definition',params:{textDocument:{uri:textDocument.uri},position:{line,character}}},
      {id:3,method:'shutdown'},{method:'exit'}
    ].map(message=>{
      const body=JSON.stringify({jsonrpc:'2.0',...message});
      return 'Content-Length: '+Buffer.byteLength(body)+'\r\n\r\n'+body;
    }).join('');
    const child=spawnSync(process.execPath,['main.cjs'],{cwd:temp,input,timeout:5000});
    assert.equal(child.status,0,child.stderr.toString());
    const results=[];
    let bytes=child.stdout;
    while(bytes.length){
      const header=/^Content-Length: (\d+)\r\n\r\n/.exec(bytes.toString());
      assert.ok(header);
      const end=header[0].length+Number(header[1]);
      results.push(JSON.parse(bytes.subarray(header[0].length,end)));
      bytes=bytes.subarray(end);
    }
    assert.ok(results.every(m=>!m.error));
    return {definition:results.find(m=>m.id===2).result,issues:results.find(m=>m.method==='textDocument/publishDiagnostics').params.diagnostics};
  } finally {fs.rmSync(temp,{recursive:true,force:true});}
}

test('Terms accepts numeric names consistently in navigation and diagnostics',()=>{
  const {definition,issues}=query('let 7up\r\nuse 7up\r\nuse 8down',1,5);
  assert.deepEqual(definition?.range.start,{line:0,character:4});
  assert.equal(issues.length,1);
  assert.equal(issues[0].range.start.line,2);
});
test('Terms distinguishes the keyword from a name with the same spelling',()=>{
  const text='let use\n  use use';
  assert.equal(query(text,1,3).definition,null);
  assert.equal(query(text,1,7).definition.range.start.line,0);
});
