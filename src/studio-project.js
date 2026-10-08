'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const net = require('node:net');
const { EventEmitter } = require('node:events');
const { normalizeFileRules } = require('./studio-file-policy');
const PROJECT_FILE = 'proinform.project.json';
const TYPES = ['JBI', 'DAT', 'CND', 'PRM', 'SYS', 'LST'];
const DOCUMENT_FOLDERS = new Set(['doku', 'doks']);
const EXCLUDED = new Set(['.git', 'node_modules', '.inform-studio', '.inform-reports', 'backup', 'backups', 'snapshots', ...DOCUMENT_FOLDERS]);

function inside(root, target) {
  const relative = path.relative(path.resolve(root), path.resolve(target));
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

function defaultDeviceFolder(name) {
  let folder = String(name || '').trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[ .]+$/g, '');
  if (!folder) folder = 'Robot';
  if (EXCLUDED.has(folder.toLowerCase()) || /^(CON|PRN|AUX|NUL|COM\d|LPT\d)(\.|$)/i.test(folder)) folder = '_' + folder;
  return `Robots/${folder}/Data`;
}

// Keep folder as the data source for compatibility with version-1 manifests.
function robotFolder(folder) {
  const normalized = path.posix.normalize(folder.replace(/\\/g, '/'));
  return path.posix.basename(normalized).toLowerCase() === 'data' ? path.posix.dirname(normalized) : normalized;
}

function validateProject(value) {
  if (!value || value.version !== 1 || typeof value.name !== 'string' || !value.name.trim() || !Array.isArray(value.devices)) throw new Error('Ungültiges Studio-Projekt (version: 1, name, devices erforderlich).');
  const ids = new Set();
  const folders = [];
  const devices = value.devices.map(device => {
    if (!device || typeof device.id !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(device.id) || ids.has(device.id)) throw new Error('Geräte-IDs müssen eindeutig sein.');
    ids.add(device.id);
    if (typeof device.name !== 'string' || !device.name.trim() || !net.isIPv4(device.host)) throw new Error('Gerätename und gültige IPv4-Adresse erforderlich.');
    if (!['yrc1000', 'yrc1000micro'].includes(device.profile)) throw new Error('Controllerprofil nicht unterstützt.');
    const port = device.port ?? 10041;
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Ungültiger UDP-Port.');
    const monitorPort = device.monitorPort ?? 10040;
    if (!Number.isInteger(monitorPort) || monitorPort < 1 || monitorPort > 65535) throw new Error('Ungültiger Diagnoseport.');
    const watches = require('./hses-monitor').watchList(device.watches || []).map(item => item.key);
    const folder = device.folder;
    if (typeof folder !== 'string' || !folder || path.isAbsolute(folder) || /^[A-Z]:/i.test(folder) || folder.split(/[\\/]/).some(part => !part || part === '..' || EXCLUDED.has(part.toLowerCase()))) throw new Error('Quellordner muss relativ zum Projekt sein; Sicherungs- und Dokumentationsordner sind ausgeschlossen.');
    const normalized = robotFolder(folder).toLowerCase();
    if (folders.some(other => other === normalized || other.startsWith(normalized + '/') || normalized.startsWith(other + '/') || other === '.' || normalized === '.')) throw new Error('Geräteordner dürfen sich nicht überlappen.');
    folders.push(normalized);
    const languageLevel = device.languageLevel || 'expanded';
    const installedOptions = device.installedOptions || [];
    const customInstructions = require('./inform-catalog').normalizeCustomInstructions(device.customInstructions);
    if (!['subset', 'standard', 'expanded'].includes(languageLevel) || !Array.isArray(installedOptions) || installedOptions.some(option => typeof option !== 'string')) throw new Error('Ungültiger Sprachumfang/Optionen.');
    if (device.readOnly !== undefined && typeof device.readOnly !== 'boolean') throw new Error('readOnly muss ein Wahrheitswert sein.');
    const archivedJobs = normalizeFileRules(device.archivedJobs, true);
    const comparisonExcludedFiles = normalizeFileRules(device.comparisonExcludedFiles);
    return { id: device.id, name: device.name.trim(), host: device.host, port, monitorPort, watches, profile: device.profile, folder: folder.replace(/\\/g, '/'), languageLevel, installedOptions, customInstructions, readOnly: device.readOnly !== false, archivedJobs, comparisonExcludedFiles };
  });
  return { version: 1, name: value.name.trim(), devices };
}

// Create one component at a time, rejecting links before any write through them.
async function ensureDirectory(root, target) {
  root = await fs.realpath(root);
  target = path.resolve(target);
  if (!inside(root, target)) throw new Error('Ordner liegt außerhalb des Projekts.');
  let directory = root;
  for (const part of path.relative(root, target).split(path.sep).filter(Boolean)) {
    directory = path.join(directory, part);
    try { await fs.mkdir(directory); } catch (error) { if (error.code !== 'EEXIST') throw error; }
    const stat = await fs.lstat(directory);
    if (stat.isSymbolicLink() || !stat.isDirectory() || !inside(root, await fs.realpath(directory))) throw new Error('Ungültiger Ordner oder symbolische Verknüpfung: ' + directory);
  }
  return target;
}

async function dataFile(root, name, files) {
  name = require('./hses-client').fileName(name);
  files ||= await localFiles(root);
  const existing = files.get(name.toUpperCase());
  const target = existing || path.join(root, ...(path.basename(root).toLowerCase() === 'data' ? [path.extname(name).slice(1).toUpperCase()] : []), name);
  await ensureDirectory(root, path.dirname(target));
  try {
    const stat = await fs.lstat(target);
    if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('Ungültige Zieldatei: ' + target);
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  return target;
}

async function atomicJson(file, value) {
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(temp, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
  try { await fs.rename(temp, file); } catch (error) { await fs.unlink(temp).catch(() => {}); throw error; }
}

// Distinguish removed folders from inaccessible paths and dangling links.
async function deviceFolderExists(root, folder) {
  let directory = root;
  for (const part of path.relative(root, path.resolve(root, folder)).split(path.sep).filter(Boolean)) {
    directory = path.join(directory, part);
    let stat;
    try { stat = await fs.lstat(directory); }
    catch (error) { if (error.code === 'ENOENT') return false; throw error; }
    if (stat.isSymbolicLink() || !stat.isDirectory() || !inside(root, await fs.realpath(directory))) throw new Error('Ungültiger Ordner oder symbolische Verknüpfung: ' + directory);
  }
  return true;
}

class StudioProject extends EventEmitter {
  constructor() { super(); this.root = undefined; this.data = undefined; this.activeId = undefined; }
  async open(root, { persistMissingDevices = true, dirty = () => false } = {}) {
    const actual = await fs.realpath(root);
    const manifest = path.join(actual, PROJECT_FILE), source = await fs.readFile(manifest, 'utf8');
    const original = JSON.parse(source), data = validateProject(original), removedDevices = [];
    for (const device of data.devices) {
      if (!await deviceFolderExists(actual, device.folder)) removedDevices.push(device);
    }
    const removedIds = new Set(removedDevices.map(device => device.id));
    data.devices = data.devices.filter(device => !removedIds.has(device.id));
    const repair = persistMissingDevices && removedDevices.length > 0;
    if (repair && dirty(manifest)) throw new Error('Projektdatei hat ungespeicherte Änderungen. Vor dem erneuten Öffnen speichern.');
    await ensureDirectory(actual, path.join(actual, 'Doku'));
    await ensureDirectory(actual, path.join(actual, 'Robots'));
    for (const device of data.devices) await this.ensureDeviceFolders(actual, device);
    if (repair) {
      if (dirty(manifest)) throw new Error('Projektdatei hat ungespeicherte Änderungen. Vor dem erneuten Öffnen speichern.');
      if (await fs.readFile(manifest, 'utf8') !== source) throw new Error('Projektdatei wurde extern geändert. Projekt neu öffnen.');
      await atomicJson(manifest, { ...original, devices: original.devices.filter(device => !removedIds.has(device.id)) });
    }
    this.root = actual; this.data = data;
    if (!data.devices.some(device => device.id === this.activeId)) this.activeId = data.devices[0]?.id;
    this.emit('change');
    return { removedDevices };
  }
  async ensureDeviceFolders(root, device) {
    const directory = await ensureDirectory(root, path.resolve(root, device.folder));
    await ensureDirectory(root, path.resolve(root, robotFolder(device.folder), 'Doks'));
    if (path.basename(directory).toLowerCase() === 'data') for (const type of TYPES) await ensureDirectory(root, path.join(directory, type));
  }
  async create(root, name) {
    const data = validateProject({ version: 1, name, devices: [] });
    const actual = await fs.realpath(root);
    await ensureDirectory(actual, path.join(actual, 'Doku'));
    await ensureDirectory(actual, path.join(actual, 'Robots'));
    await fs.writeFile(path.join(actual, PROJECT_FILE), JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
    await this.open(actual);
  }
  async saveDevice(device) {
    if (!this.data) throw new Error('Zuerst ein Studio-Projekt öffnen.');
    device = { ...device, folder: device.folder === undefined || device.folder === '' ? defaultDeviceFolder(device.name) : device.folder };
    const next = validateProject({ ...this.data, devices: [...this.data.devices.filter(item => item.id !== device.id), device] });
    // Detect an externally edited manifest before creating directories or replacing it.
    const disk = validateProject(JSON.parse(await fs.readFile(path.join(this.root, PROJECT_FILE), 'utf8')));
    if (JSON.stringify(disk) !== JSON.stringify(this.data)) throw new Error('Projektdatei wurde extern geändert. Projekt neu öffnen.');
    await this.ensureDeviceFolders(this.root, device);
    const latest = validateProject(JSON.parse(await fs.readFile(path.join(this.root, PROJECT_FILE), 'utf8')));
    if (JSON.stringify(latest) !== JSON.stringify(this.data)) throw new Error('Projektdatei wurde extern geändert. Projekt neu öffnen.');
    await atomicJson(path.join(this.root, PROJECT_FILE), next);
    this.data = next; this.activeId = device.id; this.emit('change');
  }
  select(id) { if (!this.data?.devices.some(device => device.id === id)) throw new Error('Unbekanntes Gerät.'); this.activeId = id; this.emit('change'); }
  device(id = this.activeId) { return this.data?.devices.find(device => device.id === id); }
  folder(device = this.device()) { return device && path.resolve(this.root, device.folder); }
  robotFolder(device = this.device()) { return device && path.resolve(this.root, robotFolder(device.folder)); }
  documentationFolder(device) { return this.root && (device ? path.join(this.robotFolder(device), 'Doks') : path.join(this.root, 'Doku')); }
  deviceFor(file) {
    return this.data?.devices.find(device => inside(this.folder(device), file) && !path.relative(this.folder(device), file).split(path.sep).some(part => EXCLUDED.has(part.toLowerCase())));
  }
}

async function localFiles(root, types = TYPES) {
  const files = new Map();
  const realRoot = await fs.realpath(root);
  async function visit(directory) {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const file = path.join(directory, entry.name);
      if (entry.isDirectory() && !EXCLUDED.has(entry.name.toLowerCase())) await visit(file);
      if (!entry.isFile() || !types.includes(path.extname(entry.name).slice(1).toUpperCase())) continue;
      const name = entry.name.toUpperCase();
      if (files.has(name)) throw new Error(`Mehrdeutige Datei im Geräteordner: ${name}.`);
      if (!inside(realRoot, await fs.realpath(file))) throw new Error('Datei liegt außerhalb des Geräteordners.');
      files.set(name, file);
    }
  }
  await visit(path.resolve(root));
  return files;
}

const currentProject = new StudioProject();
module.exports = { PROJECT_FILE, TYPES, EXCLUDED, DOCUMENT_FOLDERS, StudioProject, currentProject, validateProject, localFiles, atomicJson, inside, ensureDirectory, defaultDeviceFolder, dataFile };
