'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { DOMParser, XMLSerializer } = require('./vendor/xml.cjs');
const { inside, atomicJson } = require('./studio-project');
const digest = b => crypto.createHash('sha256').update(b).digest('hex');
const MAX = 64 * 1024 * 1024;
function xml(text) {
  if (typeof text !== 'string' || Buffer.byteLength(text)>8*1024*1024 || /<!DOCTYPE|<!ENTITY|\$\{|\$\(|<\/?(?:\w+:)?xacro\b/i.test(text)) throw new Error('URDF/DAE: keine DTD, Entitäten oder Xacro-Makros. Xacro zuerst nach URDF exportieren.');
  return new DOMParser({onError: (level,message) => { if (level!=='warning') throw new Error(`XML: ${message}`); }}).parseFromString(text,'text/xml');
}
const children = (node,tag) => Array.from(node.childNodes || []).filter(n=>n.nodeType===1 && (!tag||n.tagName===tag));
const attr = (node,name) => node?.getAttribute(name);
function numbers(value,count,fallback) { if(value==null || value==='') return fallback; const list=value.trim().split(/\s+/).map(Number); if(list.length!==count||list.some(n=>!Number.isFinite(n))) throw new Error('Ungültige URDF-Zahlen.'); return list; }
function parseUrdf(text) {
  const doc=xml(text), root=doc.documentElement;
  if(root.tagName!=='robot')throw new Error('URDF benötigt <robot>.');
  const links=children(root,'link').map(n=>attr(n,'name'));
  if(!links.length||links.length>256||new Set(links).size!==links.length||links.some(n=>!n||['__proto__','constructor','prototype'].includes(n)))throw new Error('Ungültige oder doppelte Links (maximal 256).');
  const joints=children(root,'joint').map(node=>{
    const name=attr(node,'name'),type=attr(node,'type'),parent=attr(children(node,'parent')[0],'link'),child=attr(children(node,'child')[0],'link');
    if(!name||['__proto__','constructor','prototype'].includes(name)||!['fixed','revolute','continuous','prismatic'].includes(type)||!links.includes(parent)||!links.includes(child))throw new Error(`Ungültiges Gelenk ${name}; nur fixed/revolute/continuous/prismatic unterstützt.`);
    const origin=children(node,'origin')[0], limit=children(node,'limit')[0], mimic=children(node,'mimic')[0];
    const lower=numbers(attr(limit,'lower'),1,[-Math.PI])[0],upper=numbers(attr(limit,'upper'),1,[Math.PI])[0];
    if(['revolute','prismatic'].includes(type)&&(!limit||!limit.hasAttribute('lower')||!limit.hasAttribute('upper')||lower>upper))throw new Error(`${name}: gültige Gelenkgrenzen erforderlich.`);
    const axis=numbers(attr(children(node,'axis')[0],'xyz'),3,[1,0,0]);if(type!=='fixed'&&Math.hypot(...axis)<1e-12)throw new Error(`${name}: Achse darf nicht null sein.`);
    return {name,type,parent,child,xyz:numbers(attr(origin,'xyz'),3,[0,0,0]),rpy:numbers(attr(origin,'rpy'),3,[0,0,0]),axis,lower,upper,...(mimic?{mimic:{joint:attr(mimic,'joint'),multiplier:numbers(attr(mimic,'multiplier'),1,[1])[0],offset:numbers(attr(mimic,'offset'),1,[0])[0]}}:{})};
  });
  if(new Set(joints.map(j=>j.name)).size!==joints.length||new Set(joints.map(j=>j.child)).size!==joints.length)throw new Error('Doppelte Gelenke oder mehrfach verbundene Links.');
  const roots=links.filter(n=>!joints.some(j=>j.child===n));if(roots.length!==1)throw new Error('URDF benötigt genau einen Wurzel-Link.');
  const visited=new Set();function visit(n){if(visited.has(n))throw new Error('Zyklus in URDF.');visited.add(n);joints.filter(j=>j.parent===n).forEach(j=>visit(j.child));}visit(roots[0]);if(visited.size!==links.length)throw new Error('URDF enthält unverbundene Links oder Zyklen.');
  for(const j of joints){const seen=new Set([j.name]);let next=j;while(next.mimic){next=joints.find(x=>x.name===next.mimic.joint);if(!next||seen.has(next.name))throw new Error('Ungültige Mimic-Kette.');seen.add(next.name);}}
  for(const node of Array.from(root.getElementsByTagName('*'))) {
    if(['__proto__','constructor','prototype'].includes(attr(node,'name')))throw new Error('Reservierter URDF-Name.');
    for(const [key,count] of [['xyz',3],['rpy',3],['scale',3],['size',3],['rgba',4],['radius',1],['length',1]]) if(node.hasAttribute(key)) {const a=numbers(attr(node,key),count);if(['scale','size','radius','length'].includes(key)&&a.some(n=>n<=0))throw new Error('Geometrieabmessungen müssen positiv sein.');}
    if(node.tagName==='geometry'&&(children(node).length!==1||children(node).some(n=>!['mesh','box','cylinder','sphere'].includes(n.tagName))))throw new Error('Nicht unterstützte URDF-Geometrie.');
  }
  return {doc,name:attr(root,'name')||'Roboter',root:roots[0],links,joints};
}
async function safePath(root,file) { const actual=await fs.realpath(file); if(!inside(root,actual))throw new Error('Modelldatei liegt außerhalb des gewählten Ordners.');const stat=await fs.stat(actual);if(!stat.isFile()||stat.size>MAX)throw new Error('Modelldatei ungültig oder zu groß.');return actual; }
async function storage(root) {const actual=await fs.realpath(root),dir=path.join(actual,'.inform-studio');await fs.mkdir(dir,{recursive:true});if(!inside(actual,await fs.realpath(dir)))throw new Error('Modellablage außerhalb des Projekts.');return dir;}
async function importModel(urdfFile,packageRoot,deviceRoot) {
  const base=await fs.realpath(packageRoot), source=await safePath(base,urdfFile), parsed=parseUrdf(await fs.readFile(source,'utf8'));
  const assets=new Map(),pending=new Set();let total=0;
  async function resolve(ref,from) {
    if(typeof ref!=='string'||!ref||ref.includes('\\')||/[?#\x00-\x1f]/.test(ref))throw new Error(`Ungültige Modellreferenz: ${ref}`);
    let file;
    if(ref.startsWith('package://')) {const [pkg,...rest]=ref.slice(10).split('/');if(!/^[\w-]+$/.test(pkg))throw new Error('Ungültiges ROS-Paket.');file=path.resolve(path.basename(base)===pkg?base:path.join(base,pkg),...rest);}
    else {if(/^[a-z]+:|^\//i.test(ref))throw new Error('Nur lokale relative Modellreferenzen erlaubt.');file=path.resolve(path.dirname(from),ref);}
    file=await safePath(base,file);
    const extension=path.extname(file).toLowerCase();if(!['.stl','.dae','.png','.jpg','.jpeg'].includes(extension))throw new Error(`Nicht unterstütztes Asset ${extension}; STL, DAE, PNG und JPEG verwenden.`);
    const key=digest(Buffer.from(path.relative(base,file))).slice(0,24)+extension;
    if(assets.has(key))return key;if(pending.has(key))throw new Error('Zyklische Assetreferenz.');pending.add(key);
    let bytes=await fs.readFile(file);total+=bytes.length;if(total>MAX||assets.size+pending.size>128)throw new Error('Modell überschreitet 64 MiB oder 128 Assets.');
    if(extension==='.dae') {const doc=xml(bytes.toString('utf8'));for(const image of Array.from(doc.getElementsByTagName('image')))for(const node of Array.from(image.getElementsByTagName('init_from'))){node.textContent=await resolve(node.textContent.trim(),file);}for(const n of Array.from(doc.getElementsByTagName('*')))for(const a of Array.from(n.attributes||[]))if((a.name==='url'||a.name==='source')&&!a.value.startsWith('#'))throw new Error('Externe DAE-Szenenreferenz nicht unterstützt.');bytes=Buffer.from(new XMLSerializer().serializeToString(doc));}
    assets.set(key,bytes);pending.delete(key);return key;
  }
  for(const tag of ['mesh','texture'])for(const node of Array.from(parsed.doc.getElementsByTagName(tag))) {const ref=attr(node,'filename');if(!ref || !(tag==='mesh'?/\.(stl|dae)$/i:/\.(png|jpe?g)$/i).test(ref))throw new Error(`Ungültige ${tag}-Referenz.`);node.setAttribute('filename',await resolve(ref,source));}
  const text=new XMLSerializer().serializeToString(parsed.doc), id=crypto.randomBytes(12).toString('hex'),dir=await storage(deviceRoot), modelDir=path.join(dir,`model-${id}`);
  if(Buffer.byteLength(text)+[...assets.values()].reduce((sum,b)=>sum+b.length,0)>MAX)throw new Error('Modell überschreitet 64 MiB.');
  await fs.mkdir(modelDir);await fs.writeFile(path.join(modelDir,'robot.urdf'),text,{flag:'wx'});
  for(const [name,bytes]of assets)await fs.writeFile(path.join(modelDir,name),bytes,{flag:'wx'});
  const manifest={version:1,id,name:parsed.name,urdfHash:digest(Buffer.from(text)),assets:Object.fromEntries([...assets].map(([name,b])=>[name,digest(b)])),mapping:{confirmed:false,group:1,joints:[]}};
  await atomicJson(path.join(dir,'robot-model.json'),manifest);return readModel(deviceRoot);
}
async function readModel(deviceRoot) {
  const root=await fs.realpath(deviceRoot),file=path.join(root,'.inform-studio','robot-model.json');
  try{await fs.access(file);}catch(e){if(e.code==='ENOENT')return;throw e;}
  await safePath(root,file);const manifest=JSON.parse(await fs.readFile(file,'utf8'));
  if(manifest.version!==1||!/^[a-f0-9]{24}$/.test(manifest.id)||!manifest.assets||Object.keys(manifest.assets).length>128)throw new Error('Ungültiges Modellmanifest.');
  const dir=path.join(root,'.inform-studio',`model-${manifest.id}`),urdf=await fs.readFile(await safePath(root,path.join(dir,'robot.urdf')),'utf8');
  if(digest(Buffer.from(urdf))!==manifest.urdfHash)throw new Error('URDF-Prüfsumme stimmt nicht.');
  const parsed=parseUrdf(urdf), assets={};let total=Buffer.byteLength(urdf);
  for(const [key,hash]of Object.entries(manifest.assets)){if(!/^[a-f0-9]{24}\.(stl|dae|png|jpg|jpeg)$/.test(key))throw new Error('Ungültiger Assetpfad.');const bytes=await fs.readFile(await safePath(root,path.join(dir,key)));total+=bytes.length;if(total>MAX||digest(bytes)!==hash)throw new Error('Modell-Asset zu groß oder verändert.');assets[key]=bytes.toString('base64');}
  const mapping=validateMapping(manifest.mapping,parsed.joints);
  return {id:manifest.id,name:parsed.name,root:parsed.root,joints:parsed.joints,links:parsed.links,urdf,assets,mapping};
}
function validateMapping(value,joints) {
  if(!value||typeof value.confirmed!=='boolean'||!Number.isInteger(value.group)||value.group<1||value.group>8||!Array.isArray(value.joints)||value.joints.length>32)throw new Error('Ungültige Achszuordnung.');
  const active=joints.filter(j=>j.type!=='fixed'&&!j.mimic),seen=new Set();
  for(const m of value.joints){if(!active.some(j=>j.name===m.name)||seen.has(m.name)||!Array.isArray(m.scales)||m.scales.length!==8||m.scales.some(n=>typeof n!=='number'||!Number.isFinite(n)||Math.abs(n)>1e3)||!m.scales.some(n=>n!==0)||typeof m.offset!=='number'||!Number.isFinite(m.offset))throw new Error('Zuordnung benötigt eindeutige Gelenke, acht Faktoren (rad/Puls bzw. m/Puls) und Offset.');seen.add(m.name);}
  if(value.confirmed&&active.some(j=>!seen.has(j.name)))throw new Error('Vor Bestätigung alle beweglichen Gelenke zuordnen.');
  return {confirmed:value.confirmed,group:value.group,joints:value.joints.map(m=>({name:m.name,scales:m.scales,offset:m.offset}))};
}
async function saveMapping(deviceRoot,value) {const model=await readModel(deviceRoot);if(!model)throw new Error('Zuerst URDF importieren.');const mapping=validateMapping(value,model.joints),dir=await storage(deviceRoot),file=path.join(dir,'robot-model.json'),manifest=JSON.parse(await fs.readFile(file,'utf8'));if(manifest.id!==model.id)throw new Error('Modell wurde geändert.');await atomicJson(file,{...manifest,mapping});return mapping;}
function pulseJoints(model,position) { if(!model.mapping.confirmed||position.type!==0)throw new Error('Bestätigte Pulszuordnung und Pulsdaten erforderlich.');const pulses=position.axes;if(!Array.isArray(pulses)||pulses.length!==8||pulses.some(n=>!Number.isFinite(n)))throw new Error('Ungültige Pulsdaten.');const values={};for(const m of model.mapping.joints){if(position.axisCount!==undefined&&m.scales.slice(position.axisCount).some(n=>n!==0))throw new Error('Zuordnung verweist auf nicht gelieferte Achsen.');const v=m.offset+m.scales.reduce((sum,s,i)=>sum+s*pulses[i],0),j=model.joints.find(j=>j.name===m.name);if(j.type!=='continuous'&&(v<j.lower-1e-6||v>j.upper+1e-6))throw new Error(`${j.name}: Livewert außerhalb der URDF-Grenzen; Zuordnung prüfen.`);values[m.name]=v;}return values;}
async function modelFiles(root) {const model=await readModel(root);if(!model)return [];const dir=path.join(root,'.inform-studio');return [path.join(dir,'robot-model.json'),path.join(dir,`model-${model.id}`,'robot.urdf'),...Object.keys(model.assets).map(n=>path.join(dir,`model-${model.id}`,n))];}
module.exports={parseUrdf,importModel,readModel,saveMapping,validateMapping,pulseJoints,modelFiles};
