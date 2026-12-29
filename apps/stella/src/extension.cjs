'use strict';

const {pathToFileURL} = require('node:url');
const vscode = require('vscode');
const {HostError, activateOwned, createDocumentScope, createWorkbench} = require('@koka-vscode/sdk');
const {createSessionManager} = require('./session.cjs');
const {createSyntaxTree} = require('./tree.cjs');

let shutdown;

function workspaceProfile() {
  if (!vscode.workspace.isTrusted) return 'Trust this workspace to use the Stella language server and syntax tree.';
  if (vscode.env.remoteName || vscode.env.uiKind !== vscode.UIKind.Desktop) {
    return 'The Stella language server requires a local desktop workspace.';
  }
  if (!(vscode.workspace.workspaceFolders ?? []).some((folder) => folder.uri.scheme === 'file')) {
    return 'Open a local workspace folder to start the Stella language server.';
  }
  return undefined;
}

function localFolders() {
  return (vscode.workspace.workspaceFolders ?? []).filter((folder) => folder.uri.scheme === 'file');
}

function statusLabel(state) {
  switch (state) {
    case 'starting': return '$(sync~spin) Stella starting';
    case 'recovering': return '$(sync~spin) Stella restarting';
    case 'running': return '$(check) Stella';
    case 'failed': return '$(warning) Stella unavailable';
    default: return '$(circle-slash) Stella stopped';
  }
}

async function activate(context) {
  const koka = await import(pathToFileURL(context.asAbsolutePath('dist/koka/outline.mjs')).href);
  for (const name of ['current', 'label', 'recovery_delay', 'request_tree', 'valid_kind', 'valid_span',
                      'view_message', 'within_budget']) {
    if (typeof koka[name] !== 'function') throw new TypeError('The installed Stella Koka module is incomplete.');
  }
  return activateOwned(context, (owner) => {
    const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left);
    owner.use(status);
    const documents = createDocumentScope(vscode.window, owner);
    const workbench = createWorkbench(vscode, owner, documents);
    let selected;
    let tree;
    const guideUri = vscode.Uri.joinPath(context.extensionUri, 'assets', 'learn', 'README.md');
    const errorsUri = vscode.Uri.joinPath(context.extensionUri, 'assets', 'learn', 'errors.md');
    let currentState = 'stopped';

    function renderStatus() {
      const problem = workspaceProfile();
      status.command = problem || currentState === 'failed' ? 'stellaKoka.help' : 'stellaKoka.restart';
      status.text = problem ? '$(info) Stella' : statusLabel(currentState);
      status.tooltip = problem ?? (currentState === 'failed' ? 'Get Stella help' :
        selected ? 'Restart the Stella language server' : 'Select the Stella workspace folder');
      if (!problem || vscode.window.activeTextEditor?.document.languageId === 'stella') status.show();
      else status.hide();
    }
    function describeState(state) {
      currentState = state;
      renderStatus();
      if (state === 'running') tree?.schedule();
      else tree?.invalidate();
    }
    async function openGuide() {
      const commands = await vscode.commands.getCommands(true);
      if (commands.includes('markdown.showPreview')) {
        await vscode.commands.executeCommand('markdown.showPreview', guideUri);
      } else {
        await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(guideUri));
      }
    }
    async function help() {
      const problem = workspaceProfile();
      const action = !vscode.workspace.isTrusted ? 'Workspace Trust' : problem
        ? (vscode.env.remoteName || vscode.env.uiKind !== vscode.UIKind.Desktop ? undefined : 'Open Folder')
        : 'Restart Server';
      const options = action ? [action, 'Learning Guide'] : ['Learning Guide'];
      const picked = await vscode.window.showInformationMessage(problem ?? 'Stella language server help', ...options);
      if (picked === 'Learning Guide') return openGuide();
      if (picked === 'Workspace Trust') return vscode.commands.executeCommand('workbench.trust.manage');
      if (picked === 'Open Folder') {
        const [folder] = await vscode.window.showOpenDialog({canSelectFiles: false, canSelectFolders: true,
          canSelectMany: false, openLabel: 'Open Stella folder'}) ?? [];
        if (folder) await vscode.commands.executeCommand('vscode.openFolder', folder);
      }
      if (picked === 'Restart Server') await restart();
    }
    const sessions = createSessionManager(context.asAbsolutePath('dist/server.cjs'), (state) => {
      if (!owner.signal.aborted) describeState(state);
    }, koka.recovery_delay, errorsUri);
    owner.use(() => { sessions.dispose().catch(() => {}); });
    shutdown = async () => {
      owner.dispose();
      await sessions.dispose();
    };

    function chooseDefault() {
      const failure = workspaceProfile();
      const available = localFolders();
      if (!failure && available.length === 1) {
        selected = available[0];
        return sessions.setTarget(selected);
      }
      describeState('stopped');
      return Promise.resolve();
    }

    function requireWorkspace() {
      const failure = workspaceProfile();
      if (failure) throw new HostError('UNSUPPORTED_WORKSPACE', failure);
    }

    async function selectWorkspaceFolder(uri) {
      requireWorkspace();
      const target = localFolders().find((folder) => folder.uri.toString() === uri);
      if (!target) throw new HostError('NO_WORKSPACE_SELECTED', 'Select a local Stella workspace folder.');
      tree.invalidate();
      selected = target;
      await sessions.setTarget(selected);
      await sessions.ready();
    }

    async function restart() {
      requireWorkspace();
      if (!selected) {
        const folders = localFolders();
        const picked = folders.length === 1 ? folders[0] : await vscode.window.showWorkspaceFolderPick({
          placeHolder: 'Select the local Stella workspace folder',
        });
        requireWorkspace();
        selected = localFolders().find(folder => folder.uri.toString() === picked?.uri.toString());
      }
      if (!selected || selected.uri.scheme !== 'file') {
        selected = undefined;
        throw new HostError('NO_WORKSPACE_SELECTED', 'Select a local Stella workspace folder.');
      }
      tree.invalidate();
      await sessions.setTarget(selected, true);
      await sessions.ready();
    }

    tree = createSyntaxTree({owner, documents, workbench, sessions, koka, restart});
    workbench.command('stellaKoka.openGuide', () => undefined, openGuide);
    workbench.command('stellaKoka.help', () => undefined, help);
    owner.use(vscode.window.onDidChangeActiveTextEditor(renderStatus));
    workbench.command('stellaKoka.refresh', () => undefined, () => tree.refresh());
    workbench.command('stellaKoka.restart', () => undefined, () => restart());
    workbench.stringCommand('stellaKoka.selectNode', ([id, ...extra]) => {
      if (id === undefined || extra.length > 0) {
        throw new HostError('INVALID_NODE', 'Select a node in the current Stella syntax tree.');
      }
      return tree.select(id);
    });
    owner.use(vscode.workspace.onDidChangeWorkspaceFolders(() => {
      if (selected && !localFolders().some((folder) => folder.uri.toString() === selected.uri.toString())) {
        selected = undefined;
        sessions.setTarget(undefined).catch(() => {});
        describeState('stopped');
      }
    }));
    owner.use(vscode.workspace.onDidGrantWorkspaceTrust(() => {
      chooseDefault().catch(() => describeState('failed'));
    }));
    chooseDefault().catch(() => describeState('failed'));

    return {
      async ready() { await sessions.ready(); },
      refresh: tree.refresh,
      restart,
      select: tree.select,
      selectWorkspaceFolder,
    };
  });
}

async function deactivate() {
  const dispose = shutdown;
  shutdown = undefined;
  if (dispose) await dispose();
}

module.exports = {activate, deactivate};
