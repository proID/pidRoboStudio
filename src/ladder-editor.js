'use strict';
const fs = require('node:fs/promises');
const crypto = require('node:crypto');
const path = require('node:path');
const { LadderDocument } = require('./ladder-document');
const { ladderHtml } = require('./ladder-view');
const VIEW_TYPE = 'inform.ladderEditor';

function registerLadderEditor(context, vscode) {
  const changes = new vscode.EventEmitter(), panels = new Map();
  const dirty = file => vscode.workspace.textDocuments.some(doc => doc.uri.scheme === 'file' && path.resolve(doc.uri.fsPath).toLowerCase() === path.resolve(file).toLowerCase() && doc.isDirty);
  const publish = (document, message, requestId) => panels.get(document)?.webview.postMessage({ type: 'state', state: document.view(), message, requestId, trusted: vscode.workspace.isTrusted });
  const provider = {
    onDidChangeCustomDocument: changes.event,
    async openCustomDocument(uri, openContext) {
      if (uri.scheme !== 'file') throw new Error('KOP-Editor benötigt eine lokale Datei.');
      return LadderDocument.open(uri, openContext.backupId ? vscode.Uri.parse(openContext.backupId).fsPath : undefined);
    },
    async resolveCustomEditor(document, panel) {
      panels.set(document, panel);
      panel.webview.options = { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'resources')] };
      const asset = name => panel.webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, 'resources', name)).toString();
      panel.webview.html = ladderHtml({ nonce: crypto.randomBytes(24).toString('hex'), script: asset('ladder-editor.js'), style: asset('ladder-editor.css'), cspSource: panel.webview.cspSource });
      const listener = panel.webview.onDidReceiveMessage(async input => {
        try {
          if (!input || typeof input.action !== 'string') return;
          if (input.action === 'ready') { publish(document); return; }
          if (!vscode.workspace.isTrusted) throw new Error('Bearbeitung benötigt einen vertrauenswürdigen Workspace.');
          if (input.action === 'save') { await vscode.commands.executeCommand('workbench.action.files.save'); publish(document, document.dirty ? 'Änderungen noch nicht gespeichert.' : 'LST und Kommentare gespeichert.', input.requestId); return; }
          if (input.action === 'undo' || input.action === 'redo') { await vscode.commands.executeCommand(input.action); publish(document, undefined, input.requestId); return; }
          if (input.action !== 'edit') return;
          const { before, after } = document.edit(input.operation, input.revision);
          if (before !== after) changes.fire({ document, label: 'Kontaktplan bearbeiten', undo() { document.restore(before); publish(document); }, redo() { document.restore(after); publish(document); } });
          publish(document, 'Änderung übernommen · noch nicht gespeichert', input.requestId);
        } catch (error) { publish(document, error.message, input.requestId); }
      });
      panel.onDidDispose(() => { listener.dispose(); panels.delete(document); });
    },
    async saveCustomDocument(document, token) {
      if (!vscode.workspace.isTrusted) throw new Error('Speichern benötigt einen vertrauenswürdigen Workspace.');
      try { const backup = await document.save({ dirty, cancelled: () => token.isCancellationRequested }); publish(document, 'Gespeichert · lokale Sicherung: ' + backup); }
      catch (error) { publish(document, error.message); throw error; }
    },
    async saveCustomDocumentAs(document, destination, token) {
      if (!vscode.workspace.isTrusted || destination.scheme !== 'file') throw new Error('Speichern benötigt ein lokales Ziel und einen vertrauenswürdigen Workspace.');
      await document.saveAs(destination.fsPath, { dirty, cancelled: () => token.isCancellationRequested });
    },
    async revertCustomDocument(document) { await document.revert(); publish(document, 'Datei und Kommentare neu geladen.'); },
    async backupCustomDocument(document, context) { await document.backup(context.destination.fsPath); return { id: context.destination.toString(), delete: () => fs.unlink(context.destination.fsPath).catch(() => {}) }; }
  };
  context.subscriptions.push(changes, vscode.window.registerCustomEditorProvider(VIEW_TYPE, provider, { webviewOptions: { retainContextWhenHidden: true }, supportsMultipleEditorsPerDocument: false }), vscode.commands.registerCommand('inform.ladder.open', async uri => {
    uri ||= (await vscode.window.showOpenDialog({ title: 'CIOPRG.LST im Kontaktplan öffnen', canSelectMany: false, filters: { 'Ladder-Programm': ['LST', 'lst'] } }))?.[0];
    if (uri) await vscode.commands.executeCommand('vscode.openWith', uri, VIEW_TYPE);
  }));
  return provider;
}
module.exports = { registerLadderEditor, VIEW_TYPE };
