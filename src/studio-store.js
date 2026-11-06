'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { promisify } = require('node:util');
const { atomicJson, inside, localFiles, validateProject, PROJECT_FILE } = require('./studio-project');
const gzip = promisify(zlib.gzip), gunzip = promisify(zlib.gunzip);
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const limit = 128 * 1024 * 1024;
const identity = device => `${device.id}@${device.host}:${device.port || 10041}`;
const safeId = id => { if (!/^[a-zA-Z0-9_-]{1,100}$/.test(id)) throw new Error('Ungültige Standkennung.'); return id; };

function threeWay(base, local, online) {
  if (base === undefined) return 'no-baseline';
  if (local === online) return local === base ? 'unchanged' : 'same-change';
  if (local === base) return 'online-changed';
  if (online === base) return 'local-changed';
  return 'conflict';
}

class StudioStore {
  constructor(service) { this.service = service; this.root = path.join(service.storage, 'engineering'); }
  async baseline() {
    try { const value = JSON.parse(await fs.readFile(path.join(this.root, 'baseline.json'), 'utf8')); if (value.version !== 1 || value.target !== identity(this.service.device)) return undefined; return value; }
    catch (error) { if (error.code === 'ENOENT') return undefined; throw error; }
  }
  async saveBaseline(report, label) {
    if (report.kind !== 'compare' || report.state !== 'complete' || report.files.some(item => item.error) || identity(report.device) !== identity(this.service.device)) throw new Error('Nur vollständige Vergleiche dieses Roboters können als Basis dienen.');
    await fs.mkdir(this.root, { recursive: true });
    const value = { version: 1, target: identity(this.service.device), label: String(label).slice(0, 100), at: report.finished, saved: new Date().toISOString(), comparison: report.id, types: report.types, files: {} };
    value.excludedNames = (report.skipped || []).map(item => item.name);
    const blobs = path.join(this.root, 'blobs'); await fs.mkdir(blobs, { recursive: true });
    for (const item of report.files) {
      value.files[item.name] = item.onlineHash || null;
      if (item.onlineHash) {
        const bytes = await fs.readFile(item.onlineSnapshot); if (hash(bytes) !== item.onlineHash) throw new Error(`${item.name}: Vergleichsmomentaufnahme wurde geändert.`);
        await fs.writeFile(path.join(blobs, `${item.onlineHash}.bin`), bytes, { flag: 'wx' }).catch(error => { if (error.code !== 'EEXIST') throw error; });
      }
    }
    const archive = path.join(this.root, `baseline-${Date.now()}-${crypto.randomBytes(3).toString('hex')}.json`);
    await atomicJson(archive, value); await atomicJson(path.join(this.root, 'baseline.json'), value); return value;
  }
  async annotate(report) {
    const base = await this.baseline();
    for (const item of report.files) {
      const covered = base?.types?.includes(path.extname(item.name).slice(1)) && !base.excludedNames?.includes(item.name);
      item.baseline = item.error ? 'unknown' : threeWay(covered ? base.files[item.name] ?? null : undefined, item.offlineHash || null, item.onlineHash || null);
    }
    report.baseline = base && { label: base.label, at: base.at }; return report;
  }
  async restoreLocal(report, names, expected) {
    if (report.kind !== 'download') throw new Error('Keine lokale Download-Sicherung.');
    const files = await localFiles(this.service.root), selected = report.files.filter(item => names.includes(item.name) && item.backup);
    if (!selected.length) throw new Error('Keine lokalen Sicherungen ausgewählt.');
    const prepared = [];
    for (const item of selected) {
      const target = files.get(item.name); if (!target || this.service.dirty(target)) throw new Error(`${item.name}: Ziel fehlt oder ist ungespeichert.`);
      if (hash(await fs.readFile(target)) !== expected.get(item.name)) throw new Error(`${item.name}: Lokaler Stand geändert.`);
      const real = await fs.realpath(item.backup);
      if (!inside(path.join(this.service.storage, safeId(report.id)), real)) throw new Error('Ungültiger Sicherungspfad.');
      const bytes = await fs.readFile(real);
      if (!item.backupHash || hash(bytes) !== item.backupHash) throw new Error('Lokale Sicherung hat keine passende Prüfsumme.');
      prepared.push({ item, target, bytes });
    }
    const operation = await this.service.operation('restore-local');
    try {
      for (const { item, target, bytes } of prepared) {
        const current = await this.service.readLocal(target);
        if (hash(current) !== expected.get(item.name)) throw new Error(`${item.name}: Ziel inzwischen geändert.`);
        const backup = path.join(operation.directory, `${operation.report.files.length}-local-backup.bin`); await fs.writeFile(backup, current);
        const temp = `${target}.${operation.report.id}.tmp`; await fs.writeFile(temp, bytes, { flag: 'wx' });
        try { await fs.rename(temp, target); } catch (error) { await fs.unlink(temp).catch(() => {}); throw error; }
        operation.report.files.push({ name: item.name, state: 'saved', hash: hash(bytes), backup, backupHash: hash(current) }); await operation.save();
      }
      operation.report.state = 'complete';
    } catch (error) { operation.report.state = 'failed'; operation.report.error = error.message; throw error; }
    finally { operation.report.finished = new Date().toISOString(); await operation.save(); }
    return operation.report;
  }
  async cleanupCandidates(keep = 20) {
    if (!Number.isInteger(keep) || keep < 1 || keep > 100) throw new Error('1–100 Vergleiche aufbewahren.');
    return (await this.service.history(Infinity)).filter(item => item.kind === 'compare' && ['complete', 'partial', 'cancelled', 'failed'].includes(item.state)).slice(keep).map(item => item.id);
  }
  async cleanup(ids) {
    const allowed = new Set(await this.cleanupCandidates(1));
    for (const id of ids) {
      if (!allowed.has(safeId(id))) throw new Error('Vergleich ist nicht zur Bereinigung freigegeben.');
      const directory = path.join(this.service.storage, id), real = await fs.realpath(directory);
      if (!inside(await fs.realpath(this.service.storage), real) || real === await fs.realpath(this.service.storage)) throw new Error('Ungültiger Bereinigungspfad.');
      await fs.rm(real, { recursive: true });
    }
  }
}

function validateArchive(value) {
  if (!value || value.format !== 'pidRoboStudio' || value.version !== 1 || !Array.isArray(value.files) || value.files.length > 10000) throw new Error('Unbekanntes oder zu großes Projektarchiv.');
  const seen = new Set(); let size = 0;
  for (const file of value.files) {
    if (typeof file.path !== 'string' || !file.path || file.path.includes('\\') || file.path.split('/').some(part => !part || part === '.' || part === '..' || /[<>:"|?*\x00-\x1f]/.test(part) || /[ .]$/.test(part) || /^(CON|PRN|AUX|NUL|COM\d|LPT\d)(\.|$)/i.test(part))) throw new Error('Unsicherer Archivpfad.');
    if (seen.has(file.path.toLowerCase())) throw new Error('Doppelte Archivdatei.'); seen.add(file.path.toLowerCase());
    // Avoid repeated groups: V8's regexp stack overflows on multi-megabyte file data.
    if (typeof file.bytes !== 'string' || file.bytes.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(file.bytes)) throw new Error('Ungültige Archivdaten.');
    const bytes = Buffer.from(file.bytes, 'base64'); size += bytes.length;
    if (size > limit || hash(bytes) !== file.hash) throw new Error('Archiv-Prüfsumme oder Größenlimit verletzt.');
  }
  const manifest = value.files.find(file => file.path === PROJECT_FILE); if (!manifest) throw new Error('Projektdatei fehlt im Archiv.');
  validateProject(JSON.parse(Buffer.from(manifest.bytes, 'base64').toString('utf8')));
  return value;
}

async function exportArchive(project, destination, dirty = () => false, storeForDevice) {
  const list = new Map([[PROJECT_FILE, path.join(project.root, PROJECT_FILE)]]);
  async function addDocuments(directory) {
    const stat = await fs.lstat(directory).catch(error => { if (error.code !== 'ENOENT') throw error; });
    if (!stat) return;
    if (stat.isSymbolicLink() || !stat.isDirectory() || !inside(project.root, await fs.realpath(directory))) throw new Error('Ungültiger Dokumentationsordner.');
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue;
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) await addDocuments(file);
      else if (entry.isFile()) {
        if (!inside(project.root, await fs.realpath(file))) throw new Error('Dokument außerhalb des Projekts.');
        list.set(path.relative(project.root, file).replace(/\\/g, '/'), file);
      }
    }
  }
  for (const file of await require('./studio-scene').sceneFiles(project.root)) list.set(path.relative(project.root,file).replace(/\\/g,'/'),file);
  await addDocuments(project.documentationFolder());
  for (const device of project.data.devices) {
    await addDocuments(project.documentationFolder(device));
    for (const file of await require('./studio-scene').sceneFiles(project.folder(device))) list.set(path.relative(project.root,file).replace(/\\/g,'/'),file);
    for (const file of await require('./controller-geometry').geometryFiles(project.folder(device))) list.set(path.relative(project.root, file).replace(/\\/g, '/'), file);
    for (const file of await require('./robot-model').modelFiles(project.folder(device))) list.set(path.relative(project.root, file).replace(/\\/g, '/'), file);
    for (const file of (await localFiles(project.folder(device))).values()) list.set(path.relative(project.root, file).replace(/\\/g, '/'), file);
    for (const job of (await localFiles(project.folder(device), ['JBI'])).values()) {
      const metadata = require('./regions').sidecar(job);
      const stat = await fs.lstat(metadata).catch(error => { if (error.code !== 'ENOENT') throw error; });
      if (stat) {
        if (!stat.isFile() || stat.isSymbolicLink() || !inside(project.root, await fs.realpath(metadata))) throw new Error('Ungültige Regionsdatei.');
        list.set(path.relative(project.root, metadata).replace(/\\/g, '/'), metadata);
      }
    }
    const aliases = path.join(project.folder(device), '.inform-symbols.json');
    if (await fs.stat(aliases).then(() => true, error => error.code === 'ENOENT' ? false : Promise.reject(error))) {
      if (!inside(project.root, await fs.realpath(aliases))) throw new Error('Namensdatei außerhalb des Projekts.');
      list.set(path.relative(project.root, aliases).replace(/\\/g, '/'), aliases);
    }
    const help = path.join(project.folder(device), '.inform-help');
    const entries = await fs.readdir(help, { withFileTypes: true }).catch(error => { if (error.code === 'ENOENT') return []; throw error; });
    for (const entry of entries) if (entry.isFile() && /\.(md|txt)$/i.test(entry.name)) {
      const file = path.join(help, entry.name); if (!inside(project.root, await fs.realpath(file))) throw new Error('Hilfedatei außerhalb des Projekts.');
      list.set(path.relative(project.root, file).replace(/\\/g, '/'), file);
    }
    if (storeForDevice) {
      const store = storeForDevice(device), baseline = await store.baseline();
      if (baseline) {
        const prefix = `.inform-studio/baselines/${device.id}`;
        list.set(`${prefix}/baseline.json`, Buffer.from(JSON.stringify(baseline)));
        for (const digest of new Set(Object.values(baseline.files).filter(Boolean))) {
          if (!/^[a-f0-9]{64}$/.test(digest)) throw new Error('Ungültige Basisprüfsumme.');
          const bytes = await fs.readFile(path.join(store.root, 'blobs', digest + '.bin')); if (hash(bytes) !== digest) throw new Error('Basisdaten verändert.');
          list.set(`${prefix}/blobs/${digest}.bin`, bytes);
        }
      }
    }
  }
  const archive = { format: 'pidRoboStudio', version: 1, created: new Date().toISOString(), files: [] }; let size = 0;
  for (const [name, file] of list) {
    if (!Buffer.isBuffer(file) && dirty(file)) throw new Error(`${name}: Ungespeicherte Änderungen.`);
    const bytes = Buffer.isBuffer(file) ? file : await fs.readFile(file); size += bytes.length; if (size > limit) throw new Error('Projektarchiv überschreitet 128 MiB.');
    archive.files.push({ path: name, hash: hash(bytes), bytes: bytes.toString('base64') });
  }
  validateArchive(archive);
  await fs.writeFile(destination, await gzip(JSON.stringify(archive)), { flag: 'wx' }); return { files: archive.files.length, bytes: size };
}

async function importArchive(source, destination) {
  if ((await fs.stat(source)).size > limit) throw new Error('Archiv ist zu groß.');
  const raw = await gunzip(await fs.readFile(source), { maxOutputLength: limit * 1.5 });
  const archive = validateArchive(JSON.parse(raw.toString('utf8')));
  // Never overwrite an existing project, even after cancellation/retry.
  await fs.mkdir(destination);
  try {
    for (const item of archive.files) { const file = path.resolve(destination, item.path); if (!inside(destination, file)) throw new Error('Archivpfad außerhalb des Ziels.'); await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, Buffer.from(item.bytes, 'base64'), { flag: 'wx' }); }
    const data = validateProject(JSON.parse(await fs.readFile(path.join(destination, PROJECT_FILE), 'utf8')));
    for (const device of data.devices) await fs.mkdir(path.join(destination, device.folder), { recursive: true });
  } catch (error) { error.message += ` Unvollständiger Import liegt unter ${destination}; Originalarchiv bleibt erhalten.`; throw error; }
  return archive;
}
async function restoreArchiveBaselines(project, storeForDevice) {
  const staged = [];
  for (const device of project.data.devices) {
    const root = path.join(project.root, '.inform-studio', 'baselines', device.id);
    const baseline = await fs.readFile(path.join(root, 'baseline.json'), 'utf8').then(JSON.parse).catch(error => { if (error.code === 'ENOENT') return; throw error; });
    if (!baseline) continue;
    if (baseline.version !== 1 || baseline.target !== identity(device) || !baseline.files || !Array.isArray(baseline.types) || baseline.types.some(type => !['JBI', 'DAT', 'CND', 'PRM', 'SYS', 'LST'].includes(type))) throw new Error('Ungültiger archivierter Basisstand.');
    const blobs = [];
    for (const digest of new Set(Object.values(baseline.files).filter(value => value !== null))) {
      if (typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest)) throw new Error('Ungültige Basisprüfsumme.');
      const file = path.join(root, 'blobs', digest + '.bin'); if (!inside(project.root, await fs.realpath(file))) throw new Error('Basisdaten außerhalb des Imports.');
      const bytes = await fs.readFile(file); if (hash(bytes) !== digest) throw new Error('Archivierter Basisstand beschädigt.'); blobs.push({ digest, bytes });
    }
    staged.push({ store: storeForDevice(device), baseline, blobs });
  }
  for (const { store, baseline, blobs } of staged) {
    await fs.mkdir(path.join(store.root, 'blobs'), { recursive: true });
    for (const { digest, bytes } of blobs) await fs.writeFile(path.join(store.root, 'blobs', digest + '.bin'), bytes);
    await atomicJson(path.join(store.root, 'baseline.json'), baseline);
  }
}
module.exports = { StudioStore, threeWay, exportArchive, importArchive, validateArchive, restoreArchiveBaselines };
