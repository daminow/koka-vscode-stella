const path = require('node:path');
const fs = require('node:fs');
const {pathToFileURL} = require('node:url');
const vscode = require('vscode');

exports.activate = async function activate(context) {
  const name = fs.readFileSync(context.asAbsolutePath('.runtime/current.txt'), 'utf8').trim();
  if (!/^generation-[A-Za-z0-9]+$/.test(name)) throw Error('Invalid compiled generation');
  const runtime = context.asAbsolutePath('.runtime/' + name);
  const {activateOwned, createEditorHost, runKoka} = require(path.join(runtime, 'host.cjs'));
  const {run} = await import(pathToFileURL(path.join(runtime, 'lesson.mjs')).href);
  activateOwned(context, owner => {
    const host = createEditorHost(vscode, context, owner, 'Koka Example');
    owner.use(vscode.commands.registerCommand('kokaExample.currentFileLabel', () =>
      runKoka((signal, resolve, reject) => { run(host, signal, resolve, reject); }, {signal:owner.signal})));
  });
};
