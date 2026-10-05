'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {installNameFile,setAlias}=require('../src/name-sync');
const {StudioService,hash}=require('../src/studio-service');
const {decodeNameFile,parseNameFile}=require('../src/name-file-import');
const {encodeNameFile}=require('../src/name-file-export');
async function fixture(t){const root=await fs.mkdtemp(path.join(os.tmpdir(),'pid-names-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));const a=path.join(root,'r1'),b=path.join(root,'r2');await fs.mkdir(a);await fs.mkdir(b);return {root,a,b};}
const varfile=name=>Buffer.from('//VARNAME\r\n///B\r\n0001 1,0,'+name+'\r\n0002 1,0,Other\r\n\r\n///I\r\n0000 1,0,Counter\r\n');
const readMap=async root=>JSON.parse(await fs.readFile(path.join(root,'.inform-symbols.json'),'utf8'));

test('user group names import on download and rename without altering definitions or the other robot',async t=>{
 const {root,a,b}=await fixture(t);
 const {isNameFile,nameFileFor}=require('../src/name-sync');
 const {exportNameFile}=require('../src/name-file-export');
 const {analyzeStorageCard}=require('../src/storage-card');
 for(const [file,section,type] of [['USRGRPIN.DAT','USRGRPIN','IGU'],['USRGRPOT.DAT','USRGRPOT','OGU']]){
  const source=name=>Buffer.from(`//${section} 1\r\n///NAME ${name}\r\n369,32,7\r\n//${section} 2\r\n///NAME\r\n0,0,0\r\n`);
  assert.equal(isNameFile(file),true);assert.equal(nameFileFor(type+'#(1)'),file);
  await installNameFile(a,file,source('Old'));await installNameFile(b,file,source('Robot2'));
  const key=type+'#(1)',map=await readMap(a);map.signals[key].description='keep';map.signals[type+'#(2)']={name:'Stale'};await fs.writeFile(path.join(a,'.inform-symbols.json'),JSON.stringify(map));
  const service=new StudioService({device:{id:'r1'},root:a,storage:path.join(root,'reports')});
  const report=await service.download({download:async()=>source('Controller')},[file],undefined,new Map([[file,hash(source('Old'))]]));
  assert.equal(report.files[0].state,'saved');assert.equal(report.files[0].nameSync.count,1);
  assert.equal((await readMap(a)).signals[key].name,'Controller');assert.equal((await readMap(a)).signals[key].description,'keep');assert.equal((await readMap(a)).signals[type+'#(2)'],undefined);
  assert.equal((await readMap(b)).signals[key].name,'Robot2');
  const renamed=await setAlias(a,key,'Renamed');assert.equal(renamed.filename,file);
  assert.deepEqual(await fs.readFile(path.join(a,file)),source('Renamed'));
  assert.equal((await readMap(a)).signals[key].name,'Renamed');
  const before=await fs.readFile(path.join(a,file));
  await assert.rejects(setAlias(a,key,'Dirty',{dirty:f=>f.endsWith(file)}),/ungespeicherte/);
  await assert.rejects(installNameFile(a,file,Buffer.from(`//${section} 1\n///NAME Bad\n4090,32,0`)),/4096/);
  await assert.rejects(setAlias(a,type+'#(3)','NoSlot'),/Namensplatz/);
  assert.deepEqual(await fs.readFile(path.join(a,file)),before);
  const exported=exportNameFile(file,before.toString(),{signals:{[type+'#(2)']:{name:'Reserve'}}});
  assert.equal(exported.text,before.toString().replace('///NAME\r\n','///NAME Reserve\r\n'));
  const card=analyzeStorageCard([{relativePath:'DAT/'+file,bytes:before}]);assert.equal(card.nameFiles.length,1);assert.equal(card.nameFiles[0].parsed.entries[0].canonical,key);
 }
 assert.equal((await readMap(a)).signals['IGU#(1)'].name,'Renamed');assert.equal((await readMap(a)).signals['OGU#(1)'].name,'Renamed');
});

test('legacy output group filename remains importable while the controller filename takes precedence',async t=>{
 const {a}=await fixture(t);const {readSymbolCatalog}=require('../src/studio-symbols');
 await installNameFile(a,'USRGRPOUT.DAT',Buffer.from('//USRGRPOUT 1\n///NAME Legacy\n1,8,0\n'));
 assert.equal((await setAlias(a,'OGU#(1)','OldName')).filename,'USRGRPOUT.DAT');
 await installNameFile(a,'USRGRPOT.DAT',Buffer.from('//USRGRPOT 1\n///NAME Controller\n137,8,0\n'));
 const row=(await readSymbolCatalog(a)).rows.find(r=>r.key==='OGU#(1)');assert.equal(row.name,'Controller');assert.equal(row.userGroup.start,137);assert.equal(row.readable,true);
 assert.equal((await setAlias(a,'OGU#(1)','NewName')).filename,'USRGRPOT.DAT');
 assert.match(await fs.readFile(path.join(a,'USRGRPOUT.DAT'),'utf8'),/OldName/);
});
test('Studio downloads update only the receiving robot, preserve unrelated aliases and metadata, remove stale names and save originals',async t=>{
 const {root,a,b}=await fixture(t);await installNameFile(a,'VARNAME.DAT',varfile('Old'));await installNameFile(b,'VARNAME.DAT',varfile('Robot2'));
 const m=await readMap(a);m.globals.B001.description='keep';m.globals.TM000={name:'Timer'};m.signals['IN#(1)']={name:'Input'};m.jobs.MAIN={B001:{name:'Local'}};await fs.writeFile(path.join(a,'.inform-symbols.json'),JSON.stringify(m));
 const service=new StudioService({device:{id:'r1'},root:a,storage:path.join(root,'reports')});const next=varfile('Controller');const report=await service.download({download:async()=>next},['VARNAME.DAT'],undefined,new Map([['VARNAME.DAT',hash(varfile('Old'))]]));
 assert.equal(report.files[0].state,'saved');assert.equal(report.files[0].nameSync.count,3);assert.equal((await readMap(a)).globals.B001.name,'Controller');assert.equal((await readMap(a)).globals.B001.description,'keep');assert.equal((await readMap(a)).globals.TM000.name,'Timer');assert.equal((await readMap(a)).jobs.MAIN.B001.name,'Local');assert.equal((await readMap(b)).globals.B001.name,'Robot2');assert.deepEqual(await fs.readFile(report.files[0].backup),varfile('Old'));
 await installNameFile(a,'VARNAME.DAT',Buffer.from('//VARNAME\n///B\n0001 1,0,\n'));const after=await readMap(a);assert.equal(after.globals.B001,undefined);assert.equal(after.globals.B002,undefined);assert.equal(after.globals.I000.name,'Counter','omitted sections preserved');
});
test('renaming updates exactly the corresponding DAT slot and robot, keeps controller layout and supports new available slots',async t=>{
 const {a,b}=await fixture(t);await installNameFile(a,'varname.dat',varfile('Old'));await installNameFile(b,'VARNAME.DAT',varfile('Second'));
 const result=await setAlias(a,'B0001','Renamed');assert.equal(result.filename,'VARNAME.DAT');assert.deepEqual(await fs.readFile(path.join(a,'VARNAME.DAT')),varfile('Renamed'));assert.equal((await readMap(a)).globals.B001.name,'Renamed');assert.equal((await readMap(b)).globals.B001.name,'Second');
 await setAlias(a,'B3','Added');assert.match(await fs.readFile(path.join(a,'VARNAME.DAT'),'utf8'),/0003 1,0,Added/);
 const before=await fs.readFile(path.join(a,'VARNAME.DAT'));await assert.rejects(setAlias(a,'B4','NoSlot'),/Slot/);assert.deepEqual(await fs.readFile(path.join(a,'VARNAME.DAT')),before);assert.equal((await readMap(a)).globals.B4,undefined);
 await setAlias(a,'B1','JobName',{job:'MAIN'});assert.deepEqual(await fs.readFile(path.join(a,'VARNAME.DAT')),before);assert.equal((await readMap(a)).globals.B001.name,'Renamed');assert.equal((await readMap(a)).jobs.MAIN.B1.name,'JobName');
});
test('all six name-file formats route variable, signal and register names correctly',async t=>{
 const {a}=await fixture(t);const cases=[['VARNAME.DAT',varfile('Old'),'B1'],['IONAME.DAT',Buffer.from('/IONAME\n//IN\nOld,,,\n//OUT\n,,,\n'),'IN#(1)'],['EXIONAME.DAT',Buffer.from('/EXIONAME\n//EXIN\nOld,,,\n//EXOUT\n,,,\n'),'EXOUT#(2)'],['TMNAME.DAT',Buffer.from('//TMNAME\n///TM\nOld,7,8\n///TF\nDone,9\n'),'TM0'],['IOMNAME.DAT',Buffer.from('/IOMNAME\n//NAME\nReserve\nOld\n'),'IOM#(1)'],['FLNAME.DAT',Buffer.from('//FLNAME\nOld\n'),'FL0']];
 for(const [filename,bytes,key]of cases){await installNameFile(a,filename,bytes);await setAlias(a,key,'Changed');const text=decodeNameFile(await fs.readFile(path.join(a,filename))).text;assert.ok(parseNameFile(filename,text).entries.some(e=>e.name==='Changed'),filename);if(filename==='TMNAME.DAT')assert.match(text,/Changed,7,8/);}
});
test('dirty DAT/alias editors, invalid files and missing templates never partially save an alias',async t=>{
 const {a}=await fixture(t);await assert.rejects(setAlias(a,'B1','Missing'),/Zuerst VARNAME/);await installNameFile(a,'VARNAME.DAT',varfile('Old'));const original=await fs.readFile(path.join(a,'.inform-symbols.json'));
 for(const file of ['VARNAME.DAT','.inform-symbols.json']){const dirty=f=>path.basename(f)===file;await assert.rejects(setAlias(a,'B1','New',{dirty}),/ungespeicherte/);await assert.rejects(installNameFile(a,'VARNAME.DAT',varfile('New'),{dirty}),/ungespeicherte/);}
 await assert.rejects(installNameFile(a,'VARNAME.DAT',Buffer.from('not a name file')),/Namensabschnitte/);await assert.rejects(installNameFile(a,'VARNAME.DAT',varfile('New'),{expected:'wrong'}),/geändert/);
 assert.deepEqual(await fs.readFile(path.join(a,'VARNAME.DAT')),varfile('Old'));assert.deepEqual(await fs.readFile(path.join(a,'.inform-symbols.json')),original);
 await fs.writeFile(path.join(a,'.inform-symbols.json'),'invalid json');await assert.rejects(setAlias(a,'B1','New'));assert.deepEqual(await fs.readFile(path.join(a,'VARNAME.DAT')),varfile('Old'));
});
test('Shift-JIS, UTF-16 and UTF-8 BOM survive alias changes without loss of other names',async t=>{
 const {a}=await fixture(t);const text='//VARNAME\r\n///B\r\n0001 1,0,Old\r\n0002 1,0,日本\r\n';
 for(const encoding of ['shift_jis','utf-16le','utf-16be','utf-8']){const source=encodeNameFile(text,encoding),bytes=encoding==='utf-8'?Buffer.concat([Buffer.from([239,187,191]),source]):source;await installNameFile(a,'VARNAME.DAT',bytes);await setAlias(a,'B1','New');const result=await fs.readFile(path.join(a,'VARNAME.DAT'));assert.equal(decodeNameFile(result).text,text.replace('Old','New'));assert.equal(decodeNameFile(result).encoding,encoding);if(encoding==='utf-8')assert.deepEqual(result.subarray(0,3),bytes.subarray(0,3));}
 await installNameFile(a,'VARNAME.DAT',encodeNameFile(text,'shift_jis'));const before=await fs.readFile(path.join(a,'.inform-symbols.json'));await assert.rejects(setAlias(a,'B1','Größe'),/verlustfrei/);assert.deepEqual(await fs.readFile(path.join(a,'.inform-symbols.json')),before);
});
test('concurrent changes serialize per robot and cancellation leaves original names intact',async t=>{
 const {a}=await fixture(t);await installNameFile(a,'VARNAME.DAT',varfile('Old'));await Promise.all([setAlias(a,'B1','First'),setAlias(a,'B2','Second')]);const map=await readMap(a);assert.equal(map.globals.B001.name,'First');assert.equal(map.globals.B002.name,'Second');
 const before=await fs.readFile(path.join(a,'VARNAME.DAT')),abort=new AbortController();abort.abort();await assert.rejects(installNameFile(a,'VARNAME.DAT',varfile('Download'),{signal:abort.signal}));assert.deepEqual(await fs.readFile(path.join(a,'VARNAME.DAT')),before);
});

test('paired writes roll the DAT back if the alias file cannot be committed',async t=>{
 const {a}=await fixture(t);await installNameFile(a,'VARNAME.DAT',varfile('Original'));const before=await fs.readFile(path.join(a,'.inform-symbols.json')),rename=fs.rename;
 fs.rename=async(from,to)=>{if(path.basename(to)==='.inform-symbols.json')throw new Error('injected write failure');return rename(from,to);};
 try{await assert.rejects(setAlias(a,'B1','Changed'),/injected write failure/);}finally{fs.rename=rename;}
 assert.deepEqual(await fs.readFile(path.join(a,'VARNAME.DAT')),varfile('Original'));assert.deepEqual(await fs.readFile(path.join(a,'.inform-symbols.json')),before);
});
test('actual registered editor commands import into the explicit robot and rename in the active job robot',async t=>{
 const {a,b,root}=await fixture(t);const vm=require('node:vm'),symbolMap=require('../src/symbol-map'),nameSync=require('../src/name-sync');
 const commands=new Map(),errors=[],titles=[],uri=file=>({scheme:'file',fsPath:file}),folder=file=>({name:path.basename(file),uri:uri(file)});let incoming=path.join(root,'VARNAME.DAT');await fs.writeFile(incoming,varfile('Imported'));await installNameFile(b,'VARNAME.DAT',varfile('Robot2'));
 const document={languageId:'yaskawa-inform',uri:uri(path.join(b,'MAIN.JBI')),lineAt:()=>({text:'SET B001 1'}),getText:()=>'/JOB\n//NAME MAIN\n//INST\nSET B001 1\nEND'};
 const vscode={window:{activeTextEditor:{document,selection:{active:{line:3,character:6}}},showInputBox:async()=> 'Renamed',showQuickPick:async choices=>choices[0],showOpenDialog:async options=>{titles.push(options.title);return [uri(incoming)];},showErrorMessage:e=>errors.push(e),showInformationMessage:()=>{}},workspace:{isTrusted:true,textDocuments:[],fs:{readFile:u=>fs.readFile(u.fsPath)},getWorkspaceFolder:()=>folder(b)},commands:{registerCommand:(name,fn)=>{commands.set(name,fn);return {};}}};
 const studioScope={deviceFor:()=>({id:'b'}),sourceFolder:(_,resource)=>folder(resource?.fsPath===a?a:b)};
 const source=await fs.readFile(path.join(__dirname,'../src/extension.js'),'utf8'),start=source.indexOf("  context.subscriptions.push(vscode.commands.registerCommand('inform.setVariableAlias'"),end=source.indexOf("  context.subscriptions.push(vscode.commands.registerCommand('inform.importStorageCard'",start);
 vm.runInNewContext(source.slice(start,end),{context:{subscriptions:[]},vscode,path,symbolMap,nameSync,nameFileExport:require('../src/name-file-export'),studioScope,currentProject:{data:{}},folderForDocument:()=>folder(b),readSymbolData:async()=>({data:await readMap(b)}),dirtyNameFile:()=>false,inlayChangeEmitter:{fire(){}}});
 await commands.get('inform.importNameFiles')(uri(a));assert.equal(errors.length,0);assert.ok(titles[0].includes('r1'));assert.equal((await readMap(a)).globals.B001.name,'Imported');assert.equal((await readMap(b)).globals.B001.name,'Robot2');
 await commands.get('inform.setVariableAlias')();assert.deepEqual(errors,[]);assert.equal((await readMap(b)).globals.B001.name,'Renamed');assert.match(await fs.readFile(path.join(b,'VARNAME.DAT'),'utf8'),/Renamed/);assert.equal((await readMap(a)).globals.B001.name,'Imported');
 for(const [file,section,key] of [['USRGRPIN.DAT','USRGRPIN','IGU#(1)'],['USRGRPOT.DAT','USRGRPOT','OGU#(1)']]){
  incoming=path.join(root,file);await fs.writeFile(incoming,'//'+section+' 1\n///NAME GroupName\n137,8,0\n');
  const result=await commands.get('inform.importNameFiles')(uri(a));assert.deepEqual(errors,[]);assert.equal(result.files,1);assert.equal(result.count,1);
  assert.equal((await readMap(a)).signals[key].name,'GroupName');assert.equal((await readMap(b)).signals[key],undefined);
 }
 incoming=path.join(root,'Unsupported.DAT');await commands.get('inform.importNameFiles')(uri(a));assert.equal(errors.length,1);assert.match(errors[0],/USRGRPOT.DAT/);
});

test('catalog rename falls back only for missing slots, preserving DAT bytes and strict callers', async t => {
 const {a,b}=await fixture(t),options={allowLocalFallback:true};
 await setAlias(a,'B099','Without template',options);
 assert.equal((await readMap(a)).globals.B099.name,'Without template');
 await fs.writeFile(path.join(a,'VARNAME.DAT'),'//VARNAME\n///B\n0001 1,0,Existing\n');
 const before=await fs.readFile(path.join(a,'VARNAME.DAT'));
 await setAlias(a,'B099','No slot',options);
 assert.deepEqual(await fs.readFile(path.join(a,'VARNAME.DAT')),before);
 await assert.rejects(setAlias(a,'B098','Strict'),/Slot|Namensplatz/);
 await fs.writeFile(path.join(a,'IONAME.DAT'),'//IN\nOld,,,\n');
 const result=await setAlias(a,'IN#(1)','Ready',options);assert.equal(result.filename,'IONAME.DAT');assert.ok(result.backup);
 assert.equal(parseNameFile('IONAME.DAT',await fs.readFile(path.join(a,'IONAME.DAT'),'utf8')).entries[0].name,'Ready');
 await setAlias(a,'IG#(1)','Grouped input',options);assert.equal((await readMap(a)).signals['IG#(1)'].name,'Grouped input');
 await assert.rejects(setAlias(a,'IN#(1)','Dirty',{...options,dirty:f=>f.endsWith('IONAME.DAT')}),/ungespeicherte/);
 await fs.writeFile(path.join(a,'VARNAME.DAT'),'malformed');
 await assert.rejects(setAlias(a,'B099','Invalid template',options),/Namensabschnitte/);
 await assert.rejects(setAlias(a,'__proto__','Invalid',options),/Ungültige/);
 await assert.rejects(fs.readFile(path.join(b,'.inform-symbols.json')),/ENOENT/);
});
