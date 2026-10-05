'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { compareContent } = require('./file-comparison');
const { localFiles, atomicJson, TYPES, inside, dataFile } = require('./studio-project');
const { fileName } = require('./hses-client');
const { preflight } = require('./transfer-preflight');
const { semanticDiff } = require('./studio-analysis');
const { StudioStore } = require('./studio-store');
const { comparisonSkipReason } = require('./studio-file-policy');
const { isNameFile, installNameFile } = require('./name-sync');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const checkAbort = signal => { if (signal?.aborted) throw new Error('Aktion abgebrochen.'); };
const changedSinceComparison = message => Object.assign(new Error(message), { code: 'COMPARISON_CHANGED' });

class StudioService {
  constructor({ device, root, storage, dirty = () => false, progress = () => {} }) {
    Object.assign(this, { device: { ...device }, root, storage, dirty, progress });
  }
  async operation(kind) {
    const id = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
    const directory = path.join(this.storage, id);
    await fs.mkdir(directory, { recursive: true });
    const report = { version: 1, id, kind, device: this.device, root: this.root, started: new Date().toISOString(), state: 'running', files: [] };
    const save = () => atomicJson(path.join(directory, 'report.json'), report);
    await save();
    return { directory, report, save };
  }
  async list(client, types, signal) {
    if (!Array.isArray(types) || !types.length || types.some(type => !TYPES.includes(type))) throw new Error('Mindestens einen gültigen Dateityp auswählen.');
    const names = new Set();
    for (const type of types) { checkAbort(signal); for (const name of await client.list(type, signal)) names.add(fileName(name)); }
    return names;
  }
  async readLocal(file) {
    if (this.dirty(file)) throw new Error('Datei hat ungespeicherte Änderungen. Zuerst speichern.');
    return fs.readFile(file);
  }
  async compareFile(client, item, directory, snapshotId, signal) {
    try {
      const offline = item.offline ? await this.readLocal(item.localPath) : undefined;
      const online = item.online ? await client.download(item.name, signal) : undefined;
      checkAbort(signal);
      const content = compareContent(item.name, online, offline);
      item.headerOnly = content.headerOnly;
      item.status = !item.online ? 'offline-only' : !item.offline ? 'online-only' : content.equal ? 'equal' : 'changed';
      item.onlineHash = online && hash(online); item.offlineHash = offline && hash(offline);
      item.semantic = semanticDiff(item.name, online, offline);
      item.onlineSnapshot = path.join(directory, `${snapshotId}-online.bin`);
      item.offlineSnapshot = path.join(directory, `${snapshotId}-offline.bin`);
      await fs.writeFile(item.onlineSnapshot, online || Buffer.alloc(0));
      await fs.writeFile(item.offlineSnapshot, offline || Buffer.alloc(0));
    } catch (error) { checkAbort(signal); item.status = 'error'; item.error = error.message; }
    return item;
  }
  async updateComparisonFromTransfer(report, transfer) {
    const targetMatches = candidate => candidate?.root === this.root && candidate.device?.id === this.device.id && candidate.device.host === this.device.host && candidate.device.port === this.device.port;
    if (report?.kind !== 'compare' || !/^\d+-[a-f0-9]+$/.test(report.id) || !targetMatches(report) || !targetMatches(transfer)) throw new Error('Transfer gehört nicht zum aktuellen Vergleich.');
    const files = new Map(report.files.map(item => [item.name, item])), directory = path.join(this.storage, report.id);
    for (const received of transfer.files) {
      const name = fileName(received.name);
      if (comparisonSkipReason(this.device, name)) continue;
      if (!report.types.includes(name.split('.').pop())) continue;
      const previous = files.get(name);
      let source, expectedHash, online = true;
      if (received.readback && received.actualHash) { source = received.readback; expectedHash = received.actualHash; }
      else if (transfer.kind === 'download' && received.payload) { source = received.payload; expectedHash = received.hash; }
      else if (transfer.state === 'prepared') { source = received.backup; expectedHash = received.beforeHash; online = received.existed; }
      else if (received.state === 'unchanged') { source = received.payload; expectedHash = received.actualHash; }
      if (!source) {
        if (previous && ['uploading', 'acknowledged', 'uncertain', 'verification-mismatch'].includes(received.state)) files.set(name, { ...previous, status: 'error', error: 'Übertragungsstand ungewiss; diese Datei einzeln aktualisieren.', transferState: received.state });
        continue;
      }
      const localPath = received.localPath && inside(this.root, received.localPath) ? received.localPath : previous?.localPath || path.join(this.root, name);
      const item = { name, localPath, online, offline: false, comparedAt: new Date().toISOString(), transferState: received.state };
      try {
        if (!inside(this.storage, await fs.realpath(source)) || !inside(this.root, localPath)) throw new Error('Dateipfad außerhalb des Transferbereichs.');
        const remoteBytes = await fs.readFile(source);
        if (online ? hash(remoteBytes) !== expectedHash : remoteBytes.length !== 0) throw new Error('Transferaufnahme wurde verändert.');
        let localBytes;
        try { localBytes = await this.readLocal(localPath); item.offline = true; } catch (error) { if (error.code !== 'ENOENT') throw error; }
        item.onlineHash = online ? expectedHash : undefined; item.offlineHash = localBytes && hash(localBytes);
        const content = compareContent(name, online ? remoteBytes : undefined, localBytes);
        item.headerOnly = content.headerOnly;
        item.status = !online ? 'offline-only' : !item.offline ? 'online-only' : content.equal ? 'equal' : 'changed';
        item.semantic = semanticDiff(name, online ? remoteBytes : undefined, localBytes);
        const snapshotId = crypto.randomBytes(12).toString('hex');
        item.onlineSnapshot = path.join(directory, `${snapshotId}-online.bin`); item.offlineSnapshot = path.join(directory, `${snapshotId}-offline.bin`);
        await fs.writeFile(item.onlineSnapshot, remoteBytes); await fs.writeFile(item.offlineSnapshot, localBytes || Buffer.alloc(0));
        if (received.state === 'verification-mismatch') item.transferNote = 'Übertragen · Rücklesung weicht ab. Unterschied prüfen oder Online übernehmen.';
      } catch (error) { item.status = 'error'; item.error = error.message; }
      await new StudioStore(this).annotate({ files: [item] }); files.set(name, item);
    }
    const updated = { ...report, updated: new Date().toISOString(), files: [...files.values()] };
    updated.state = updated.files.some(file => file.error) ? 'partial' : 'complete';
    await atomicJson(path.join(directory, 'report.json'), updated);
    return updated;
  }
  // Explicit row comparison/recovery; successful transfers use their existing receipt.
  async refreshComparedFile(client, report, name, signal, { allowNew = false } = {}) {
    name = fileName(name);
    if (comparisonSkipReason(this.device, name)) throw new Error('Datei ist vom Vergleich ausgenommen. Markierung zuerst aufheben.');
    if (report.kind !== 'compare' || !/^\d+-[a-f0-9]+$/.test(report.id) || report.root !== this.root || report.device.id !== this.device.id || report.device.host !== this.device.host || report.device.port !== this.device.port || (!allowNew && !report.files.some(item => item.name === name))) throw new Error('Ungültiger Dateivergleich.');
    checkAbort(signal);
    const types = [...new Set([...report.types, ...(allowNew ? [name.split('.').pop()] : [])])];
    const local = await localFiles(this.root, types), remote = await this.list(client, [name.split('.').pop()], signal);
    if (allowNew && !local.has(name) && !remote.has(name)) throw new Error('Ausgewählte Datei ist weder lokal noch online vorhanden.');
    const item = await this.compareFile(client, { name, localPath: local.get(name), online: remote.has(name), offline: local.has(name) }, path.join(this.storage, report.id), crypto.randomBytes(12).toString('hex'), signal);
    item.comparedAt = new Date().toISOString(); await new StudioStore(this).annotate({ files: [item] }); checkAbort(signal);
    const files = new Map(report.files.map(previous => [previous.name, previous])); files.set(name, item);
    const updated = { ...report, types, updated: item.comparedAt, files: [...files.values()], skipped: (report.skipped || []).filter(previous => previous.name !== name) };
    updated.state = updated.files.some(file => file.error) ? 'partial' : 'complete';
    await atomicJson(path.join(this.storage, report.id, 'report.json'), updated); return updated;
  }
  async compare(client, types, signal, selectedNames) {
    if (selectedNames !== undefined && (!Array.isArray(selectedNames) || !selectedNames.length || selectedNames.length > 5000)) throw new Error('Dateien für den Vergleich auswählen.');
    const selection = selectedNames && [...new Set(selectedNames.map(fileName))];
    if (selection) types = [...new Set(selection.map(name => name.split('.').pop()))];
    const local = await localFiles(this.root, types);
    const remote = await this.list(client, types, signal);
    if (selection?.some(name => !local.has(name) && !remote.has(name))) throw new Error('Ausgewählte Datei ist weder lokal noch online vorhanden.');
    const op = await this.operation('compare');
    op.report.types = types;
    try {
      const candidates = (selection || [...new Set([...local.keys(), ...remote])]).sort();
      op.report.skipped = candidates.filter(name => comparisonSkipReason(this.device, name)).map(name => ({ name, reason: comparisonSkipReason(this.device, name) }));
      const names = candidates.filter(name => !comparisonSkipReason(this.device, name));
      for (const [index, name] of names.entries()) {
        checkAbort(signal); this.progress(`${index + 1}/${names.length}: ${name}`);
        const item = await this.compareFile(client, { name, localPath: local.get(name), online: remote.has(name), offline: local.has(name) }, op.directory, index, signal);
        op.report.files.push(item); await op.save();
      }
      op.report.state = op.report.files.some(item => item.error) ? 'partial' : 'complete';
      await new StudioStore(this).annotate(op.report);
    } catch (error) { op.report.state = signal?.aborted ? 'cancelled' : 'failed'; op.report.error = error.message; throw error; }
    finally { op.report.finished = new Date().toISOString(); await op.save(); }
    return op.report;
  }
  async prepare(client, names, signal, restoreFiles) {
    if (!Array.isArray(names) || !names.length || names.length > 5000) throw new Error('Dateien für den Upload auswählen.');
    const local = restoreFiles || await localFiles(this.root);
    const remote = await this.list(client, [...new Set(names.map(name => fileName(name).split('.').pop()))], signal);
    const op = await this.operation(restoreFiles ? 'restore' : 'upload');
    try {
      for (const [index, name] of [...new Set(names)].entries()) {
        checkAbort(signal); this.progress(`Prüfen: ${name}`);
        const source = local.get(name);
        if (!source) throw new Error(`Lokale Datei fehlt: ${name}`);
        const bytes = await this.readLocal(source);
        if (bytes.length > 32 * 1024 * 1024) throw new Error(`${name} überschreitet 32 MiB.`);
        const check = preflight(name, bytes, this.device);
        const before = remote.has(name) ? await client.download(name, signal) : undefined;
        checkAbort(signal);
        const item = { name, localPath: source, hash: hash(bytes), beforeHash: before && hash(before), existed: Boolean(before), check, state: before?.equals(bytes) ? 'unchanged' : 'prepared', payload: path.join(op.directory, `${index}-payload.bin`), backup: path.join(op.directory, `${index}-backup.bin`) };
        item.semantic = semanticDiff(name, before, bytes);
        await fs.writeFile(item.payload, bytes);
        await fs.writeFile(item.backup, before || Buffer.alloc(0));
        op.report.files.push(item); await op.save();
      }
      op.report.state = 'prepared'; await op.save();
      return op.report;
    } catch (error) { op.report.state = signal?.aborted ? 'cancelled' : 'failed'; op.report.error = error.message; await op.save(); throw error; }
  }
  async apply(client, report, signal) {
    if (this.device.readOnly !== false) throw new Error('Dieses Geräteprofil ist schreibgeschützt.');
    if (!['upload', 'restore'].includes(report.kind) || report.state !== 'prepared' || report.device.id !== this.device.id || report.device.host !== this.device.host || report.device.port !== this.device.port) throw new Error('Transferplan passt nicht zum ausgewählten Ziel.');
    const file = path.join(this.storage, report.id, 'report.json');
    const save = () => atomicJson(file, report);
    report.state = 'validating'; await save();
    try {
      // Check the entire batch before the first write. Check remote again just before each file.
      for (const item of report.files) {
        checkAbort(signal);
        if (hash(await fs.readFile(item.payload)) !== item.hash || hash(await this.readLocal(item.localPath)) !== item.hash) throw new Error(`${item.name}: Lokaler Stand wurde nach der Vorschau verändert.`);
        if (item.existed && hash(await fs.readFile(item.backup)) !== item.beforeHash) throw new Error(`${item.name}: Sicherung wurde verändert.`);
      }
      for (const item of report.files) {
        checkAbort(signal);
        this.progress(`Übertragen: ${item.name}`);
        if (item.existed) {
          if (hash(await client.download(item.name, signal)) !== item.beforeHash) throw new Error(`${item.name}: Roboterstand seit der Vorschau geändert.`);
        } else if ((await client.list(item.name.split('.').pop(), signal)).includes(item.name)) throw new Error(`${item.name}: Zieldatei wurde inzwischen angelegt.`);
        if (hash(await this.readLocal(item.localPath)) !== item.hash) throw new Error(`${item.name}: Lokaler Stand wurde verändert.`);
        if (item.state === 'unchanged') { item.actualHash = item.beforeHash; await save(); continue; }
        item.state = 'uploading'; await save();
        try {
          const payload = await fs.readFile(item.payload);
          if (hash(payload) !== item.hash) throw new Error(`${item.name}: Upload-Snapshot wurde verändert.`);
          await client.upload(item.name, payload, signal);
          item.state = 'acknowledged'; await save();
          const actual = await client.download(item.name, signal);
          item.actualHash = hash(actual);
          item.readback = path.join(this.storage, report.id, `${report.files.indexOf(item)}-readback.bin`);
          await fs.writeFile(item.readback, actual);
          item.state = item.actualHash === item.hash ? 'verified' : 'verification-mismatch';
          await save();
          if (item.state !== 'verified') throw new Error(`${item.name}: Rückleseprüfung weicht ab.`);
        } catch (error) { if (item.state === 'uploading') item.state = 'uncertain'; item.error = error.message; await save(); throw error; }
      }
      report.state = 'verified';
    } catch (error) { report.state = signal?.aborted ? 'cancelled' : 'failed'; report.error = error.message; error.transferReport = report; throw error; }
    finally { report.finished = new Date().toISOString(); await save(); }
  }
  async download(client, names, signal, expected = new Map(), expectedOnline = new Map()) {
    const local = await localFiles(this.root);
    const op = await this.operation('download');
    try {
      for (const name of names) {
        checkAbort(signal); fileName(name); this.progress(`Herunterladen: ${name}`);
        const target = await dataFile(this.root, name, local);
        let current;
        try { current = await this.readLocal(target); } catch (error) { if (error.code !== 'ENOENT') throw error; }
        const bytes = await client.download(name, signal); checkAbort(signal);
        const item = { name, localPath: target, state: 'received', hash: hash(bytes), payload: path.join(op.directory, `${op.report.files.length}-received.bin`) };
        await fs.writeFile(item.payload, bytes); op.report.files.push(item); await op.save();
        if ((current && hash(current)) !== expected.get(name)) throw changedSinceComparison(`${name}: Lokaler Stand seit der Auswahl geändert.`);
        if (expectedOnline.has(name) && hash(bytes) !== expectedOnline.get(name)) throw changedSinceComparison(`${name}: Online-Stand seit dem Vergleich geändert.`);
        if (current) { item.backup = path.join(op.directory, `${op.report.files.length}-local-backup.bin`); item.backupHash = hash(current); await fs.writeFile(item.backup, current); }
        // A second local check avoids overwriting edits made while downloading.
        let latest;
        try { latest = await this.readLocal(target); } catch (error) { if (error.code !== 'ENOENT') throw error; }
        if ((latest && hash(latest)) !== expected.get(name)) throw changedSinceComparison(`${name}: Lokale Datei während des Downloads geändert.`);
        if (isNameFile(name)) { item.nameSync = await installNameFile(this.root, name, bytes, { dirty: this.dirty, signal, expected: expected.get(name) }); } else {
        const temp = `${target}.studio-${op.report.id}.tmp`;
        await fs.writeFile(temp, bytes, { flag: 'wx' });
        try { await fs.rename(temp, target); } catch (error) { await fs.unlink(temp).catch(() => {}); throw error; }
        }
        item.state = 'saved'; await op.save();
      }
      op.report.state = 'complete';
    } catch (error) { op.report.state = signal?.aborted ? 'cancelled' : 'failed'; op.report.error = error.message; error.transferReport = op.report; throw error; }
    finally { op.report.finished = new Date().toISOString(); await op.save(); }
    return op.report;
  }
  async history(limit = 100) {
    const entries = await fs.readdir(this.storage, { withFileTypes: true }).catch(error => { if (error.code === 'ENOENT') return []; throw error; });
    const reports = [];
    for (const entry of entries.filter(item => item.isDirectory() && /^\d+-[a-f0-9]+$/.test(item.name)).sort((a, b) => b.name.localeCompare(a.name)).slice(0, limit)) {
      try {
        const directory = path.join(this.storage, entry.name);
        const report = JSON.parse(await fs.readFile(path.join(directory, 'report.json'), 'utf8'));
        if (report.id !== entry.name || report.device.id !== this.device.id || !Array.isArray(report.files)) continue;
        for (const item of report.files) for (const key of ['backup', 'payload', 'readback', 'onlineSnapshot', 'offlineSnapshot']) {
          if (item[key] && !inside(directory, await fs.realpath(item[key]))) throw new Error('Snapshot außerhalb des Berichtsordners.');
        }
        reports.push(report);
      } catch { /* Incomplete or invalid reports cannot be used for restoration. */ }
    }
    return reports;
  }
}

module.exports = { StudioService, hash };
