'use strict';
const fs = require('node:fs/promises');
const crypto = require('node:crypto');
const path = require('node:path');
const { LadderDocument } = require('./ladder-document');
const studioScope = require('./studio-scope');
const { LadderOnline } = require('./ladder-online');
const { LadderTransfer } = require('./ladder-transfer');
const { ladderHtml } = require('./ladder-view');
const VIEW_TYPE = 'inform.ladderEditor';

function registerLadderEditor(context, vscode, { target = () => undefined } = {}) {
  const changes = new vscode.EventEmitter(), panels = new Map(), live = new Map(), transfers = new Map();
  const dirty = file => vscode.workspace.textDocuments.some(doc => doc.uri.scheme === 'file' && path.resolve(doc.uri.fsPath).toLowerCase() === path.resolve(file).toLowerCase() && doc.isDirty);
  const publish = async (document, message, requestId) => {
    await document.reloadSymbols();
    return panels.get(document)?.webview.postMessage({ type: 'state', state: { ...document.view(), online: live.get(document)?.view(), transfer: transfers.get(document)?.view() }, message, requestId, trusted: vscode.workspace.isTrusted });
  };
  const provider = {
    onDidChangeCustomDocument: changes.event,
    async openCustomDocument(uri, openContext) {
      if (uri.scheme !== 'file') throw new Error('KOP-Editor benötigt eine lokale Datei.');
      const folder = studioScope.sourceFolder(vscode, uri) || vscode.workspace.getWorkspaceFolder?.(uri);
      return LadderDocument.open(uri, openContext.backupId ? vscode.Uri.parse(openContext.backupId).fsPath : undefined, folder?.uri.fsPath);
    },
    async resolveCustomEditor(document, panel) {
      panels.set(document, panel);
      const online = new LadderOnline({ document, target: () => target(document.uri), publish: () => panel.webview.postMessage({ type: 'online', online: online.view(), transfer: transfers.get(document)?.view() }), interval: () => vscode.workspace.getConfiguration?.('inform').get('hses.monitorIntervalMs', 1000) || 1000 });
      live.set(document, online);
      const transfer = new LadderTransfer({ document, target: () => target(document.uri), dirty,
        confirm: async (message, detail, action) => await vscode.window.showWarningMessage(message, { modal: true, detail }, action) === action,
        showDiff: (left, right, title) => vscode.commands.executeCommand('vscode.diff', vscode.Uri.file(left), vscode.Uri.file(right), title),
        publish: () => publish(document).catch(() => {}) });
      transfers.set(document, transfer);
      online.setVisible(panel.visible !== false);
      const visibility = panel.onDidChangeViewState?.(() => online.setVisible(panel.visible !== false));
      panel.webview.options = { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'resources')] };
      const asset = name => panel.webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, 'resources', name)).toString();
      panel.webview.html = ladderHtml({ nonce: crypto.randomBytes(24).toString('hex'), script: asset('ladder-editor.js'), style: asset('ladder-editor.css'), cspSource: panel.webview.cspSource });
      const listener = panel.webview.onDidReceiveMessage(async input => {
        try {
          if (!input || typeof input.action !== 'string') return;
          if (input.action === 'ready') { await publish(document); return; }
          if (input.action === 'onlineStop') { transfer.cancel(); online.stop(); await publish(document, undefined, input.requestId); return; }
          if (input.action === 'visibleNetworks') { online.setNetworks(input.ids); return; }
          if (!vscode.workspace.isTrusted) throw new Error('Bearbeitung benötigt einen vertrauenswürdigen Workspace.');
          if (transfer.busy) throw new Error('Eine Ladder-Aktion läuft bereits.');
          if (['onlineStart', 'ladderUpload', 'ladderDownload'].includes(input.action)) {
            online.stop();
            const message = await transfer.perform(() => input.action === 'onlineStart' ? transfer.startOnline(online) : input.action === 'ladderUpload' ? transfer.upload() : transfer.download());
            await publish(document, message, input.requestId); return;
          }
          if (online.enabled && ['edit', 'undo', 'redo'].includes(input.action)) throw new Error('Zum Bearbeiten Online anhalten.');
          if (input.action === 'save') { await vscode.commands.executeCommand('workbench.action.files.save'); await publish(document, document.dirty ? 'Änderungen noch nicht gespeichert.' : 'LST und Kommentare gespeichert.', input.requestId); return; }
          if (input.action === 'undo' || input.action === 'redo') { await vscode.commands.executeCommand(input.action); await publish(document, undefined, input.requestId); return; }
          if (input.action !== 'edit') return;
          if (online.enabled) throw new Error('Zum Bearbeiten Online anhalten.');
          const { before, after } = document.edit(input.operation, input.revision);
          if (before !== after) changes.fire({ document, label: 'Kontaktplan bearbeiten', undo() { document.restore(before); publish(document); }, redo() { document.restore(after); publish(document); } });
          await publish(document, 'Änderung übernommen · noch nicht gespeichert', input.requestId);
        } catch (error) { await publish(document, error.message, input.requestId); }
      });
      panel.onDidDispose(() => { transfer.dispose(); transfers.delete(document); online.dispose(); live.delete(document); visibility?.dispose(); listener.dispose(); panels.delete(document); });
    },
    async saveCustomDocument(document, token) {
      if (!vscode.workspace.isTrusted) throw new Error('Speichern benötigt einen vertrauenswürdigen Workspace.');
      try { const backup = await document.save({ dirty, cancelled: () => token.isCancellationRequested }); await publish(document, 'Gespeichert · lokale Sicherung: ' + backup); }
      catch (error) { await publish(document, error.message); throw error; }
    },
    async saveCustomDocumentAs(document, destination, token) {
      if (!vscode.workspace.isTrusted || destination.scheme !== 'file') throw new Error('Speichern benötigt ein lokales Ziel und einen vertrauenswürdigen Workspace.');
      await document.saveAs(destination.fsPath, { dirty, cancelled: () => token.isCancellationRequested });
    },
    async revertCustomDocument(document) { await document.revert(); await publish(document, 'Datei und Kommentare neu geladen.'); },
    async backupCustomDocument(document, context) { await document.backup(context.destination.fsPath); return { id: context.destination.toString(), delete: () => fs.unlink(context.destination.fsPath).catch(() => {}) }; }
  };
  const symbolWatcher = vscode.workspace.createFileSystemWatcher?.('**/.inform-symbols.json');
  if (symbolWatcher) {
    const refresh = () => Promise.all([...panels.keys()].map(document => publish(document).catch(() => {})));
    context.subscriptions.push(symbolWatcher, symbolWatcher.onDidCreate(refresh), symbolWatcher.onDidChange(refresh), symbolWatcher.onDidDelete(refresh));
  }
  context.subscriptions.push({ dispose() { for (const transfer of transfers.values()) transfer.dispose(); transfers.clear(); for (const online of live.values()) online.dispose(); live.clear(); } }, changes, vscode.window.registerCustomEditorProvider(VIEW_TYPE, provider, { webviewOptions: { retainContextWhenHidden: true }, supportsMultipleEditorsPerDocument: false }), vscode.commands.registerCommand('inform.ladder.open', async uri => {
    uri ||= (await vscode.window.showOpenDialog({ title: 'CIOPRG.LST im Kontaktplan öffnen', canSelectMany: false, filters: { 'Ladder-Programm': ['LST', 'lst'] } }))?.[0];
    if (uri) await vscode.commands.executeCommand('vscode.openWith', uri, VIEW_TYPE);
  }));
  return provider;
}
module.exports = { registerLadderEditor, VIEW_TYPE };
