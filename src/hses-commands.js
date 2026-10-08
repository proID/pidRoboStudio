'use strict';

const path = require('node:path');
const crypto = require('node:crypto');
const { HsesClient, fileName } = require('./hses-client');
const { preflight } = require('./transfer-preflight');
const nameSync = require('./name-sync');
const { currentProject, localFiles } = require('./studio-project');

const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');


function registerHsesCommands(context, vscode, createClient = options => new HsesClient(options)) {
  const ladderDirty = uri => uri?.scheme === 'file' && require('./ladder-document').isLadderDirty(uri.fsPath);
  const log = vscode.window.createOutputChannel('INFORM HSES');
  context.subscriptions.push(log);
  let busy = false;
  const progress = (title, operation) => vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title, cancellable: true }, async (display, token) => {
    const abort = new AbortController();
    const subscription = token.onCancellationRequested(() => abort.abort());
    if (token.isCancellationRequested) abort.abort();
    try { return await operation(abort.signal, display); } finally { subscription.dispose(); }
  });
  function command(id, action) {
    context.subscriptions.push(vscode.commands.registerCommand(id, async uri => {
      if (!vscode.workspace.isTrusted) { await vscode.window.showErrorMessage('HSES benötigt einen vertrauenswürdigen Workspace.'); return; }
      if (busy) { await vscode.window.showInformationMessage('Eine HSES-Aktion läuft bereits.'); return; }
      busy = true;
      try {
        const resource = uri || vscode.window.activeTextEditor?.document.uri || vscode.workspace.workspaceFolders?.[0]?.uri;
        const config = vscode.workspace.getConfiguration('inform', resource);
        let host = config.get('hses.host', '');
        if (!host) host = await vscode.window.showInputBox({ title: 'HSES: Roboter-IPv4-Adresse', prompt: 'Kann dauerhaft unter inform.hses.host gespeichert werden.', ignoreFocusOut: true });
        if (!host) return;
        const client = createClient({ host, port: config.get('hses.port', 10041), timeoutMs: config.get('hses.timeoutMs', 2000), retries: config.get('hses.retries', 2) });
        const unlock = await require('./studio-session').endpointLock(client.host, client.port);
        try { await action(client, config, resource); } finally { await unlock(); }
      } catch (error) {
        log.appendLine(`${new Date().toISOString()} FEHLER ${error.message}`);
        await vscode.window.showErrorMessage(error.message);
      } finally { busy = false; }
    }));
  }

  command('inform.hses.compare', (client, config, resource) => require('./hses-compare').compareFiles({ vscode, context, client, resource, progress, log }));

  command('inform.hses.download', async (client, config, resource) => {
    const types = ['JBI', 'DAT', 'CND', 'PRM', 'SYS', 'LST'];
    const all = 'Alles laden';
    const extension = await vscode.window.showQuickPick([all, ...types], { title: `Dateien von ${client.host} laden: Dateityp` });
    if (!extension) return;
    const files = await progress('HSES: Dateiliste laden', async signal => {
      const names = new Set();
      for (const type of extension === all ? types : [extension]) {
        if (signal.aborted) throw new Error('Download abgebrochen.');
        for (const name of await client.list(type, signal)) names.add(name);
      }
      return [...names];
    });
    if (!files.length) { await vscode.window.showInformationMessage('Keine Dateien gefunden.'); return; }
    const selected = extension === all ? files : await vscode.window.showQuickPick(files, { title: `${client.host}: Dateien herunterladen`, canPickMany: true });
    if (!selected?.length) return;
    const target = (await vscode.window.showOpenDialog({ title: 'Zielordner für Roboterdateien', defaultUri: resource && vscode.workspace.getWorkspaceFolder(resource)?.uri, canSelectFiles: false, canSelectFolders: true, canSelectMany: false }))?.[0];
    if (!target) return;
    const device = target.scheme === 'file' && currentProject.data?.devices.find(device => path.resolve(currentProject.folder(device)).toLowerCase() === path.resolve(target.fsPath).toLowerCase());
    if (device) {
      if (device.host !== client.host || device.port !== client.port) throw new Error('Datenordner gehört zu einem anderen Roboterziel.');
      const { StudioService } = require('./studio-service');
      const key = hash(currentProject.root).slice(0, 16);
      const dirty = file => require('./ladder-document').isLadderDirty(file) || vscode.workspace.textDocuments.some(doc => doc.uri.scheme === 'file' && path.resolve(doc.uri.fsPath).toLowerCase() === path.resolve(file).toLowerCase() && doc.isDirty);
      const service = new StudioService({ device, root: currentProject.folder(device), storage: path.join(context.globalStorageUri.fsPath, 'studio', key, device.id), dirty });
      const locals = await localFiles(service.root), expected = new Map();
      for (const name of selected) if (locals.has(name)) expected.set(name, hash(await service.readLocal(locals.get(name))));
      if (expected.size && await vscode.window.showWarningMessage(`Lokale Dateien überschreiben: ${[...expected.keys()].join(', ')}?`, { modal: true }, 'Überschreiben') !== 'Überschreiben') return;
      const report = await progress('HSES: Dateien herunterladen', signal => service.download(client, selected, signal, expected));
      await vscode.window.showInformationMessage(`${report.files.length} Datei(en) von ${client.host} heruntergeladen.`);
      return;
    }
    // Never overwrite an open dirty editor, even after filesystem confirmation.
    const existing = [];
    for (const name of selected) {
      const uri = vscode.Uri.joinPath(target, name);
      if (ladderDirty(uri) || vscode.workspace.textDocuments.some(doc => doc.uri.toString() === uri.toString() && doc.isDirty)) throw new Error(`Ungespeicherte Änderungen in ${name}. Bitte zuerst speichern oder schließen.`);
      try { await vscode.workspace.fs.stat(uri); existing.push(name); }
      catch (error) { if (error.code !== 'FileNotFound') throw error; }
    }
    if (existing.length && await vscode.window.showWarningMessage(`Lokale Dateien überschreiben: ${existing.join(', ')}?`, { modal: true }, 'Überschreiben') !== 'Überschreiben') return;
    let count = 0;
    await progress('HSES: Dateien herunterladen', async signal => {
      for (const name of selected) {
        const bytes = await client.download(name, signal);
        if (signal.aborted) throw new Error('Download abgebrochen.');
        const uri = vscode.Uri.joinPath(target, name);
        if (ladderDirty(uri) || vscode.workspace.textDocuments.some(doc => doc.uri.toString() === uri.toString() && doc.isDirty)) throw new Error(`Ungespeicherte Änderungen in ${name}.`);
        if (uri.scheme === 'file' && nameSync.isNameFile(name)) {
          const device = currentProject.deviceFor(uri.fsPath);
          if (device && (device.host !== client.host || path.resolve(currentProject.folder(device)).toLowerCase() !== path.resolve(target.fsPath).toLowerCase())) throw new Error('Namensdateien bitte in den Geräteordner des passenden Roboters laden.');
          await nameSync.installNameFile(target.fsPath, name, bytes, { signal, dirty: file => vscode.workspace.textDocuments.some(doc => doc.uri.scheme === 'file' && path.resolve(doc.uri.fsPath).toLowerCase() === path.resolve(file).toLowerCase() && doc.isDirty) });
        } else await vscode.workspace.fs.writeFile(uri, bytes);
        count++;
        log.appendLine(`${new Date().toISOString()} DOWNLOAD ${client.host}:${client.port}/${name} -> ${uri.toString()} SHA256 ${hash(bytes)}`);
      }
    });
    await vscode.window.showInformationMessage(`${count} Datei(en) von ${client.host} heruntergeladen.`);
  });

  command('inform.hses.upload', async (client, config, resource) => {
    const devices = require('./studio-project').currentProject.data?.devices || [];
    if (devices.some(device => device.host === client.host && device.port === client.port && device.readOnly !== false)) throw new Error('Dieses Roboterziel ist im Studio-Projekt schreibgeschützt.');
    const source = (await vscode.window.showOpenDialog({ title: 'Datei auf Roboter laden', defaultUri: resource, canSelectFiles: true, canSelectFolders: false, canSelectMany: false, filters: { 'Yaskawa-Dateien': ['JBI', 'DAT', 'CND', 'PRM', 'SYS', 'LST'] } }))?.[0];
    if (!source) return;
    if (ladderDirty(source) || vscode.workspace.textDocuments.some(doc => doc.uri.toString() === source.toString() && doc.isDirty)) throw new Error('Die Datei hat ungespeicherte Änderungen. Bitte zuerst speichern.');
    const name = fileName(path.posix.basename(source.path).toUpperCase());
    const extension = name.split('.').pop();
    const bytes = Buffer.from(await vscode.workspace.fs.readFile(source));
    if (bytes.length > 32 * 1024 * 1024) throw new Error('Die Datei überschreitet 32 MiB.');
    const sourceDevice = currentProject.deviceFor(source.fsPath);
    const targetDevices = devices.filter(device => device.host === client.host && device.port === client.port);
    const targetDevice = sourceDevice?.host === client.host && sourceDevice?.port === client.port ? sourceDevice : targetDevices.length === 1 ? targetDevices[0] : undefined;
    const check = preflight(name, bytes, {
      profile: config.get('controller.profile'), languageLevel: config.get('controller.languageLevel'), installedOptions: config.get('controller.installedOptions'),
      customInstructions: targetDevice?.customInstructions || []
    });
    const files = await progress('HSES: Upload vorbereiten', signal => client.list(extension, signal));
    const exists = files.includes(name);
    const before = exists ? await progress('HSES: Original vom Roboter sichern', signal => client.download(name, signal)) : undefined;
    if (before?.equals(bytes)) { await vscode.window.showInformationMessage('Die Datei auf dem Roboter ist bereits bytegleich.'); return; }
    const folder = vscode.Uri.joinPath(context.globalStorageUri, 'hses', `${stamp()}-${crypto.randomBytes(4).toString('hex')}`);
    await vscode.workspace.fs.createDirectory(folder);
    const prepared = vscode.Uri.joinPath(folder, `upload-${name}`);
    const backup = vscode.Uri.joinPath(folder, name);
    const reportUri = vscode.Uri.joinPath(folder, 'transfer.json');
    await vscode.workspace.fs.writeFile(prepared, bytes);
    if (before) await vscode.workspace.fs.writeFile(backup, before);
    else await vscode.workspace.fs.writeFile(backup, Buffer.alloc(0));
    const report = { target: `${client.host}:${client.port}`, name, existed: exists, sha256: hash(bytes), previousSha256: before && hash(before), preflight: check, state: 'prepared', timestamp: new Date().toISOString() };
    const record = () => vscode.workspace.fs.writeFile(reportUri, Buffer.from(JSON.stringify(report, null, 2)));
    await record();
    log.appendLine(`${new Date().toISOString()} UPLOAD VORBEREITET ${client.host}:${client.port}/${name} Bericht: ${reportUri.fsPath}`);
    await vscode.commands.executeCommand('vscode.diff', backup, prepared, `${name}: ${exists ? 'Roboterstand' : 'Neue Datei'} ↔ Upload`);
    const details = `${check.summary}\n${check.diagnostics.length} Warnung(en).\n${exists ? `Original gesichert: ${backup.fsPath}` : 'Neue Datei auf dem Roboter.'}\nStatische Prüfungen gewährleisten keine sichere Roboterbewegung.`;
    if (await vscode.window.showWarningMessage(`${name} auf ${client.host}:${client.port} laden?`, { modal: true, detail: details }, 'Auf Roboter laden') !== 'Auf Roboter laden') return;
    // Recheck the remote snapshot after the user has inspected the diff.
    await progress('HSES: Zielstand prüfen und Datei übertragen', async signal => {
      if (exists) {
        const current = await client.download(name, signal);
        if (!current.equals(before)) throw new Error('Die Roboterdatei wurde seit der Vorschau geändert. Upload erneut starten.');
      } else if ((await client.list(extension, signal)).includes(name)) throw new Error('Die Zieldatei wurde inzwischen angelegt. Upload erneut starten.');
      report.state = 'uploading';
      await record();
      try {
        await client.upload(name, bytes, signal);
        report.state = 'acknowledged';
        const actual = await client.download(name, signal);
        report.verifiedSha256 = hash(actual);
        report.state = actual.equals(bytes) ? 'verified' : 'verification-mismatch';
        await record();
        if (!actual.equals(bytes)) throw new Error('Upload bestätigt, aber zurückgelesene Datei weicht ab. Controller kann Dateien normalisieren; Backup und Bericht prüfen.');
      } catch (error) {
        report.error = error.message;
        if (report.state === 'uploading') report.state = 'uncertain';
        await record();
        throw error;
      }
    });
    log.appendLine(`${new Date().toISOString()} UPLOAD VERIFIZIERT ${client.host}:${client.port}/${name} SHA256 ${hash(bytes)} Bericht: ${reportUri.fsPath}`);
    await vscode.window.showInformationMessage(`${name} auf ${client.host} geladen und bytegenau zurückgelesen.`);
  });
}

module.exports = { registerHsesCommands, preflight };
