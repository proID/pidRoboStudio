'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const {localFiles,inside,dataFile}=require('./studio-project');
const {canonicalSignal,canonicalVariable,isVariable,isSignal}=require('./symbol-map');
const {SUPPORTED_FILES,exportNameFile,encodeNameFile}=require('./name-file-export');
const {decodeNameFile,parseNameFile,importParsedFiles}=require('./name-file-import');
const locks=new Map();
const digest=b=>b===undefined?undefined:crypto.createHash('sha256').update(b).digest('hex');
function nameFileFor(key){key=key.toUpperCase();if(/^(B|I|D|R|S|P|BP|EX)\d+$/.test(key))return 'VARNAME.DAT';if(/^(TM|TF)\d+$/.test(key))return 'TMNAME.DAT';if(/^FL\d+$/.test(key))return 'FLNAME.DAT';if(/^(IN|OT)#\(\d+\)$/.test(key))return 'IONAME.DAT';if(/^(EXIN|EXOUT)#\(\d+\)$/.test(key))return 'EXIONAME.DAT';if(/^(MREG|IOM)#\(\d+\)$/.test(key))return 'IOMNAME.DAT';if(/^IGU#\(\d+\)$/.test(key))return 'USRGRPIN.DAT';if(/^OGU#\(\d+\)$/.test(key))return 'USRGRPOT.DAT';}
function isNameFile(name){return SUPPORTED_FILES.includes(path.basename(name).toUpperCase());}
async function locked(root,fn){root=await fs.realpath(root);const key=process.platform==='win32'?root.toLowerCase():root,previous=locks.get(key)||Promise.resolve();const run=previous.catch(()=>{}).then(()=>fn(root));locks.set(key,run);try{return await run;}finally{if(locks.get(key)===run)locks.delete(key);}}
async function read(file,root,dirty=()=>false){if(!inside(root,file))throw new Error('Datei außerhalb des Geräteordners.');if(dirty(file))throw new Error(path.basename(file)+': ungespeicherte Änderungen. Zuerst speichern.');try{const stat=await fs.lstat(file);if(stat.isSymbolicLink()||!stat.isFile()||stat.size>16*1024*1024||!inside(root,await fs.realpath(file)))throw new Error('Ungültige Namensdatei: '+file);return await fs.readFile(file);}catch(e){if(e.code==='ENOENT')return undefined;throw e;}}
async function mapping(root,dirty){const file=path.join(root,'.inform-symbols.json'),before=await read(file,root,dirty);let data=before?JSON.parse(before.toString('utf8').replace(/^\uFEFF/,'')):{globals:{},signals:{},jobs:{}};if(!data||typeof data!=='object'||Array.isArray(data))throw new Error('Ungültige .inform-symbols.json.');for(const field of ['globals','signals','jobs']){data[field]??={};if(typeof data[field]!=='object'||Array.isArray(data[field]))throw new Error('Ungültige Namenszuordnung: '+field);}return {file,before,data};}
function parsed(name,bytes){const decoded=decodeNameFile(bytes);if(decoded.text.includes('\uFFFD'))throw new Error(name+': Zeichencodierung nicht verlustfrei lesbar.');const headers={'VARNAME.DAT':/^\/\/\/(B|I|D|R|S|P|BP|EX)\s*$/m,'IONAME.DAT':/^\/\/(IN|OUT)\s*$/m,'EXIONAME.DAT':/^\/\/(EXIN|EXOUT)\s*$/m,'TMNAME.DAT':/^\/\/\/(TM|TF)\s*$/m,'IOMNAME.DAT':/^\/\/NAME\s*$/m,'FLNAME.DAT':/^\/\/FLNAME\s*$/m,'USRGRPIN.DAT':/^\/\/USRGRPIN\s+\d+\s*$/im,'USRGRPOT.DAT':/^\/\/USRGRPOT\s+\d+\s*$/im,'USRGRPOUT.DAT':/^\/\/USRGRP(?:OT|OUT)\s+\d+\s*$/im};if(!headers[name]?.test(decoded.text))throw new Error(name+': erwartete Namensabschnitte fehlen.');const result=parseNameFile(name,decoded.text);if(result.warnings.length)throw new Error(name+': '+result.warnings.join(' '));return {...decoded,...result};}
function mapBytes(data){return Buffer.from(JSON.stringify(data,null,2)+'\n','utf8');}
async function replace(file,bytes){const tmp=file+'.names-'+crypto.randomUUID()+'.tmp';await fs.writeFile(tmp,bytes,{flag:'wx'});try{await fs.rename(tmp,file);}finally{await fs.unlink(tmp).catch(()=>{});}}
async function commit(root,changes,{dirty=()=>false,signal}={}){
 changes=changes.filter(c=>digest(c.before)!==digest(c.bytes));if(!changes.length)return;
 const verify=async c=>{signal?.throwIfAborted();if(digest(await read(c.file,root,dirty))!==digest(c.before))throw new Error(path.basename(c.file)+': während der Namensbearbeitung geändert. Erneut versuchen.');};
 for(const c of changes)await verify(c);
 const parent=path.join(root,'.inform-reports');await fs.mkdir(parent,{recursive:true});if((await fs.lstat(parent)).isSymbolicLink()||!inside(root,await fs.realpath(parent)))throw new Error('Ungültiger Sicherungsordner.');
 const backup=path.join(parent,'name-sync-'+Date.now()+'-'+crypto.randomBytes(4).toString('hex'));await fs.mkdir(backup);
 for(const [i,c]of changes.entries())if(c.before)await fs.writeFile(path.join(backup,i+'-'+path.basename(c.file)),c.before,{flag:'wx'});
 const written=[];try{for(const c of changes){await verify(c);await replace(c.file,c.bytes);written.push(c);}}catch(e){for(const c of written.reverse()){try{if(!dirty(c.file)&&digest(await read(c.file,root))===digest(c.bytes)){if(c.before)await replace(c.file,c.before);else await fs.unlink(c.file);}}catch{/* Original bytes remain in backup. */}}throw new Error(e.message+' Sicherung: '+backup);}
 return backup;
}
async function installNameFile(root,name,bytes,options={}){
 if(bytes.length>16*1024*1024)throw new Error('Namensdatei zu groß (maximal 16 MiB).');
 name=path.basename(name).toUpperCase();if(!isNameFile(name))throw new Error('Nicht unterstützte Namensdatei.');
 return locked(root,async root=>{
  const file=await dataFile(root,name,await localFiles(root,['DAT'])),before=await read(file,root,options.dirty);
  if(Object.hasOwn(options,'expected')&&digest(before)!==options.expected)throw new Error(name+': lokaler Stand seit Downloadbeginn geändert.');
  const source=parsed(name,bytes),map=await mapping(root,options.dirty),old=structuredClone(map.data);
  const covered=key=>{const prefix=key.toUpperCase().replace(/\d+$/, '').replace(/#.*$/, '');const header=prefix==='OT'?'OUT':prefix;if(name==='VARNAME.DAT'||name==='TMNAME.DAT')return source.text.split(/\r?\n/).some(l=>l.trim().toUpperCase()==='///'+header);if(name==='IONAME.DAT'||name==='EXIONAME.DAT')return source.text.split(/\r?\n/).some(l=>l.trim().toUpperCase()==='//'+header);return true;};
  // A downloaded name file is authoritative for its controller-wide name family.
  // Job-local aliases and all other name families belong to separate scopes.
  for(const field of ['globals','signals'])for(const key of Object.keys(map.data[field]))if((nameFileFor(key)===name||(name==='USRGRPOUT.DAT'&&nameFileFor(key)==='USRGRPOT.DAT'))&&covered(key))delete map.data[field][key];
  for(const entry of source.entries){const field=entry.kind==='signal'?'signals':'globals',canonical=entry.kind==='signal'?canonicalSignal:canonicalVariable;const key=Object.keys(old[field]).find(k=>canonical(k)===entry.canonical);if(key)map.data[field][key]=old[field][key];}
  const result=importParsedFiles(map.data,[source],{overwrite:true});
  const backup=await commit(root,[{file,before,bytes:Buffer.from(bytes)},{file:map.file,before:map.before,bytes:mapBytes(result.data)}],options);
  return {file,name,count:source.entries.length,backup};
 });
}
async function setAlias(root,key,name,options={}){
 if(typeof key!=='string'||(!isVariable(key)&&!isSignal(key)))throw new Error('Ungültige Variablen- oder Signaladresse.');
 if(options.job && /^(?:__proto__|prototype|constructor)$/i.test(options.job))throw new Error('Ungültiger Jobname.');
 if(typeof name!=='string'||!name.trim()||/[\r\n\0]/.test(name))throw new Error('Gültigen einzeiligen Namen eingeben.');
 return locked(root,async root=>{
  const map=await mapping(root,options.dirty),signal=key.includes('#'),canonical=signal?canonicalSignal:canonicalVariable;key=key.replace(/^[-+]/,'').toUpperCase();
  const target=options.job?(map.data.jobs[options.job]??={}):(signal?map.data.signals:map.data.globals);
  if(!target||typeof target!=='object'||Array.isArray(target))throw new Error('Ungültige Namenszuordnung.');
  const stored=Object.keys(target).find(k=>canonical(k)===canonical(key))||key,old=target[stored];target[stored]=old&&typeof old==='object'?{...old,name}:{name};
  const changes=[];let filename;
  if(!options.job){
   let candidate=nameFileFor(key);
   if(!candidate&&!options.allowLocalFallback)throw new Error('Für diese Adresse ist nur ein jobbezogener Anzeigename möglich.');
   const files=candidate&&await localFiles(root,['DAT']);
   if(candidate==='USRGRPOT.DAT'&&!files.has(candidate)&&files.has('USRGRPOUT.DAT'))candidate='USRGRPOUT.DAT';
   const file=candidate&&files.get(candidate);
   if(!file&&!options.allowLocalFallback)throw new Error('Zuerst '+candidate+' für diesen Roboter laden oder über „Namen vom Roboter importieren“ übernehmen.');
   if(file){
    const before=await read(file,root,options.dirty),source=parsed(candidate,before);
    const result=exportNameFile(candidate,source.text,{[signal?'signals':'globals']:{[key]:{name}}});
    const verified=parseNameFile(candidate,result.text).entries.find(e=>e.canonical===canonical(key));
    if(verified?.name===name&&!result.warnings.length){
     let bytes=encodeNameFile(result.text,source.encoding);if(source.encoding==='utf-8'&&before.subarray(0,3).equals(Buffer.from([239,187,191])))bytes=Buffer.concat([Buffer.from([239,187,191]),bytes]);
     changes.push({file,before,bytes});filename=candidate;
    }else if(!options.allowLocalFallback)throw new Error(result.warnings.join(' ')||candidate+': kein passender Namensplatz für '+key+'. Vollständige Controllerdatei laden.');
   }
  }
  changes.push({file:map.file,before:map.before,bytes:mapBytes(map.data)});
  const backup=await commit(root,changes,options);return {filename,backup};
 });
}
module.exports={isNameFile,nameFileFor,installNameFile,setAlias,withDeviceLock:locked};
