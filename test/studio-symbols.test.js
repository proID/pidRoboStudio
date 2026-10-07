'use strict';
require('./user-input-groups.test');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { readSymbolCatalog } = require('../src/studio-symbols');
const { parseNameFile } = require('../src/name-file-import');
const { positionDisplay } = require('../resources/position-values');

test('position display converts Cartesian coordinates with full controller precision and preserves raw data and metadata', () => {
 const value = {type:16,figure:0,tool:1,user:0,extended:0,axes:[12083,-167750,-80408,8260,-125455,-114529,100,-20]}, before = structuredClone(value);
 const display = positionDisplay(value);
 assert.equal(display.title,'Basis');
 assert.deepEqual(display.axes.map(axis=>axis.label),['X','Y','Z','Rx','Ry','Rz','Achse 7','Achse 8']);
 assert.deepEqual(display.axes.map(axis=>axis.text),['12,083','-167,750','-80,408','0,8260','-12,5455','-11,4529','100','-20']);
 assert.deepEqual(display.axes.map(axis=>axis.unit),['mm','mm','mm','°','°','°','Rohwert','Rohwert']);
 assert.deepEqual(display.metadata,[['Tool',1],['User',0],['Konfig.',0],['Erweitert',0]]);
 assert.deepEqual(value,before);
 for(const [type,title] of [[17,'Roboter'],[18,'User'],[19,'Tool']]) assert.equal(positionDisplay({...value,type}).title,title);
});

test('pulse and unknown position types never become Cartesian values or invented external-axis units', () => {
 const value={type:0,axes:[0,-167750,2147483647,-2147483648,5,6,7,8]};
 const display=positionDisplay(value);
 assert.equal(display.title,'Pulsposition');assert.equal(display.axes[1].text,'-167750');assert.ok(display.axes.every(axis=>axis.unit==='Pulse'));
 assert.deepEqual(display.axes.slice(0,6).map(axis=>axis.label),['S','L','U','R','B','T']);
 assert.equal(positionDisplay(value,'EX').axes[0].label,'Achse 1');assert.equal(positionDisplay(value,'BP').axes[0].label,'Achse 1');
 const unknown=positionDisplay({...value,type:99});assert.equal(unknown.title,'Typ 99');assert.equal(unknown.axes[1].text,'-167750');assert.ok(unknown.axes.every(axis=>axis.unit==='Rohwert'));
 assert.equal(positionDisplay({...value,type:16},'EX').axes[1].text,'-167750');
 assert.equal(positionDisplay({...value,type:16},'BP').axes[1].text,'-167,750');
});

test('position display handles missing or malformed components without fabricating zeroes', () => {
 for(const value of [undefined,7,'position',{}, {axes:'invalid'}]) assert.equal(positionDisplay(value),undefined);
 assert.equal(positionDisplay({type:16,axes:[1]},'B'),undefined);
 const display=positionDisplay({type:16,axes:[1,undefined,NaN,Infinity,null,'10']});
 assert.deepEqual(display.axes.map(axis=>axis.text),['0,001','—','—','—','—','—']);
 assert.deepEqual(display.metadata,[]);
 assert.equal(positionDisplay({type:0,axes:[1,2]}).axes.length,2);
});
test('catalog combines unnamed slots, usages and aliases without mixing devices', async t => {
 const root = await fs.mkdtemp(path.join(os.tmpdir(), 'pid-symbols-'));
 t.after(() => fs.rm(root, { recursive: true, force: true }));
 await fs.writeFile(path.join(root,'MAIN.JBI'), '//JOB\n//NAME MAIN\n//INST\nSET B002 1\nDOUT OT#(2) ON\nMOVJ P000 VJ=10\nEND');
 await fs.writeFile(path.join(root,'VARNAME.DAT'), '///B\n000 0,0,Controller\n001 0,0,\n///P\n000 0,0,Home');
 await fs.writeFile(path.join(root,'IONAME.DAT'), '//IN\nReady,,,\n//OUT\n,,,');
 await fs.writeFile(path.join(root,'.inform-symbols.json'), JSON.stringify({globals:{B000:{name:'Alias',description:'Beschreibung'},I010:'Counter'},signals:{'IN#(001)':'Bereit'}}));
 const catalog = await readSymbolCatalog(root), rows = new Map(catalog.rows.map(r=>[r.key,r]));
 assert.equal(rows.get('B0').name,'Alias'); assert.equal(rows.get('B0').description,'Beschreibung');
 assert.equal(rows.get('B1').name,''); assert.equal(rows.get('B2').usages[0].line,4);
 assert.equal(rows.get('B2').address,'B002'); assert.equal(rows.get('I10').name,'Counter');
 assert.equal(rows.get('IN#(1)').name,'Bereit'); assert.equal(rows.get('IN#(4)').name,'');
 assert.equal(rows.get('OT#(2)').usages[0].access,'write'); assert.equal(rows.get('P0').name,'Home');
 const second = await fs.mkdtemp(path.join(os.tmpdir(),'pid-symbols-other-'));t.after(()=>fs.rm(second,{recursive:true,force:true}));
 const emptyRows = (await readSymbolCatalog(second)).rows;
 assert.equal(emptyRows.length, 11540); assert.ok(emptyRows.every(r => r.name === '' && r.usages.length === 0));
 for (const type of ['B','I','D','R','S']) assert.ok(emptyRows.some(r => r.key === type + '99'));
 for (const type of ['P','BP','EX']) assert.ok(emptyRows.some(r => r.key === type + '127'));
 assert.equal(rows.get('B99').name, ''); assert.equal(rows.get('S99').name, '');
 await fs.writeFile(path.join(root,'.inform-symbols.json'),'{broken');
 assert.match((await readSymbolCatalog(root)).warnings.join(' '),/Namenszuordnung/);
});
test('catalog-only empty slot parsing keeps name import defaults unchanged', () => {
 for (const [name,text] of [['VARNAME.DAT','///B\n000 0,0,'],['IONAME.DAT','//IN\n,,,'],['IOMNAME.DAT','//NAME\nReserve']]) {
  assert.equal(parseNameFile(name,text).entries.length,0);
  const entries=parseNameFile(name,text,{includeEmpty:true}).entries;
  assert.ok(entries.length); assert.ok(entries.every(e=>e.name===''));
 }
});

test('extended project addresses fill gaps without inventing names or usages', async t => {
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pid-symbol-range-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 await fs.writeFile(path.join(root,'MAIN.JBI'),'//NAME MAIN\n//INST\nSET B250 1\nEND');
 const rows=(await readSymbolCatalog(root)).rows.filter(r=>r.type==='B');
 assert.equal(rows.length,251);assert.equal(rows[249].key,'B249');assert.equal(rows[249].name,'');assert.deepEqual(rows[249].usages,[]);
 assert.equal(rows[250].usages.length,1);
});
test('Studio rename persists a selected address, cancels cleanly and rejects a changed device', async t => {
 const { createEngineering }=require('../src/studio-engineering');
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pid-symbol-edit-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const device={id:'r1',profile:'yrc1000micro'}, project={root,activeId:'r1',device:()=>device,folder:()=>root};
 let answer='New name', notices=[];
 const engine=createEngineering({project,vscode:{window:{showInputBox:async()=>typeof answer==='function'?answer():answer,showInformationMessage:m=>notices.push(m)}},service:()=>({storage:root}),session:()=>({}),monitorFactory:()=>({}),dirty:()=>false,publish(){},poller:{add:()=>()=>{}}});t.after(()=>engine.dispose());
 assert.equal(await engine.handle({action:'renameSymbol',key:'B99',tab:'variables'},device),'variables');
 assert.equal(engine.view(device).symbols.rows.find(r=>r.key==='B99').name,'New name');
 assert.match(notices[0],/Lokaler Anzeigename/);
 const before=await fs.readFile(path.join(root,'.inform-symbols.json'),'utf8');answer=undefined;
 await engine.handle({action:'renameSymbol',key:'B99',tab:'variables'},device);
 assert.equal(await fs.readFile(path.join(root,'.inform-symbols.json'),'utf8'),before);
 await assert.rejects(engine.handle({action:'renameSymbol',key:'__proto__',tab:'variables'},device),/Adresse/);
 answer=()=>{project.device=()=>({id:'r2'});return 'Wrong robot';};
 await assert.rejects(engine.handle({action:'renameSymbol',key:'B99',tab:'variables'},device),/Geräteauswahl/);
 assert.equal(await fs.readFile(path.join(root,'.inform-symbols.json'),'utf8'),before);
});

test('additional IO categories expose separate read-only CIO bits', async t => {
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pid-io-categories-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const rows=(await readSymbolCatalog(root)).rows;
 for(const [type,count,first,last] of [['SPECIFIC',6144,4001,5512],['PSEUDO',160,8701,8720],['CONTROL',4096,8001,8512]]) {
  const group=rows.filter(r=>r.type===type);assert.equal(group.length,count);
  assert.equal(group[0].key,'#'+first+'0');assert.equal(group.at(-1).key,'#'+last+'7');
  assert.ok(group.every(r=>r.readable&&!r.writable&&r.name===''&&r.usages.length===0));
 }
 assert.equal(rows.find(r=>r.key==='#40010').description,'Specific Input');
 assert.equal(rows.find(r=>r.key==='#50010').description,'Specific Output');
 assert.ok(!rows.some(r=>['#42570','#55130','#85130','#87210'].includes(r.key)));
 const {readSymbol,symbolWrite}=require('../src/symbol-values');
 for(const index of [4001,4256,5001,5512,8001,8512,8701,8720]) {
  const key='#'+index+'7',calls=[];
  assert.equal(await readSymbol({execute:async(op,args)=>{calls.push([op,args]);return 165;}},key),true);
  assert.deepEqual(calls,[['readIO',{index}]]);assert.throws(()=>symbolWrite(key,'1'),/lesbar/);
 }
 const ui=await fs.readFile(path.join(__dirname,'../resources/studio-engineering.js'),'utf8');
 for(const label of ['Specific IOs','Pseudo Inputs','Control Status'])assert.ok(ui.includes(label));
});

test('CIO bits share byte reads and local names survive catalog reload', async t => {
 const {symbolAddress,readSymbol}=require('../src/symbol-values');
 const {isSignal}=require('../src/symbol-map');
 assert.deepEqual(symbolAddress('#40017'),{key:'#40017',kind:'IO',index:4001,bit:7});
 for(const key of ['#40018','#40019','#4001','#400100']) {
  assert.throws(()=>symbolAddress(key));assert.equal(isSignal(key),false);
 }
 const cache=new Map(),calls=[],robot={execute:async(op,args)=>{calls.push([op,args]);return 165;}};
 for(let bit=0;bit<8;bit++)assert.equal(await readSymbol(robot,'#4001'+bit,undefined,undefined,cache),!!(165&(1<<bit)));
 assert.deepEqual(calls,[['readIO',{index:4001}]]);
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pid-io-bit-names-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 await require('../src/name-sync').setAlias(root,'#40010','Start',{allowLocalFallback:true});
 const catalog=await readSymbolCatalog(root),row=catalog.rows.find(r=>r.key==='#40010');
 assert.equal(row.name,'Start');assert.equal(row.type,'SPECIFIC');assert.equal(row.bit,0);assert.equal(row.address,'#40010');
 assert.deepEqual(catalog.warnings,[]);
 const schema=require('../schemas/inform-symbols.schema.json');
 assert.ok(new RegExp(schema.definitions.signalMap.propertyNames.pattern).test('#40010'));
 assert.ok(!new RegExp(schema.definitions.signalMap.propertyNames.pattern).test('#40018'));
});


test('IO display addresses preserve canonical signal keys and eight-bit channel boundaries', async t => {
 const { ioAddresses } = require('../src/studio-symbols');
 for (const [key, logical] of [['IN#(1)', '#00010'], ['IN#(8)', '#00017'], ['IN#(9)', '#00020'], ['IN#(4096)', '#05127'], ['OT#(2)', '#10011'], ['EXIN#(17)', '#20030'], ['EXOUT#(1024)', '#31287'], ['MREG#(10)', 'M010'], ['IG#(2)', '#00020 – #00027'], ['OG#(512)', '#15120 – #15127']]) {
   assert.deepEqual(ioAddresses(key), { sequentialAddress: key, logicalAddress: logical });
 }
 assert.deepEqual(ioAddresses('#40010'), { logicalAddress: '#40010', sequentialAddress: 'SIN#001' });
 assert.deepEqual(ioAddresses('#55127'), { logicalAddress: '#55127', sequentialAddress: 'SOUT#4096' });
 assert.equal(ioAddresses('#80010').logicalAddress, '#80010');
 assert.equal(ioAddresses('#80010').sequentialAddress, undefined);
 for (const key of ['B0', 'IO[2701]', 'IN#(0)', 'IN#(4097)', 'IG#(0)', 'OG#(513)', 'IGU#(1)']) assert.deepEqual(ioAddresses(key), {});
 const root = await fs.mkdtemp(path.join(os.tmpdir(), 'pid-io-display-')); t.after(() => fs.rm(root, { recursive: true, force: true }));
 await fs.writeFile(path.join(root, 'MAIN.JBI'), '//NAME MAIN\n//INST\nDOUT OT#(9) ON\nEND');
 const row = (await readSymbolCatalog(root)).rows.find(r => r.key === 'OT#(9)');
 assert.equal(row.address, 'OT#(9)'); assert.equal(row.sequentialAddress, 'OT#(9)'); assert.equal(row.logicalAddress, '#10020');
 assert.equal(row.usages[0].access, 'write'); assert.equal(row.readable, true); assert.equal(row.writable, false);
});
