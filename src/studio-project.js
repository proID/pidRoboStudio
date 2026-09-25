'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const net = require('node:net');
const { EventEmitter } = require('node:events');
const { normalizeFileRules } = require('./studio-file-policy');
const PROJECT_FILE = 'proinform.project.json';
const TYPES = ['JBI', 'DAT', 'CND', 'PRM', 'SYS', 'LST'];
const EXCLUDED = new Set(['.git', 'node_modules', '.inform-studio', '.inform-reports', 'backup', 'backups', 'snapshots']);

function inside(root, target) {
  const relative = path.relative(path.resolve(root), path.resolve(target));
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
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
    if (typeof folder !== 'string' || !folder || path.isAbsolute(folder) || /^[A-Z]:/i.test(folder) || folder.split(/[\\/]/).some(part => !part || part === '..' || EXCLUDED.has(part.toLowerCase()))) throw new Error('Quellordner muss relativ zum Projekt sein; Sicherungsordner sind ausgeschlossen.');
    const normalized = path.posix.normalize(folder.replace(/\\/g, '/')).toLowerCase();
    if (folders.some(other => other === normalized || other.startsWith(normalized + '/') || normalized.startsWith(other + '/') || other === '.' || normalized === '.')) throw new Error('Geräteordner dürfen sich nicht überlappen.');
    folders.push(normalized);
    const languageLevel = device.languageLevel || 'expanded';
    const installedOptions = device.installedOptions || [];
    if (!['subset', 'standard', 'expanded'].includes(languageLevel) || !Array.isArray(installedOptions) || installedOptions.some(option => typeof option !== 'string')) throw new Error('Ungültiger Sprachumfang/Optionen.');
    if (device.readOnly !== undefined && typeof device.readOnly !== 'boolean') throw new Error('readOnly muss ein Wahrheitswert sein.');
    const archivedJobs = normalizeFileRules(device.archivedJobs, true);
    const comparisonExcludedFiles = normalizeFileRules(device.comparisonExcludedFiles);
    return { id: device.id, name: device.name.trim(), host: device.host, port, monitorPort, watches, profile: device.profile, folder: folder.replace(/\\/g, '/'), languageLevel, installedOptions, readOnly: device.readOnly !== false, archivedJobs, comparisonExcludedFiles };
  });
  return { version: 1, name: value.name.trim(), devices };
}

async function atomicJson(file, value) {
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(temp, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
  try { await fs.rename(temp, file); } catch (error) { await fs.unlink(temp).catch(() => {}); throw error; }
}

class StudioProject extends EventEmitter {
  constructor() { super(); this.root = undefined; this.data = undefined; this.activeId = undefined; }
  async open(root) {
    const actual = await fs.realpath(root);
    const data = validateProject(JSON.parse(await fs.readFile(path.join(actual, PROJECT_FILE), 'utf8')));
    for (const device of data.devices) {
      const directory = await fs.realpath(path.resolve(actual, device.folder));
      if (!inside(actual, directory)) throw new Error('Geräteordner verweist außerhalb des Projekts.');
    }
    this.root = actual; this.data = data;
    if (!data.devices.some(device => device.id === this.activeId)) this.activeId = data.devices[0]?.id;
    this.emit('change');
  }
  async create(root, name) {
    const data = validateProject({ version: 1, name, devices: [] });
    await fs.writeFile(path.join(root, PROJECT_FILE), JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
    await this.open(root);
  }
  async saveDevice(device) {
    if (!this.data) throw new Error('Zuerst ein Studio-Projekt öffnen.');
    const next = validateProject({ ...this.data, devices: [...this.data.devices.filter(item => item.id !== device.id), device] });
    const directory = path.resolve(this.root, device.folder);
    if (!inside(this.root, directory)) throw new Error('Ungültiger Quellordner.');
    // Check each existing ancestor before creating anything through a symlink.
    let ancestor = directory;
    while (true) {
      try { if (!inside(this.root, await fs.realpath(ancestor))) throw new Error('Quellordner liegt außerhalb des Projekts.'); break; }
      catch (error) { if (error.code !== 'ENOENT') throw error; ancestor = path.dirname(ancestor); }
    }
    await fs.mkdir(directory, { recursive: true });
    // Detect an externally edited manifest before replacing it.
    const disk = validateProject(JSON.parse(await fs.readFile(path.join(this.root, PROJECT_FILE), 'utf8')));
    if (JSON.stringify(disk) !== JSON.stringify(this.data)) throw new Error('Projektdatei wurde extern geändert. Projekt neu öffnen.');
    await atomicJson(path.join(this.root, PROJECT_FILE), next);
    this.data = next; this.activeId = device.id; this.emit('change');
  }
  select(id) { if (!this.data?.devices.some(device => device.id === id)) throw new Error('Unbekanntes Gerät.'); this.activeId = id; this.emit('change'); }
  device(id = this.activeId) { return this.data?.devices.find(device => device.id === id); }
  folder(device = this.device()) { return device && path.resolve(this.root, device.folder); }
  deviceFor(file) { return this.data?.devices.find(device => inside(this.folder(device), file)); }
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
  await visit(realRoot);
  return files;
}

const currentProject = new StudioProject();
module.exports = { PROJECT_FILE, TYPES, EXCLUDED, StudioProject, currentProject, validateProject, localFiles, atomicJson, inside };
