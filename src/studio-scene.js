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
  if (data.robots !== undefined) {
    if (!Array.isArray(data.robots) || data.robots.length > 256) throw new Error('Ungültige Projektroboter.');
    const robotIds = new Set();
    data.robots = data.robots.map(r => {
      if (!r || typeof r.id !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(r.id) || robotIds.has(r.id) || typeof r.included !== 'boolean') throw new Error('Ungültiger Projektroboter.');
      robotIds.add(r.id); return { id:r.id, included:r.included, ...robotPlacement(r) };
    });
  }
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
function robotPlacement(input = {}) {
  const p = placement({position:input.position,rotation:input.rotation});
  return {position:p.position,rotation:p.rotation};
}
async function readProjectScene(project, localGeometryDeviceIds = new Set()) {
  const data = await readScene(project.root);
  const robots = [];
  for (const [index, device] of project.data.devices.entries()) {
    const saved = data.robots?.find(r => r.id === device.id);
    const item = {id:device.id,name:device.name,included:saved?.included ?? (data.robots === undefined && device.id === project.activeId),...robotPlacement(saved || {position:[index*2000,0,0]})};
    // Geometry belongs to the project robot, even when its mesh is hidden.
    try { item.geometry = await require('./controller-geometry').readGeometry(project.folder(device),device,localGeometryDeviceIds.has(device.id)); }
    catch (error) { item.geometryError = error.message; }
    if (item.included || item.geometry?.cubes?.length) {
      try { item.model = await require('./robot-model').readModel(project.folder(device)); if (!item.model) item.error='Kein Robotermodell eingerichtet. Gerät auswählen und ein Modell importieren.'; }
      catch (error) { item.error=error.message; }
      if (item.included && device.id !== project.activeId) {
        try { item.scene = await readScene(project.folder(device)); }
        catch (error) { item.error = [item.error, 'STEP-Geometrie: '+error.message].filter(Boolean).join(' · '); }
      }
    }
    robots.push(item);
  }
  return {...data,robots};
}
async function updateProjectRobot(project, id, change = {}) {
  const dir = await directory(project.root), data = await manifest(dir);
  const device = project.data.devices.find(d => d.id === id);
  if (!device) throw new Error('Roboter gehört nicht zum Projekt.');
  if (change.included !== undefined && typeof change.included !== 'boolean') throw new Error('Ungültige Robotersichtbarkeit.');
  // Materialize the initial active robot before the first edit, including edits to another robot.
  data.robots ||= project.data.devices.map((d,index)=>({id:d.id,included:d.id===project.activeId,...robotPlacement({position:[index*2000,0,0]})}));
  let item = data.robots.find(r => r.id === id);
  if (!item) { item={id,included:false,...robotPlacement({position:[project.data.devices.indexOf(device)*2000,0,0]})}; data.robots.push(item); }
  Object.assign(item,robotPlacement({...item,...change}));
  if (change.included !== undefined) item.included=change.included;
  await atomicJson(path.join(dir,'scene.json'),data);
}
async function addProjectRobots(project) {
  const dir = await directory(project.root), data = await manifest(dir);
  data.robots = project.data.devices.map((d,index)=>({id:d.id,included:true,...robotPlacement(data.robots?.find(r=>r.id===d.id)||{position:[index*2000,0,0]})}));
  await atomicJson(path.join(dir,'scene.json'),data);
}
async function sceneFiles(root) {
  const dir = await directory(root), data = await manifest(dir), files=[];
  for (const name of ['scene.json',...data.models.flatMap(m=>[m.id+'.step',m.id+'.json'])]) {
    const file=path.join(dir,name);
    try { if (!inside(dir,await fs.realpath(file))) throw new Error('Szenendatei außerhalb des Projekts.'); files.push(file); }
    catch(error) { if(error.code!=='ENOENT'||name!=='scene.json') throw error; }
  }
  return files;
}
module.exports = { robotPlacement, readProjectScene, updateProjectRobot, addProjectRobots, sceneFiles, placement, validateMeshes, convertStep, importStep, readScene, updateModel };
