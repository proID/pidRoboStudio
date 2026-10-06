'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { decodeVarname } = require('./varname-import');
const { localFiles, atomicJson, inside } = require('./studio-project');
const { hash } = require('./studio-service');
const NAMES = ['CUBEINTF.CND', 'TOOL.CND', 'TOOLINTF.DAT', 'TOOLINTF.CND', 'UFRAME.CND'];
const MAX_BYTES = 4 * 1024 * 1024;
function numbers(text, count) {
  const values = text.split(',').map(n => n.trim() === '' ? NaN : Number(n));
  if (values.length !== count || values.some(n => !Number.isFinite(n) || Math.abs(n) > 1e9)) throw new Error('Ungültige Geometriewerte.');
  return values;
}
function records(bytes, kind) {
  if (bytes.length > MAX_BYTES) throw new Error('Geometriedatei zu groß.');
  const result = [], ids = new Set(); let record;
  for (const raw of decodeVarname(bytes).text.split(/\r?\n/)) {
    const text = raw.trim(), header = /^\/\/([A-Z]+) (\d+)$/.exec(text);
    if (header) {
      if (header[1] !== kind) throw new Error('Unerwarteter Dateityp: ' + header[1]);
      const id = Number(header[2]);
      if (id > 1024 || ids.has(id) || result.length >= 1024) throw new Error('Ungültige oder doppelte Geometrienummer.');
      ids.add(id); record = { id, name: '', lines: [], metadata: [] }; result.push(record);
    } else if (text) {
      if (!record) throw new Error('Geometrieheader fehlt.');
      if (/^\/\/\/NAME(?: |$)/.test(text)) record.name = text.slice(7).trim();
      else if (text.startsWith('/')) record.metadata.push(text);
      else record.lines.push(text);
    }
  }
  if (!result.length) throw new Error('Keine Geometrieheader erkannt.');
  return result;
}
function parseGeometry(files) {
  const data = { cubes: [], tools: [], toolInterference: [], frames: [], warnings: [] };
  function parse(name, kind, fn) {
    const bytes = files.get(name); if (!bytes) return;
    try { for (const r of records(bytes, kind)) { try { fn(r); } catch (e) { data.warnings.push(name + ' #' + r.id + ': ' + e.message); } } }
    catch (e) { data.warnings.push(name + ': ' + e.message); }
  }
  parse('CUBEINTF.CND', 'CUBEINTF', r => {
    if (r.lines.length < 3) throw new Error('Unvollständige Zone.');
    const header = numbers(r.lines[0], 3), a = numbers(r.lines[1], 8), b = numbers(r.lines[2], 8);
    if (header.some(n => !Number.isInteger(n) || n < 0)) throw new Error('Ungültiger Zonenheader.');
    if (a.every(n => n === 0) && b.every(n => n === 0)) return;
    // Coordinate specification: 0 = pulse, 1 = base, 2 = robot, 3 = user.
    // The coordinate number applies only to user frames; preserve the full header.
    const frame = header[0] === 1 ? 'base' : header[0] === 3 ? 'user:' + header[1] : '';
    if(header[0]===0)throw new Error('Achseninterferenz wird nicht als Cube dargestellt.');
    const min = a.slice(0,3).map((n,i) => Math.min(n,b[i])/1000), max = a.slice(0,3).map((n,i) => Math.max(n,b[i])/1000);
    if (max.some((n,i) => n <= min[i])) throw new Error('Keine räumliche Cube-Zone (Achsdaten oder leere Ausdehnung).');
    data.cubes.push({ id:r.id, name:r.name, header, min, max, frame });
  });
  parse('TOOL.CND', 'TOOL', r => { if (!r.lines.length) throw new Error('TCP fehlt.'); data.tools.push({ id:r.id, name:r.name, pose:numbers(r.lines[0],6) }); });
  parse(files.has('TOOLINTF.DAT') ? 'TOOLINTF.DAT' : 'TOOLINTF.CND', 'TOOLINTF', r => {
    if (r.lines.length !== 15) throw new Error('Erwartet werden fünf Hüllsegmente mit jeweils zwei Punkten und zwei Radien.');
    const segments=[];
    for (let i=0; i<15; i+=3) {
      const from=numbers(r.lines[i],3), to=numbers(r.lines[i+1],3), radii=numbers(r.lines[i+2],2);
      if (radii.some(n=>n<0 || n>1e6)) throw new Error('Ungültiger Radius.');
      if (radii.some(n=>n>0)) segments.push({ from, to, radii });
    }
    data.toolInterference.push({ id:r.id, segments });
  });
  parse('UFRAME.CND', 'UFRAME', r => {
    const item={id:r.id,name:r.name};data.frames.push(item);
    try {
      const user=r.metadata.find(n=>n.startsWith('////BUSER '));
      if(!user)throw new Error('Kartesischer BUSER-Bezug fehlt.');
      item.pose=numbers(user.slice(10),6);
      const basic=r.metadata.find(n=>n.startsWith('///BASICFRM '));
      if(basic){item.basic=numbers(basic.slice(12),3);if(item.basic.join(',')!=='1,16,0')throw new Error('Basisbezug '+item.basic.join(',')+' nicht bestätigt.');}
    }catch(error){item.reason=error.message;throw error;}
  });
  return data;
}
function settings(input={}) {
  if(!input||typeof input!=='object'||Array.isArray(input)||(input.version!==undefined&&input.version!==1))throw new Error('Ungültige Geometrieeinstellungen.');
  const boolean=(value,fallback)=>{ if(value===undefined)return fallback;if(typeof value!=='boolean')throw new Error('Ungültige Sichtbarkeit.');return value; };
  const link=value=>{if(value===undefined)return '';if(typeof value!=='string'||value.length>100)throw new Error('Ungültiger Modellbezug.');return value;};
  const pose=value=>{if(value===undefined)return [0,0,0,0,0,0];if(!Array.isArray(value)||value.length!==6||value.some(n=>!Number.isFinite(n)||Math.abs(n)>1e7))throw new Error('Sechs gültige Bezugswerte erforderlich.');return value;};
  const tool=input.tool??'auto';if(tool!=='auto'&&(!Number.isInteger(tool)||tool<0||tool>63))throw new Error('Werkzeugnummer 0 … 63 erforderlich.');
  const hiddenCubes=input.hiddenCubes??[];if(!Array.isArray(hiddenCubes)||hiddenCubes.length>1024||hiddenCubes.some(n=>!Number.isInteger(n)||n<0||n>1024))throw new Error('Ungültige Zonenauswahl.');
  const cubeFrames=input.cubeFrames??{};if(!cubeFrames||typeof cubeFrames!=='object'||Array.isArray(cubeFrames)||Object.keys(cubeFrames).length>1024||Object.entries(cubeFrames).some(([k,v])=>!/^\d{1,4}$/.test(k)||typeof v!=='string'||!/^$|^base$|^user:\d{1,3}$/.test(v)))throw new Error('Ungültiger Zonenbezug.');
  return {version:1,cubes:boolean(input.cubes,true),tcp:boolean(input.tcp,true),toolInterference:boolean(input.toolInterference,true),tool,baseLink:link(input.baseLink),flangeLink:link(input.flangeLink),basePose:pose(input.basePose),flangePose:pose(input.flangePose),hiddenCubes:[...new Set(hiddenCubes)],cubeFrames};
}
async function directory(root, name) {
  const actual=await fs.realpath(root), dir=path.join(actual,name);
  try { if((await fs.lstat(dir)).isSymbolicLink())throw new Error('Geometrieordner darf keine Verknüpfung sein.'); } catch(e){if(e.code!=='ENOENT')throw e;}
  await fs.mkdir(dir,{recursive:true});return dir;
}
async function json(dir,name,fallback) {
  const file=path.join(dir,name);
  try { if(!inside(dir,await fs.realpath(file))||(await fs.stat(file)).size>MAX_BYTES*8)throw new Error('Ungültige Geometriesicherung.');return JSON.parse(await fs.readFile(file,'utf8')); }
  catch(e){if(e.code==='ENOENT')return fallback;throw e;}
}
async function saveSettings(root,value) { const dir=await directory(root,'.robot-scene');await json(dir,'geometry-settings.json',null);await atomicJson(path.join(dir,'geometry-settings.json'),settings(value)); }
async function saveSnapshot(root,files,device,at) {
  const payload={version:1,host:device.host,port:device.port,profile:device.profile,at,sha256:Object.fromEntries([...files].map(([name,bytes])=>[name,hash(bytes)])),files:Object.fromEntries([...files].map(([name,bytes])=>[name,bytes.toString('base64')]))};
  const dir=await directory(root,'.inform-studio');await json(dir,'controller-geometry.json',null);await atomicJson(path.join(dir,'controller-geometry.json'),payload);
}
async function readGeometry(root,device,local=false) {
  const snapshot=local?undefined:await json(await directory(root,'.inform-studio'),'controller-geometry.json',null);
  const files=new Map();let source='Projektdateien',at;
  if(snapshot&&snapshot.version===1&&snapshot.host===device.host&&(snapshot.port===undefined||snapshot.port===device.port)&&(snapshot.profile===undefined||snapshot.profile===device.profile)) {
    if(!snapshot.files||typeof snapshot.files!=='object')throw new Error('Ungültige Geometriesicherung.');
    for(const name of NAMES)if(snapshot.files[name]){const bytes=Buffer.from(snapshot.files[name],'base64');if(bytes.length>MAX_BYTES)throw new Error('Geometriedatei zu groß.');if(snapshot.sha256?.[name]&&hash(bytes)!==snapshot.sha256[name])throw new Error('Geometriesicherung: Prüfsumme stimmt nicht.');files.set(name,bytes);}
    source='HSES-Snapshot';at=snapshot.at;
  } else {
    const paths=await localFiles(root,['CND','DAT']);
    for(const name of NAMES)if(paths.has(name)){if((await fs.stat(paths.get(name))).size>MAX_BYTES)throw new Error('Geometriedatei zu groß.');files.set(name,await fs.readFile(paths.get(name)));}
  }
  const config=settings(await json(await directory(root,'.robot-scene'),'geometry-settings.json',{}));
  return {...parseGeometry(files),source,at,files:[...files].map(([name,bytes])=>({name,sha256:hash(bytes)})),settings:config};
}
async function geometryFiles(root) {
  const result=[];
  for(const [dir,name]of [['.inform-studio','controller-geometry.json'],['.robot-scene','geometry-settings.json']]) {
    const folder=await directory(root,dir);if(await json(folder,name,null))result.push(path.join(folder,name));
  }
  return result;
}
async function downloadGeometry(client,signal) {
  const names=new Set([...await client.list('CND',signal),...await client.list('DAT',signal)]),files=new Map();
  for(const name of NAMES)if(names.has(name)){signal?.throwIfAborted();const bytes=await client.download(name,signal);if(bytes.length>MAX_BYTES)throw new Error('Geometriedatei zu groß.');files.set(name,bytes);}
  signal?.throwIfAborted();if(!files.size)throw new Error('Keine Cube-/Tool-Geometriedateien per HSES verfügbar.');return files;
}
module.exports={parseGeometry,settings,readGeometry,saveSettings,saveSnapshot,downloadGeometry,geometryFiles};
