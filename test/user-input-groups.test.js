'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { parseUserInputGroups, parseUserOutputGroups } = require('../src/user-input-groups');
const { readSymbolCatalog } = require('../src/studio-symbols');
const { readSymbol, symbolCapabilities, symbolWrite } = require('../src/symbol-values');
const { formatUserGroupValue } = require('../resources/studio-engineering');
const definition = (start, length, number = 1, name = 'Test') => `//USRGRPIN ${number}\r\n///NAME ${name}\r\n${start},${length},0\r\n`;
const group = (start, length) => parseUserInputGroups(definition(start, length)).groups[0];
const outputDefinition = (...args) => definition(...args).replace('USRGRPIN', 'USRGRPOUT');
const outputGroup = (start, length) => parseUserOutputGroups(outputDefinition(start, length)).groups[0];

test('output groups decode output bytes including unaligned 32-bit ranges and boundary signals', async () => {
  for (const [start,length,bytes,expected] of [[1,1,[1],1],[7,10,[64,85],341],[369,32,[239,190,173,222],3735928559],[2,32,[255,255,255,255,255],4294967295],[4096,1,[128],1]]) {
    const calls=[],first=1001+Math.floor((start-1)/8),g=outputGroup(start,length);
    const value=await readSymbol({execute:async(op,args,options)=>{assert.equal(op,'readIO');assert.equal(options.allowWrite,undefined);calls.push(args.index);return bytes[args.index-first];}},g.key,undefined,g);
    assert.equal(value,expected);assert.deepEqual(calls,bytes.map((_,i)=>first+i));
    assert.deepEqual(symbolCapabilities(g.key,g),{readable:true,writable:false,reason:'Über HSES nur lesbar'});
    assert.throws(()=>symbolWrite(g.key,'0'));
  }
  const cache=new Map(),calls=[],robot={execute:async(_,args)=>{calls.push(args.index);return 255;}};
  await readSymbol(robot,'OT#(8)',undefined,undefined,cache);
  assert.equal(await readSymbol(robot,'OGU#(1)',undefined,outputGroup(7,10),cache),1023);
  await readSymbol(robot,'IGU#(1)',undefined,group(7,10),cache);
  assert.deepEqual(calls,[1001,1002,1,2]);
});

test('output group definitions fail closed and never accept input definitions', async () => {
  for (const text of [outputDefinition(0,8),outputDefinition(4090,8),outputDefinition(1,33),outputDefinition(1,0),outputDefinition(1,8,65),outputDefinition(1,8)+outputDefinition(9,8),'//USRGRPOUT 1\n///NAME Missing']) {
    const parsed=parseUserOutputGroups(text),g=parsed.groups[0];
    assert.ok(parsed.warnings.length);assert.equal(symbolCapabilities(g.key,g).readable,false);
    await assert.rejects(readSymbol({execute:()=>assert.fail('Invalid output group queried')},g.key,undefined,g));
  }
  assert.equal(parseUserOutputGroups(definition(1,8)).groups.length,0);
  assert.match(symbolCapabilities('OGU#(1)',group(1,8)).reason,/USRGRPOUT.DAT fehlt/);
  assert.match(symbolCapabilities('OGU#(1)',outputGroup(0,0)).reason,/nicht konfiguriert/);
  await assert.rejects(readSymbol({execute:async()=>256},'OGU#(1)',undefined,outputGroup(1,8)),/Ausgangsbyte/);
});

test('catalog keeps input and output definitions, aliases and usages separate', async t => {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'pid-output-groups-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  await fs.mkdir(path.join(root,'DAT'));
  await fs.writeFile(path.join(root,'DAT','USRGRPIN.DAT'),definition(1,8,1,'Input'));
  await fs.writeFile(path.join(root,'DAT','USRGRPOUT.DAT'),outputDefinition(369,32,1,'Output')+outputDefinition(0,0,2,''));
  await fs.writeFile(path.join(root,'MAIN.JBI'),'//NAME MAIN\n//INST\nDOUT OGU#(1) D000\nDOUT OGU#(3) D001\nEND');
  await fs.writeFile(path.join(root,'.inform-symbols.json'),JSON.stringify({signals:{'OGU#(1)':{name:'Sollposition',description:'Output'}}}));
  const rows=new Map((await readSymbolCatalog(root)).rows.map(row=>[row.key,row]));
  assert.equal(rows.get('IGU#(1)').userGroup.start,1);
  const output=rows.get('OGU#(1)');assert.equal(output.name,'Sollposition');assert.equal(output.userGroup.start,369);assert.equal(output.userGroup.length,32);
  assert.equal(output.usages.length,1);assert.equal(output.readable,true);assert.equal(output.writable,false);
  assert.equal(rows.get('OGU#(2)').readable,false);assert.match(rows.get('OGU#(3)').reason,/USRGRPOUT.DAT fehlt/);
});

test('user group display selects signed DInt or unsigned DWord without changing the raw bits', () => {
  for (const [raw, signed] of [[0,0],[1,1],[1023,1023],[65535,65535],[2147483647,2147483647],[2147483648,-2147483648],[4294967295,-1]]) {
    assert.equal(formatUserGroupValue(raw, 'dword'), String(raw));
    assert.equal(formatUserGroupValue(raw, 'dint'), String(signed));
    assert.equal(formatUserGroupValue(raw), String(raw));
  }
  for (const bad of [undefined,null,NaN,Infinity,-1,4294967296,1.5,'4294967295']) assert.equal(formatUserGroupValue(bad, 'dint'), 'Unbekannt');
});

test('USRGRPIN preserves numbered slots, names, configuration and empty groups', () => {
  const result = parseUserInputGroups('\uFEFF' + definition(369, 32, 1, 'X Achse') + definition(0, 0, 2, '') + definition(4096, 1, 64));
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(result.groups.map(g => [g.key, g.start, g.length, g.configured]), [['IGU#(1)',369,32,true],['IGU#(2)',0,0,false],['IGU#(64)',4096,1,true]]);
  assert.equal(result.groups[0].name, 'X Achse');
  assert.equal(result.groups[0].extra, 0);
  assert.equal(symbolCapabilities('IGU#(2)', result.groups[1]).readable, false);
  assert.match(symbolCapabilities('IGU#(1)').reason, /USRGRPIN.DAT fehlt/);
});

test('malformed, duplicate, missing and out-of-range definitions cannot produce live values', async () => {
  for (const text of [definition(0,8),definition(4090,8),definition(1,33),definition(1,0),definition(1,8,0),definition(1,8,65), '//USRGRPIN 1\n///NAME Missing', definition(1,8)+'wrong', definition(1,8)+definition(9,8), definition(1,8)+'1,8,0']) {
    const result = parseUserInputGroups(text), item = result.groups[0];
    assert.ok(result.warnings.length, text);
    assert.equal(symbolCapabilities(item.key, item).readable, false, text);
    await assert.rejects(readSymbol({execute:()=>assert.fail('Invalid group queried')}, item.key, undefined, item));
  }
  assert.ok(parseUserInputGroups('').warnings.length);
});

test('raw input groups decode arbitrary offsets, byte boundaries and unsigned 32-bit values', async () => {
  for (const [start,length,bytes,expected] of [
    [1,1,[1],1], [8,1,[128],1], [7,10,[64,85],341],
    [369,32,[239,190,173,222],3735928559], [2,32,[255,255,255,255,255],4294967295],
    [4096,1,[128],1], [1,32,[0,0,0,128],2147483648], [3,4,[255],15]
  ]) {
    const calls = [], first = Math.floor((start-1)/8)+1;
    const robot = {execute:async (op,args,options) => { calls.push(args.index); assert.equal(op,'readIO'); assert.equal(options.allowWrite,undefined); return bytes[args.index-first]; }};
    assert.equal(await readSymbol(robot,'IGU#(1)',undefined,group(start,length)), expected);
    assert.deepEqual(calls,bytes.map((_,i)=>first+i));
  }
});

test('groups share current-cycle bytes with individual bits, fail closed and remain read-only', async () => {
  const calls = [], cache = new Map(), robot = {execute:async (op,args) => { calls.push(args.index); return 255; }};
  assert.equal(await readSymbol(robot,'IN#(8)',undefined,undefined,cache),true);
  assert.equal(await readSymbol(robot,'IGU#(1)',undefined,group(7,10),cache),1023);
  assert.deepEqual(calls,[1,2]);
  assert.deepEqual(symbolCapabilities('IGU#(1)',group(7,10)),{readable:true,writable:false,reason:'Über HSES nur lesbar'});
  assert.throws(()=>symbolWrite('IGU#(1)','0'));
  for (const bad of [undefined,NaN,-1,256]) await assert.rejects(readSymbol({execute:async()=>bad},'IGU#(1)',undefined,group(1,1)),/Eingangsbyte/);
  await assert.rejects(readSymbol({execute:async (_,args)=>{if(args.index===2)throw Error('timeout');return 255;}},'IGU#(1)',undefined,group(7,10)),/timeout/);
  const controller=new AbortController(); let requests=0;
  await assert.rejects(readSymbol({execute:async()=>{requests++;controller.abort();return 255;}},'IGU#(1)',controller.signal,group(1,32)),/abgebrochen/);
  assert.equal(requests,1);
});

test('catalog loads device-local definitions, merges aliases and usages, and exposes undefined groups without reading them', async t => {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'pid-user-groups-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  await fs.mkdir(path.join(root,'DAT'));
  await fs.writeFile(path.join(root,'DAT','USRGRPIN.DAT'),definition(369,32,1,'X')+definition(0,0,2,''));
  await fs.writeFile(path.join(root,'MAIN.JBI'),'//NAME MAIN\n//INST\nDIN D000 IGU#(1)\nDIN D001 IGU#(3)\nEND');
  await fs.writeFile(path.join(root,'.inform-symbols.json'),JSON.stringify({signals:{'IGU#(1)':{name:'X Position',description:'Position der Achse'}}}));
  const rows=new Map((await readSymbolCatalog(root)).rows.map(row=>[row.key,row]));
  const first=rows.get('IGU#(1)');
  assert.equal(first.name,'X Position');assert.equal(first.description,'Position der Achse');
  assert.equal(first.userGroup.start,369);assert.equal(first.userGroup.length,32);
  assert.equal(first.usages.length,1);assert.equal(first.readable,true);assert.equal(first.writable,false);
  assert.equal(rows.get('IGU#(2)').readable,false);assert.match(rows.get('IGU#(3)').reason,/fehlt/);
  await fs.unlink(path.join(root,'DAT','USRGRPIN.DAT'));
  const missing=(await readSymbolCatalog(root)).rows.find(row=>row.key==='IGU#(1)');
  assert.equal(missing.readable,false);assert.equal(missing.userGroup,undefined);
});

test('manual group reads refresh metadata and discard replies after definitions change', async t => {
  const { createEngineering } = require('../src/studio-engineering');
  const { LivePoller } = require('../src/studio-polling');
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'pid-user-group-read-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const file=path.join(root,'USRGRPIN.DAT'),device={id:'groups',readOnly:false,profile:'yrc1000micro'};
  const project={root,device:()=>device,folder:()=>root},poller=new LivePoller({autoStart:false});t.after(()=>poller.dispose());
  let release,slow=false;const calls=[];
  const engine=createEngineering({project,vscode:{window:{}},service:()=>({storage:root}),session:()=>({connected:true,run:async(_,fn)=>fn({},new AbortController().signal)}),requireOnline(){},publish(){},poller,monitorFactory:()=>({}),robotFactory:()=>({execute:async(op,args)=>{calls.push([op,args.index]);return slow?new Promise(resolve=>{release=resolve;}):255;}})});
  t.after(()=>engine.dispose());
  await fs.writeFile(file,definition(2,32));
  engine.setCatalogVisible(device,true,'ios');
  slow=true;
  const initialRead=engine.handle({action:'readSymbolValue',key:'IGU#(1)',tab:'ios'},device);
  while(!release)await new Promise(resolve=>setImmediate(resolve));
  assert.equal(engine.setVisibleSymbols(device,{keys:['IGU#(1)'],tab:'ios'}),true);
  slow=false;release(255);release=undefined;await initialRead;
  assert.equal(engine.view(device).symbolValues['IGU#(1)'].value,4294967295);
  assert.equal(engine.view(device).symbols.rows.find(row=>row.key==='IGU#(1)').userGroup.length,32);
  await assert.rejects(engine.handle({action:'writeSymbolValue',key:'IGU#(1)',value:'0',tab:'ios'},device),/Schreiben freigegeben/);
  await fs.writeFile(file,definition(17,8));
  await engine.handle({action:'readSymbolValue',key:'IGU#(1)',tab:'ios'},device);
  assert.equal(engine.view(device).symbols.rows.find(row=>row.key==='IGU#(1)').userGroup.start,17);
  assert.deepEqual(calls.at(-1),['readIO',3]);
  slow=true;const pending=engine.handle({action:'readSymbolValue',key:'IGU#(1)',tab:'ios'},device);
  while(!release)await new Promise(resolve=>setImmediate(resolve));
  const rejection=assert.rejects(pending,/Definition geändert/);
  await fs.writeFile(file,definition(25,8));await engine.handle({action:'readSymbols',tab:'ios'},device);
  release(255);await rejection;
  assert.equal(engine.view(device).symbolValues['IGU#(1)'],undefined);
  slow=false;
  for (const replacement of [definition(0,0),definition(1,33),'']) {
    await fs.writeFile(file,definition(1,8));
    await engine.handle({action:'readSymbolValue',key:'IGU#(1)',tab:'ios'},device);
    engine.setVisibleSymbols(device,{keys:['IGU#(1)'],tab:'ios'});
    await fs.writeFile(file,replacement);
    const before=calls.length;
    await assert.rejects(engine.handle({action:'readSymbolValue',key:'IGU#(1)',tab:'ios'},device));
    assert.equal(engine.view(device).symbolValues['IGU#(1)'],undefined);
    assert.equal(engine.view(device).symbolPolling.count,0);
    assert.notEqual(engine.view(device).symbols.rows.find(row=>row.key==='IGU#(1)')?.readable,true);
    await poller.tick();assert.equal(calls.length,before);
  }
});
