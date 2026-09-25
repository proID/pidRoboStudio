'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { Worker } = require('node:worker_threads');
const { atomicJson, inside } = require('./studio-project');
const MAX_BYTES = 32 * 1024 * 1024;
function placement(input = {}) {
  const vector = (value, fallback) => { const a = value ?? fallback; if (!Array.isArray(a) || a.length !== 3 || a.some(n => !Number.isFinite(n) || Math.abs(n) > 1e7)) throw new Error('Drei gültige Positions-/Drehwerte erforderlich.'); return a; };
  const scale = input.scale ?? 1; if (!Number.isFinite(scale) || scale <= 0 || scale > 1000) throw new Error('Skalierung muss größer 0 und höchstens 1000 sein.');
  const anchor = input.anchor ?? 'base'; if (typeof anchor !== 'string' || anchor.length > 100) throw new Error('Ungültiger Modellbezug.');
  if (input.visible !== undefined && typeof input.visible !== 'boolean') throw new Error('Ungültige Sichtbarkeit.');
  return { position: vector(input.position, [0,0,0]), rotation: vector(input.rotation, [0,0,0]), scale, anchor, visible: input.visible !== false };
}
function validateMeshes(meshes) {
  if (!Array.isArray(meshes) || !meshes.length || meshes.length > 10000) throw new Error('Ungültige STEP-Geometrie.');
  let count = 0;
  for (const mesh of meshes) {
    if (!mesh || typeof mesh !== 'object') throw new Error('Ungültiges Mesh.');
    if (mesh.color && (!Array.isArray(mesh.color) || mesh.color.length !== 3 || mesh.color.some(n => !Number.isFinite(n) || n < 0 || n > 1))) throw new Error('Ungültige Meshfarbe.');
    const p = mesh.positions, i = mesh.indices;
    if (!Array.isArray(p) || !p.length || p.length % 3 || p.some(n => !Number.isFinite(n)) || !Array.isArray(i) || !i.length || i.length % 3 || i.some(n => !Number.isInteger(n) || n < 0 || n >= p.length / 3)) throw new Error('Ungültige Dreiecksgeometrie.');
    count += i.length / 3; if (count > 1000000) throw new Error('STEP-Modell zu groß: maximal 1 Million Dreiecke.');
    if (mesh.normals && (!Array.isArray(mesh.normals) || mesh.normals.length !== p.length || mesh.normals.some(n => !Number.isFinite(n)))) throw new Error('Ungültige Normalen.');
  }
  return meshes;
}
function convertStep(bytes, signal) {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(__dirname, 'step-worker.js'), { workerData: bytes, resourceLimits: { maxOldGenerationSizeMb: 512 }, stdout: true, stderr: true });
    worker.stdout.resume(); worker.stderr.resume();
    const timeout = setTimeout(() => finish(new Error('STEP-Import nach 90 Sekunden abgebrochen.')), 90000);
    let done = false;
    function finish(error, value) { if (done) return; done = true; clearTimeout(timeout); signal?.removeEventListener('abort', abort); void worker.terminate(); if (error) reject(error); else resolve(value); }
    const abort = () => finish(new Error('STEP-Import abgebrochen.'));
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) { abort(); return; }
    worker.once('message', result => { try { if (result.error) throw new Error(result.error); finish(null, validateMeshes(result.meshes)); } catch (error) { finish(error); } });
    worker.once('error', error => finish(error)); worker.once('exit', code => { if (!done) finish(new Error('STEP-Konverter beendet: ' + code)); });
  });
}
async function directory(root) {
  const actualRoot = await fs.realpath(root), dir = path.join(actualRoot, '.robot-scene');
  try { if ((await fs.lstat(dir)).isSymbolicLink()) throw new Error('Szenenordner darf keine Verknüpfung sein.'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  await fs.mkdir(dir, { recursive: true }); return dir;
}
async function readJson(dir, name, fallback) {
  const target = path.join(dir, name);
  try { if (!inside(dir, await fs.realpath(target)) || (await fs.stat(target)).size > 128 * 1024 * 1024) throw new Error('Ungültige Szenendatei.'); return JSON.parse(await fs.readFile(target, 'utf8')); } catch (error) { if (error.code === 'ENOENT' && fallback !== undefined) return fallback; throw error; }
}
async function manifest(dir) {
  const data = await readJson(dir, 'scene.json', { version: 1, models: [] });
  if (data.version !== 1 || !Array.isArray(data.models) || data.models.length > 24) throw new Error('Ungültige Szene (maximal 24 Modelle).');
  const ids = new Set();
  for (const m of data.models) { if (!/^[a-f0-9]{24}$/.test(m.id) || ids.has(m.id) || typeof m.name !== 'string') throw new Error('Ungültiges Szenenmodell.'); ids.add(m.id); Object.assign(m, placement(m)); }
  return data;
}
async function readScene(root) {
  const dir = await directory(root), data = await manifest(dir);
  return { ...data, models: await Promise.all(data.models.map(async m => ({ ...m, meshes: validateMeshes(await readJson(dir, m.id + '.json')) }))) };
}
async function importStep(file, root, convert = convertStep, signal) {
  signal?.throwIfAborted();
  if (!/\.(step|stp)$/i.test(file)) throw new Error('STEP-/STP-Datei wählen.');
  const info = await fs.stat(file); if (!info.isFile() || info.size > MAX_BYTES) throw new Error('STEP-Datei darf höchstens 32 MiB groß sein.');
  const dir = await directory(root), data = await manifest(dir); if (data.models.length >= 24) throw new Error('Maximal 24 Szenenmodelle.');
  const bytes = await fs.readFile(file); if (bytes.length > MAX_BYTES) throw new Error('STEP-Datei zu groß.');
  const meshes = validateMeshes(await convert(bytes, signal)), encoded = JSON.stringify(meshes); if (Buffer.byteLength(encoded) > 128 * 1024 * 1024) throw new Error('Konvertiertes Modell zu groß.');
  signal?.throwIfAborted();
  const id = crypto.randomBytes(12).toString('hex');
  await fs.writeFile(path.join(dir, id + '.step'), bytes, { flag: 'wx' });
  await fs.writeFile(path.join(dir, id + '.json'), encoded, { flag: 'wx' });
  signal?.throwIfAborted();
  data.models.push({ id, name: path.basename(file), ...placement() }); await atomicJson(path.join(dir, 'scene.json'), data);
  return id;
}
async function updateModel(root, id, change) {
  const dir = await directory(root), data = await manifest(dir), item = data.models.find(m => m.id === id);
  if (!item) throw new Error('Szenenmodell nicht gefunden.');
  if (change.remove === true) data.models = data.models.filter(m => m.id !== id);
  else Object.assign(item, placement({ ...item, ...change }));
  await atomicJson(path.join(dir, 'scene.json'), data);
}
module.exports = { placement, validateMeshes, convertStep, importStep, readScene, updateModel };
