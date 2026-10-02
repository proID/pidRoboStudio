'use strict';

const crypto = require('node:crypto');
const path = require('node:path');
const { currentProject, localFiles } = require('./studio-project');
const { compareContent } = require('./file-comparison');
const { fileName } = require('./hses-client');
const { bindDocument } = require('./studio-scope');
const TYPES = ['JBI', 'DAT', 'CND', 'PRM', 'SYS', 'LST'];
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

async function compareFiles({ vscode, context, client, resource, progress, log }) {
  const types = await vscode.window.showQuickPick(TYPES, {
    title: 'Online/Offline-Vergleich: Dateitypen', canPickMany: true,
    placeHolder: 'Einen oder mehrere Dateitypen auswählen'
  });
  if (!types?.length) return;
  const folder = (await vscode.window.showOpenDialog({
    title: 'Offline-Ordner auswählen (Projekt-Datenordner einschließlich Unterordnern)',
    defaultUri: resource && vscode.workspace.getWorkspaceFolder(resource)?.uri,
    canSelectFiles: false, canSelectFolders: true, canSelectMany: false
  }))?.[0];
  if (!folder) return;
  const root = vscode.Uri.joinPath(context.globalStorageUri, 'hses', `compare-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`);
  const report = { target: `${client.host}:${client.port}`, folder: folder.toString(), types, started: new Date().toISOString(), files: [] };
  await progress('HSES: Online/Offline vergleichen', async (signal, display) => {
    const cancelled = () => { if (signal.aborted) throw new Error('Vergleich abgebrochen.'); };
    const local = new Map();
    const device = folder.scheme === 'file' && currentProject.data?.devices.find(device => path.resolve(currentProject.folder(device)).toLowerCase() === path.resolve(folder.fsPath).toLowerCase());
    if (device) {
      for (const [name, file] of await localFiles(currentProject.folder(device), types)) local.set(name, vscode.Uri.file(file));
    } else for (const [name, type] of await vscode.workspace.fs.readDirectory(folder)) {
      if (type !== vscode.FileType.File || !types.includes(name.split('.').pop().toUpperCase())) continue;
      const key = name.toUpperCase();
      if (local.has(key)) throw new Error(`Mehrdeutiger lokaler Dateiname: ${key}. Groß-/Kleinschreibung allein unterscheidet HSES-Dateien nicht.`);
      local.set(key, vscode.Uri.joinPath(folder, name));
    }
    const online = new Set();
    for (const type of types) {
      cancelled();
      for (const name of await client.list(type, signal)) online.add(fileName(name));
    }
    const names = [...new Set([...online, ...local.keys()])].sort();
    await vscode.workspace.fs.createDirectory(root);
    for (const [index, name] of names.entries()) {
      cancelled();
      display?.report?.({ message: `${index + 1}/${names.length}: ${name}`, increment: 100 / names.length });
      const item = { name, online: online.has(name), offline: local.has(name) };
      try {
        const uri = local.get(name);
        if (uri && ((uri.scheme === 'file' && require('./ladder-document').isLadderDirty(uri.fsPath)) || vscode.workspace.textDocuments.some(doc => doc.uri.toString() === uri.toString() && doc.isDirty))) {
          throw new Error('Ungespeicherte Editoränderungen: Datei zuerst speichern und Vergleich erneut starten.');
        }
        const offlineBytes = uri ? Buffer.from(await vscode.workspace.fs.readFile(uri)) : undefined;
        const onlineBytes = item.online ? await client.download(name, signal) : undefined;
        cancelled();
        const content = compareContent(name, onlineBytes, offlineBytes);
        item.headerOnly = content.headerOnly;
        item.status = !item.online ? 'Nur offline' : !item.offline ? 'Nur online' : content.equal ? 'Gleich' : 'Geändert';
        item.onlineSha256 = onlineBytes && hash(onlineBytes);
        item.offlineSha256 = offlineBytes && hash(offlineBytes);
        // Numbered snapshots avoid platform-specific filename collisions and never touch the originals.
        const onlineUri = vscode.Uri.joinPath(root, `${index}-online.${name.split('.').pop()}`);
        const offlineUri = vscode.Uri.joinPath(root, `${index}-offline.${name.split('.').pop()}`);
        await vscode.workspace.fs.writeFile(onlineUri, onlineBytes || Buffer.alloc(0));
        await vscode.workspace.fs.writeFile(offlineUri, offlineBytes || Buffer.alloc(0));
        item.onlineSnapshot = onlineUri.toString();
        item.offlineSnapshot = offlineUri.toString();
      } catch (error) {
        cancelled();
        item.status = 'Fehler';
        item.error = error.message;
      }
      report.files.push(item);
    }
    cancelled();
    report.finished = new Date().toISOString();
    await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(root, 'compare.json'), Buffer.from(JSON.stringify(report, null, 2)));
  });
  const summary = ['Geändert', 'Nur online', 'Nur offline', 'Gleich', 'Fehler']
    .map(status => `${report.files.filter(item => item.status === status).length} ${status.toLowerCase()}`).join(' · ');
  log.appendLine(`${new Date().toISOString()} VERGLEICH ${report.target}: ${summary}; Bericht: ${root.fsPath}`);
  if (!report.files.length) { await vscode.window.showInformationMessage('Für diese Dateitypen wurden online und offline keine Dateien gefunden.'); return; }
  const results = report.files.map(item => ({
    label: item.name, description: item.status,
    detail: item.error || (item.headerOnly ? 'Unterschiedliche Aktualwerte' : undefined) || (item.status === 'Geändert' ? 'Byteunterschied: einschließlich Codierung und Zeilenenden' : undefined), item
  }));
  while (true) {
    const selected = await vscode.window.showQuickPick(results, {
      title: `Online/Offline: ${summary}`, placeHolder: 'Datei zum Vergleichen auswählen · Esc zum Schließen', matchOnDescription: true
    });
    if (!selected) return;
    const item = selected.item;
    if (item.error) { await vscode.window.showErrorMessage(`${item.name}: ${item.error}`); continue; }
    const online = vscode.Uri.parse(item.onlineSnapshot), offline = vscode.Uri.parse(item.offlineSnapshot);
    const source = { name: path.basename(folder.fsPath), uri: folder, index: 0 };
    context.subscriptions?.push(bindDocument(online, source), bindDocument(offline, source));
    await vscode.commands.executeCommand('vscode.diff', online, offline,
      `${item.name}: Online (${client.host}${item.online ? '' : ', fehlt'}) ↔ Offline${item.offline ? '' : ' (fehlt)'} · Momentaufnahme`);
  }
}

module.exports = { compareFiles };
