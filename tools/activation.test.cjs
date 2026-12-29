'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {createRequire} = require('node:module');

function fixture(t, entry, stubModules, kokaFile, kokaExports) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'extension-activation-'));
  t.after(() => fs.rmSync(dir,{recursive:true,force:true}));
  function write(name,content) {
    const file=path.join(dir,name);
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,content);
  }
  write('extension.cjs',fs.readFileSync(path.resolve(__dirname,'..',entry)));
  write('dist/koka/'+kokaFile,kokaExports);
  write('node_modules/@koka-vscode/sdk/index.js','module.exports=require('+JSON.stringify(require.resolve('../packages/vscode-sdk/host.cjs'))+')');
  const load=createRequire(path.join(dir,'extension.cjs'));
  for(const [name,value] of Object.entries(stubModules)) {
    write(name.startsWith('.') ? name : 'node_modules/'+name+'.js','');
    Object.assign(load(name),value);
  }
  return {extension:load('./extension.cjs'),context:{subscriptions:[],asAbsolutePath:name=>path.join(dir,name)}};
}

test('Terms rolls back listeners, commands and client when startup fails',async t=>{
  let listeners=0,commands=0,disposed=0;
  const {extension,context}=fixture(t,'examples/terms/extension.cjs',{
    vscode:{
      window:{onDidChangeActiveTextEditor(){listeners++;return {dispose(){listeners--;}};}},
      commands:{registerCommand(){commands++;return {dispose(){commands--;}};}}
    },
    'vscode-languageclient/node':{
      TransportKind:{stdio:1},
      LanguageClient:class {
        async start(){throw Error('offline');}
        async dispose(){disposed++;}
      }
    }
  },'guide_dash_command.mjs','export function run(){}');
  await assert.rejects(extension.activate(context),/offline/);
  await extension.deactivate();
  assert.deepEqual([listeners,commands,disposed,context.subscriptions.length],[0,0,1,0]);
});

test('Stella refuses a folder removed while the picker was open',async t=>{
  const folder=name=>({uri:{scheme:'file',toString:()=>name}});
  const a=folder('a'),b=folder('b');
  const targets=[];
  const register=()=>({dispose(){}});
  const workspace={isTrusted:true,workspaceFolders:[a,b],onDidChangeWorkspaceFolders:register,onDidGrantWorkspaceTrust:register};
  const {extension,context}=fixture(t,'apps/stella/src/extension.cjs',{
    vscode:{workspace,env:{uiKind:1},UIKind:{Desktop:1},Uri:{joinPath:()=>({})},
      StatusBarAlignment:{Left:0},commands:{registerCommand:register},
      window:{
        createStatusBarItem:()=>({show(){},hide(){},dispose(){}}),
        onDidChangeActiveTextEditor:register,
        async showWorkspaceFolderPick(){workspace.workspaceFolders=[b];return a;}
      }},
    './session.cjs':{createSessionManager:()=>({async setTarget(f){targets.push(f);},async ready(){},async dispose(){}})},
    './tree.cjs':{createSyntaxTree:()=>({invalidate(){}})}
  },'outline.mjs',['current','label','recovery_delay','request_tree','valid_kind','valid_span','view_message','within_budget']
    .map(name=>'export function '+name+'(){}').join('\n'));
  const api=await extension.activate(context);
  await assert.rejects(api.restart(),{code:'NO_WORKSPACE_SELECTED'});
  assert.deepEqual(targets,[]);
  await api.restart();
  assert.deepEqual(targets,[b]);
  await extension.deactivate();
});
