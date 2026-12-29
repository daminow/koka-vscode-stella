'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {PassThrough, Writable} = require('node:stream');
const {createLanguageSession} = require('../packages/vscode-sdk/host.cjs');
const {serve} = require('../packages/stella-server-sdk/server.cjs');

function fixture({failCleanup=false, retry=-1, failDispose=false}={}) {
  const calls=[];
  let disconnect;
  const session=createLanguageSession({
    recoveryDelay:()=>retry, onState() {},
    bind(name,owner,close) {
      disconnect=close;
      owner.use(()=>{if(failCleanup) throw Error('cleanup');});
      return {
        start(){calls.push('start '+name);},
        stop(){calls.push('stop '+name);},
        dispose(){calls.push('dispose '+name); if(failDispose) throw Error('dispose');},
        terminate(){calls.push('terminate '+name);},
        waitForExit(){calls.push('exit '+name);}
      };
    }
  });
  return {session,calls,disconnect:()=>disconnect()};
}
const lifecycle=['start a','stop a','dispose a','terminate a','exit a'];

for(const failure of ['failCleanup','failDispose']) test('shutdown cleans up after '+failure,async()=>{
  const {session,calls}=fixture({[failure]:true});
  await session.setTarget('a');
  await assert.rejects(async()=>session.dispose());
  assert.deepEqual(calls,lifecycle);
  assert.equal(session.current(),undefined);
});

test('exhausted recovery closes the last connection before manual restart',async()=>{
  const {session,calls,disconnect}=fixture();
  await session.setTarget('a');
  disconnect();
  await assert.rejects(session.ready(),{code:'SERVER_UNAVAILABLE'});
  assert.deepEqual(calls,lifecycle);
  await session.setTarget('a',true);
  await session.dispose();
  assert.deepEqual(calls,[...lifecycle,...lifecycle]);
});

test('manual selection supersedes queued recovery',async()=>{
  const {session,calls,disconnect}=fixture({retry:5});
  await session.setTarget('a');
  disconnect();
  await session.setTarget('b');
  await new Promise(resolve=>setTimeout(resolve,25));
  assert.deepEqual(calls,[...lifecycle,'start b']);
  await session.dispose();
});

test('a failed LSP write closes the session without an uncaught stream error',async()=>{
  const input=new PassThrough();
  const output=new Writable({write(_chunk,_encoding,done){done(Error('disconnected'));}});
  const result=serve({hover:()=>''},{input,output});
  const body=JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{}});
  input.write('Content-Length: '+Buffer.byteLength(body)+'\r\n\r\n'+body);
  assert.equal(await result,1);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(output.listenerCount('error'),0);
  assert.equal(input.listenerCount('data'),0);
  input.destroy();
});
