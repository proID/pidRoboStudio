'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { demoFiles, createDemo } = require('../src/studio-demo');
const { parseJob, semanticDiff, inspectProject, dependencies, pathPreview } = require('../src/studio-analysis');
const { StudioService, hash } = require('../src/studio-service');
const { StudioStore, threeWay, exportArchive, importArchive, validateArchive, restoreArchiveBaselines } = require('../src/studio-store');
const { SignalTrace, readTrace, waitHelp } = require('../src/studio-trace');
const { template, searchHelp, importPreview, simulationBundle } = require('../src/studio-assistance');
const { StudioProject, localFiles } = require('../src/studio-project');
const { createEngineering } = require('../src/studio-engineering');
async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'pid-engineering-')); t.after(() => fs.rm(root, { recursive: true, force: true }));
  const project = await createDemo(path.join(root, 'demo')), remote = demoFiles();
  const service = new StudioService({ device: project.device(), root: project.folder(), storage: path.join(root, 'history') });
  const client = { list: async type => [...remote.keys()].filter(n => n.endsWith(type)), download: async name => Buffer.from(remote.get(name)) };
  return { root, project, remote, service, client, store: new StudioStore(service) };
}
test('semantic diff distinguishes metadata, speed, coordinates and unsafe frame deltas', () => {
  const before = demoFiles().get('PATH.JBI');
  assert.deepEqual(semanticDiff('PATH.JBI', before, Buffer.from(before.toString().replace('//INST', '//INST\r\n///COMM changed'))).categories, ['Metadaten']);
  assert.deepEqual(semanticDiff('PATH.JBI', before, Buffer.from(before.toString().replace('V=100.0', 'V=200.0'))).categories, ['Bewegungsparameter']);
  const changed = Buffer.from(before.toString().replace('100.000,100.000', '150.000,100.000'));
  assert.equal(semanticDiff('PATH.JBI', before, changed).positions[0].delta[0], 50);
  assert.equal(semanticDiff('PATH.JBI', before, Buffer.from(changed.toString().replace('///TOOL 1', '///TOOL 2'))).positions[0].delta, null);
  assert.equal(semanticDiff('X.PRM', Buffer.from('a'), Buffer.from('b')).complete, false);
  assert.equal(parseJob(before.toString().replace('100.000,100.000', ',100.000')).positions.length, 2);
  assert.equal(semanticDiff('PATH.JBI', before, Buffer.from(before.toString().replaceAll('\r\n', '\n'))).categories[0], 'Formatierung');
});
test('dependency closure handles recursion, absent and dynamic jobs; inspector maps TCP uses', async t => {
  const { project } = await fixture(t);
  const result = await dependencies(project.folder(), ['MAIN.JBI']); assert.deepEqual(result.added, ['PATH.JBI']);
  await fs.appendFile(path.join(project.folder(), 'PATH.JBI'), '\r\nCALL JOB:MAIN\r\nCALL JOB:MISSING\r\nCALL S000\r\n');
  const next = await dependencies(project.folder(), ['MAIN.JBI']); assert.equal(next.missing[0].target, 'MISSING'); assert.equal(next.unresolved.length, 1);
  const inspected = await inspectProject(project.folder()); assert.equal(inspected.positions.length, 3); assert.deepEqual(inspected.definitions[0].records[0].values, [0, 0, 100, 0, 0, 0]); assert.deepEqual(inspected.definitions[0].records[0].jobs, ['PATH']);
});
test('path preview never joins frames or infers pulse/relative/dynamic targets', () => {
  const text = demoFiles().get('PATH.JBI').toString(), plain = pathPreview(parseJob(text)); assert.equal(plain.segments.length, 1); assert.equal(plain.segments[0].points.length, 3);
  assert.equal(pathPreview(parseJob(text.replace('MOVJ', 'IMOV'))).omitted.length, 1);
  assert.equal(pathPreview(parseJob(text.replace('///RECTAN', '///PULSE'))).segments.length, 0);
  const dynamic = pathPreview(parseJob(text.replace('NOP', 'NOP\r\nSET P000 C00000'))); assert.equal(dynamic.dynamic, true); assert.ok(dynamic.segments.every(s => s.points.length === 1));
  const mixed = pathPreview(parseJob(text.replace('C00001=', '///TOOL 2\r\nC00001='))); assert.equal(mixed.segments.length, 2);
});
test('baseline detects three-way conflict/deletion and survives comparison cleanup', async t => {
  const { project, remote, service, client, store } = await fixture(t);
  const first = await service.compare(client, ['JBI']); await store.saveBaseline(first, 'Commissioned');
  await fs.appendFile(path.join(project.folder(), 'MAIN.JBI'), "'local\r\n"); remote.set('MAIN.JBI', Buffer.concat([remote.get('MAIN.JBI'), Buffer.from("'online\r\n")]));
  const next = await service.compare(client, ['JBI']); assert.equal(next.files.find(f => f.name === 'MAIN.JBI').baseline, 'conflict');
  await store.cleanup([first.id]); const base = await store.baseline(); assert.equal(base.label, 'Commissioned');
  assert.equal(hash(await fs.readFile(path.join(store.root, 'blobs', base.files['MAIN.JBI'] + '.bin'))), base.files['MAIN.JBI']);
  assert.equal(threeWay('a', null, 'a'), 'local-changed'); assert.equal(threeWay('a', 'a', null), 'online-changed'); assert.equal(threeWay('a', 'b', 'b'), 'same-change'); assert.equal(threeWay(undefined, 'a', 'b'), 'no-baseline');
  await assert.rejects(store.saveBaseline({ ...first, state: 'partial' }, 'Bad'), /vollständige/);
});
test('local restore hashes both source and target and preserves current bytes in backup', async t => {
  const { project, service, client, store } = await fixture(t), file = path.join(project.folder(), 'MAIN.JBI');
  const old = Buffer.from("'local draft"); await fs.writeFile(file, old);
  const download = await service.download(client, ['MAIN.JBI'], undefined, new Map([['MAIN.JBI', hash(old)]])), current = await fs.readFile(file);
  await assert.rejects(store.restoreLocal(download, ['MAIN.JBI'], new Map([['MAIN.JBI', 'wrong']])), /geändert/);
  const restored = await store.restoreLocal(download, ['MAIN.JBI'], new Map([['MAIN.JBI', hash(current)]])); assert.deepEqual(await fs.readFile(file), old); assert.deepEqual(await fs.readFile(restored.files[0].backup), current);
  await fs.appendFile(download.files[0].backup, 'tamper'); await assert.rejects(store.restoreLocal(download, ['MAIN.JBI'], new Map([['MAIN.JBI', hash(old)]])), /Prüfsumme/);
});
test('project archives roundtrip hashes and defaults, reject corruption, traversal and existing target', async t => {
  const { root, project } = await fixture(t), archive = path.join(root, 'stand.pidarchive'); await exportArchive(project, archive);
  const destination = path.join(root, 'import'); await importArchive(archive, destination);
  const restored = new StudioProject(); await restored.open(destination); assert.deepEqual(restored.data, project.data);
  for (const [name, file] of await localFiles(project.folder())) assert.equal(hash(await fs.readFile((await localFiles(restored.folder())).get(name))), hash(await fs.readFile(file)));
  await assert.rejects(importArchive(archive, destination), /exist/i); await assert.rejects(exportArchive(project, path.join(root, 'dirty.pidarchive'), () => true), /Ungespeicherte/);
  for (const file of [{ path: '../escape', bytes: '', hash: hash(Buffer.alloc(0)) }, { path: 'C:/escape', bytes: '', hash: hash(Buffer.alloc(0)) }, { path: 'a', bytes: 'YQ==', hash: 'wrong' }]) assert.throws(() => validateArchive({ format: 'pidRoboStudio', version: 1, files: [file] }));
});
test('project archives export and import a large binary document without a stack overflow', async t => {
  const { root, project } = await fixture(t);
  const bytes = Buffer.alloc(8 * 1024 * 1024);
  for (let index = 0; index < bytes.length; index++) bytes[index] = index % 256;
  const relative = path.join(path.relative(project.root, project.documentationFolder()), 'large-manual.pdf');
  await fs.writeFile(path.join(project.root, relative), bytes);
  const archive = path.join(root, 'large.pidarchive'), destination = path.join(root, 'restored-large');
  await exportArchive(project, archive);
  await importArchive(archive, destination);
  assert.deepEqual(await fs.readFile(path.join(destination, relative)), bytes);
});

test('archive base64 validation accepts all padding forms and rejects malformed encodings', () => {
  const manifest = Buffer.from(JSON.stringify({ version: 1, name: 'Archive', devices: [] }));
  const validate = bytes => validateArchive({ format: 'pidRoboStudio', version: 1, files: [
    { path: 'proinform.project.json', bytes: manifest.toString('base64'), hash: hash(manifest) },
    { path: 'Doku/data.bin', bytes, hash: hash(Buffer.from(typeof bytes === 'string' ? bytes : '', 'base64')) }
  ] });
  for (const bytes of ['', 'YQ==', 'YWI=', 'YWJj', 'AA+/', 'YWJjZA==']) assert.doesNotThrow(() => validate(bytes), bytes);
  for (const bytes of [undefined, null, 42, {}, 'A', 'YQ', 'YWI', 'YQ=', 'YWJj=', 'YQ===', '====', 'AA=A', 'Y=Q=', 'YQ==AAAA', '-w==', '_w==', 'YW Jj', 'YWJj\n', 'YWJj\r\n', 'YWJj!', 'YWJj\u0000']) {
    assert.throws(() => validate(bytes), /Ungültige Archivdaten/, JSON.stringify(bytes));
  }
  const largeInvalid = Buffer.alloc(8 * 1024 * 1024).toString('base64').slice(0, -4) + 'AAA!';
  assert.throws(() => validate(largeInvalid), /Ungültige Archivdaten/);
});
test('trace preserves changes and gaps and refuses invalid replay values', async t => {
  const { root, project } = await fixture(t), trace = new SignalTrace(path.join(root, 'traces'), project.device()); await trace.start(['IN#(1)']);
  const sample = (time, value) => ({ at: new Date(time).toISOString(), quality: 'good', values: [{ key: 'IN#(1)', value, quality: 'good' }] });
  await trace.add(sample(100000, false)); await trace.add(sample(101000, true)); await trace.add(sample(110000, false)); trace.stop();
  const result = await readTrace(trace.file); assert.equal(result.samples.length, 3); assert.equal(result.samples[1].edges.length, 1); assert.equal(result.samples[2].gap, true); assert.equal(result.samples[2].edges.length, 0);
  assert.equal(waitHelp(parseJob(demoFiles().get('MAIN.JBI').toString()), [])[0].values[0].quality, 'unknown');
  await fs.appendFile(trace.file, JSON.stringify({ ...sample(111000, true), values: [{ key: 'I1', quality: 'good', value: 1 }] }) + '\n'); await assert.rejects(readTrace(trace.file), /Tracewert/);
});
test('project import, templates, local help and simulator export remain offline and reproducible', async t => {
  const { project, root } = await fixture(t); const preview = await importPreview(project.folder()); assert.equal(preview.jobs.length, 3); assert.equal(preview.duplicates.length, 0);
  assert.ok((await searchHelp(project.folder(), 'synthetische')).some(r => r.title === 'demo.md'));
  assert.match(template('handshake', 'SAFE', { input: 9, output: 10 }), /WAIT IN#\(9\)=ON/); assert.throws(() => template('handshake', '../bad')); assert.throws(() => template('handshake', 'GOOD', { input: 0 }));
  const exported = await simulationBundle(project.folder(), path.join(root, 'simulation')); assert.equal(exported.files.length, 4); assert.equal(exported.files.find(f => f.name === 'MAIN.JBI').sha256, hash(demoFiles().get('MAIN.JBI')));
});
test('late monitor samples cannot restore values after pause/device changes; failures erase stale values', async t => {
  const { project, service } = await fixture(t); let resolve, fail = false;
  const engine = createEngineering({ project, vscode: { window: {} }, service: () => service, session: () => ({ connected: true, run: async (_, task) => task({}, undefined) }), dirty: () => false, publish: () => {}, busy: () => true, requireOnline: () => {}, monitorFactory: () => ({ sample: () => fail ? Promise.reject(new Error('network down')) : new Promise(r => { resolve = r; }) }) }); t.after(() => engine.dispose());
  const sample = { at: new Date().toISOString(), finished: new Date().toISOString(), quality: 'good', values: [{ key: 'B9', value: 1, quality: 'good' }] };
  const late = engine.handle({ action: 'monitorRead' }, project.device()); engine.pause(); resolve(sample); await late;
  assert.equal(engine.view(project.device()).sample.quality, 'unknown'); assert.deepEqual(engine.view(project.device()).sample.values, []);
  const next = engine.handle({ action: 'monitorRead' }, project.device()); resolve(sample); await next; assert.equal(engine.view(project.device()).sample.values[0].name, 'Demo counter');
  fail = true; await engine.handle({ action: 'monitorRead' }, project.device()); assert.equal(engine.view(project.device()).sample.quality, 'unknown'); assert.deepEqual(engine.view(project.device()).sample.values, []);
});
test('old project manifests migrate in memory to read-only monitoring defaults', () => {
  const { validateProject } = require('../src/studio-project');
  const data = validateProject({ version: 1, name: 'Old', devices: [{ id: 'old', name: 'Old', host: '127.0.0.1', profile: 'yrc1000micro', folder: 'robots/old' }] });
  assert.equal(data.devices[0].monitorPort, 10040); assert.deepEqual(data.devices[0].watches, []); assert.equal(data.devices[0].readOnly, true);
  assert.throws(() => validateProject({ ...data, version: 2 }), /Ungültiges/);
});
test('archives preserve baseline blobs and restore three-way context at a new project location', async t => {
  const { root, project, store, service, client } = await fixture(t);
  await store.saveBaseline(await service.compare(client, ['JBI']), 'Portable baseline');
  const file = path.join(root, 'baseline.pidarchive'); await exportArchive(project, file, undefined, () => store);
  await importArchive(file, path.join(root, 'restored')); const restored = new StudioProject(); await restored.open(path.join(root, 'restored'));
  const restoredService = new StudioService({ device: restored.device(), root: restored.folder(), storage: path.join(root, 'restored-history') }), restoredStore = new StudioStore(restoredService);
  await restoreArchiveBaselines(restored, () => restoredStore); const compared = await restoredService.compare(client, ['JBI']); assert.ok(compared.files.every(f => f.baseline === 'unchanged')); assert.equal(compared.baseline.label, 'Portable baseline');
});


test('watch writes validate the entire batch and preserve supported address boundaries', () => {
  const {prepareWatchWrites,writableWatches}=require('../src/watch-write');
  assert.deepEqual(writableWatches(['B1','IN#(1)','OT#(1)','IO[2701]','IO[1001]','MREG#(559)','MREG#(560)']),['B1','IO[2701]','MREG#(559)']);
  const prepare=entries=>prepareWatchWrites(entries,['B1','I2','R3','S4']);
  assert.equal(prepare([{key:'R3',value:'1,25'}])[0].args.value,1.25);
  assert.equal(prepare([{key:'S4',value:''}])[0].args.value,'');
  for(const entries of [[],[{key:'B1',value:'256'}],[{key:'I2',value:'1.2'}],[{key:'R3',value:'Infinity'}],[{key:'B1',value:' '}],[{key:'B9',value:'1'}],[{key:'B1',value:'1'},{key:'B1',value:'2'}]])assert.throws(()=>prepare(entries));
});

async function writeFixture(t) {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'pid-watch-write-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const device={id:'r',name:'Mock',host:'127.0.0.1',readOnly:false,watches:['B1','I2'],profile:'yrc1000micro'};
  const project={activeId:'r',device:()=>device,folder:()=>root};
  const calls=[],values=new Map([[1,0],[2,0]]);let confirm=()=> 'Schreiben', input=()=>undefined;
  const robot={execute:async(operation,args,options)=>{calls.push({operation,args,options});if(operation.startsWith('write')){values.set(args.index,args.value);return {acknowledged:true};}return values.get(args.index);}};
  const engine=createEngineering({project,vscode:{window:{showWarningMessage:async()=>confirm(),showInputBox:async options=>input(options)}},service:()=>({storage:root}),session:()=>({connected:true,run:async(_,fn)=>fn({},new AbortController().signal)}),publish(){},requireOnline(){},poller:{add:()=>()=>{}},robotFactory:()=>robot,monitorFactory:()=>({sample:async()=>({quality:'good',values:[],finished:new Date().toISOString()})})});
  t.after(()=>engine.dispose());
  return {root,device,project,calls,values,robot,engine,setConfirm:fn=>{confirm=fn;},setInput:fn=>{input=fn;},write:entries=>engine.handle({action:'writeWatches',entries},device)};
}
test('watch writes back up, write once, verify each value and record results',async t=>{
  const f=await writeFixture(t);await f.write([{key:'B1',value:'42'},{key:'I2',value:'-7'}]);
  assert.deepEqual(f.calls.map(c=>c.operation),['readB','writeB','readB','readI','writeI','readI']);
  assert.ok(f.calls.filter(c=>c.operation.startsWith('write')).every(c=>c.options.allowWrite));
  const [name]=await fs.readdir(path.join(f.root,'control'));const record=JSON.parse(await fs.readFile(path.join(f.root,'control',name)));
  assert.ok(record.entries.every(e=>e.state==='verified'&&e.before===0));assert.match(f.engine.view(f.device).writeResult,/2 Watchwert/);
});
test('watch writes reject read-only, invalid batches, cancellation and changed device before sending',async t=>{
  const f=await writeFixture(t),entries=[{key:'B1',value:'1'}];
  f.device.readOnly=true;await assert.rejects(f.write(entries),/lesend/);f.device.readOnly=false;
  await assert.rejects(f.write([...entries,{key:'I2',value:'invalid'}]));
  f.setConfirm(()=>undefined);await f.write(entries);
  f.setConfirm(()=>{f.project.device=()=>({...f.device});return 'Schreiben';});await assert.rejects(f.write(entries),/Geräteauswahl/);
  assert.equal(f.calls.length,0);
});
test('watch batch stops after uncertain acknowledgement or verification mismatch without retry',async t=>{
  for(const uncertain of [true,false]){
    const f=await writeFixture(t),original=f.robot.execute;
    f.robot.execute=async(op,args,options)=>{if(op==='writeB'){f.calls.push({operation:op});if(uncertain)throw Object.assign(new Error('timeout'),{uncertain:true});return {acknowledged:true};}return original(op,args,options);};
    await assert.rejects(f.write([{key:'B1',value:'8'},{key:'I2',value:'9'}]),/0\/2 verifiziert/);
    assert.equal(f.calls.filter(c=>c.operation==='writeB').length,1);assert.ok(!f.calls.some(c=>c.operation==='writeI'));
    const [name]=await fs.readdir(path.join(f.root,'control'));const record=JSON.parse(await fs.readFile(path.join(f.root,'control',name)));
    assert.equal(record.entries[0].state,uncertain?'uncertain':'unverified');assert.equal(record.entries[1].state,'pending');
  }
});

test('catalog writes cover scalar, string, position and network input values without changing watches',async t=>{
 const cases=[['B99','42',0,42],['S3','', 'old',''],['IO[2701]','255',0,255],['P0',JSON.stringify({type:16,figure:0,tool:0,user:0,extended:0,axes:[1,2,3,4,5,6,0,0]}),{type:16,figure:0,tool:0,user:0,extended:0,axes:[0,0,0,0,0,0,0,0]},undefined]];
 for(const [key,raw,before,expected] of cases){
  const f=await writeFixture(t),{symbolAddress}=require('../src/symbol-values');f.values.set(symbolAddress(key).index,before);
  const tab=key.startsWith('IO')?'ios':'variables';
  if(tab === 'variables') f.setConfirm(()=>{assert.fail('Variable writes must not open a confirmation popup');});
  assert.equal(await f.engine.handle({action:'writeSymbolValue',key,value:raw,tab},f.device),tab);
  assert.equal(f.calls.length,3);assert.ok(f.calls[1].operation.startsWith('write'));assert.equal(f.calls[1].options.allowWrite,true);
  assert.deepEqual(f.engine.view(f.device).symbolValues[key].value,expected===undefined?JSON.parse(raw):expected);
  assert.deepEqual(f.device.watches,['B1','I2']);
  const [name]=await fs.readdir(path.join(f.root,'control'));const record=JSON.parse(await fs.readFile(path.join(f.root,'control',name)));
  assert.deepEqual(record.entries[0].before,before);assert.equal(record.entries[0].state,'verified');
 }
});
test('catalog editing reads current value, validates input and writes without confirmation',async t=>{
 const f=await writeFixture(t);f.values.set(99,7);
 f.setConfirm(()=>{assert.fail('Variable editing must not open a confirmation popup');});
 f.setInput(options=>{assert.equal(options.value,'7');assert.match(options.validateInput('256'),/Ganzzahl/);assert.equal(options.validateInput('8'),undefined);return '8';});
 await f.engine.handle({action:'editSymbolValue',key:'B99',tab:'variables'},f.device);
 assert.deepEqual(f.calls.map(c=>c.operation),['readB','readB','writeB','readB']);
 assert.equal(f.engine.view(f.device).symbolValues.B99.value,8);
 f.engine.pause();assert.deepEqual(f.engine.view(f.device).symbolValues,{});
});

test('renewing the visible catalog subscription does not cancel an open value editor',async t=>{
 const f=await writeFixture(t);f.values.set(99,7);
 await f.engine.handle({action:'readSymbols',tab:'variables'},f.device);
 f.engine.setCatalogVisible(f.device,true,'variables');
 assert.equal(f.engine.setVisibleSymbols(f.device,{keys:['B99'],tab:'variables'}),true);
 f.setInput(()=>{
  assert.equal(f.engine.setVisibleSymbols(f.device,{keys:['B99'],tab:'variables'}),true);
  return '8';
 });
 await f.engine.handle({action:'editSymbolValue',key:'B99',tab:'variables'},f.device);
 assert.equal(f.values.get(99),8);
 assert.equal(f.calls.filter(call=>call.operation==='writeB').length,1);
});
test('catalog rejects read-only, unsupported writes, invalid values, cancelled and stale requests',async t=>{
 const f=await writeFixture(t),write=(key,value='1')=>f.engine.handle({action:'writeSymbolValue',key,value,tab:'variables'},f.device);
 f.device.readOnly=true;await assert.rejects(write('B99'),/lesend/);f.device.readOnly=false;
 for(const key of ['IN#(1)','OT#(1)','IO[2700]','IO[2957]','MREG#(560)'])await assert.rejects(write(key),/freigegeben/);
 await assert.rejects(write('B99','256'),/Ganzzahl/);await assert.rejects(write('P0','{}'));
 f.setConfirm(()=>undefined);await write('IO[2701]');assert.equal(f.calls.length,0);
 f.setConfirm(()=>{f.engine.pause();return 'Schreiben';});await assert.rejects(write('IO[2701]'),/abgebrochen/);assert.equal(f.calls.length,0);
 f.project.device=()=>({...f.device});await assert.rejects(write('B99'),/Geräteauswahl/);assert.equal(f.calls.length,0);
});
test('catalog clears displayed values on uncertain writes and does not retry',async t=>{
 const f=await writeFixture(t);f.values.set(99,1);
 await f.engine.handle({action:'readSymbolValue',key:'B99',tab:'variables'},f.device);
 const original=f.robot.execute;f.robot.execute=async(op,args,options)=>{if(op==='writeB'){f.calls.push({operation:op});throw Object.assign(new Error('timeout'),{uncertain:true});}return original(op,args,options);};
 await assert.rejects(f.engine.handle({action:'writeSymbolValue',key:'B99',value:'2',tab:'variables'},f.device),/0\/1 verifiziert/);
 assert.equal(f.engine.view(f.device).symbolValues.B99,undefined);assert.equal(f.calls.filter(c=>c.operation==='writeB').length,1);
});
test('signal reads map bits and groups while preserving read-only boundaries',async()=>{
 const {symbolCapabilities,symbolWrite,readSymbol}=require('../src/symbol-values');
 const calls=[],robot={execute:async(op,args)=>{calls.push({op,args});return 2;}};
 assert.equal(await readSymbol(robot,'IN#(2)'),true);assert.deepEqual(calls[0],{op:'readIO',args:{index:1}});
 assert.equal(await readSymbol(robot,'OG#(2)'),2);assert.equal(calls[1].args.index,1002);
 assert.equal(symbolCapabilities('OT#(1)').writable,false);assert.equal(symbolCapabilities('MREG#(559)').writable,true);assert.equal(symbolCapabilities('MREG#(560)').writable,false);
 assert.throws(()=>symbolWrite('OT#(1)','1'),/lesbar/);assert.throws(()=>symbolWrite('IO[2957]','1'),/Bereich/);
 assert.equal(symbolCapabilities('EXIN#(1)').readable,false);
});

test('viewer loads the whole robot-local job and refreshes changed files without cross-robot fallback',async t=>{
 const {readViewerJob}=require('../src/viewer-job');const {root,project,service}=await fixture(t);
 const text="/JOB\r\n//NAME MAIN\r\n//INST\r\nNOP\r\n'Comment\r\n\r\nSET I000 42\r\nEND\r\n";
 const file=(await localFiles(project.folder())).get('MAIN.JBI');await fs.writeFile(file,text);
 const first=await readViewerJob(project.folder(),'MAIN');assert.equal(first.text,text);assert.deepEqual(first.instructions,[{line:4,controllerLine:1},{line:5,controllerLine:2},{line:7,controllerLine:3},{line:8,controllerLine:4}]);
 assert.equal(await readViewerJob(project.folder(),'MAIN',first),first);
 await fs.writeFile(file,text.replace('42','123'));assert.match((await readViewerJob(project.folder(),'MAIN',first)).text,/123/);
 const other=path.join(root,'other');await fs.mkdir(other);assert.match((await readViewerJob(other,'MAIN',first)).error,/nicht vorhanden/);
 assert.equal((await readViewerJob(project.folder(),'../MAIN')).text,undefined);
 const engine=createEngineering({project,vscode:{window:{}},service:()=>service,session:()=>({connected:true,run:async(_,task)=>task({})}),publish(){},busy:()=>true,requireOnline(){},monitorFactory:()=>({sample:async()=>({quality:'good',at:new Date().toISOString(),values:[],job:{name:'MAIN',line:1,step:2}})})});t.after(()=>engine.dispose());
 await engine.handle({action:'monitorRead'},project.device());assert.match(engine.view(project.device()).activeJob.text,/123/);
});

test('controller numbering includes comment rows without treating them as executable instructions',async()=>{
 const {viewerProgramLines,viewerJobText}=await import('../frontend/viewer-job-status.mjs');
 const text="/JOB\n//NAME COMMENTS\n//INST\n///ATTR SC,RW\nNOP\n'Comment\n'\nCOMM SET I000 5\n*LABEL\nSET I000 1 'Inline comment\nEND\n";
 const parsed=parseJob(text,'COMMENTS.JBI');
 assert.deepEqual(parsed.controllerLines,Array.from({length:7},(_,i)=>({line:i+5,controllerLine:i+1})));
 assert.equal(parsed.instructions.find(item=>item.text.startsWith('SET I000')).controllerLine,6);
 assert.equal(parsed.instructions.some(item=>item.text.startsWith("'")),false);
 const source={name:'COMMENTS',text,instructions:parsed.controllerLines},rows=viewerProgramLines(source);
 assert.equal(rows[1].controllerLine,2);assert.equal(rows[2].controllerLine,3);
 const state={connection:{state:'online'},engineering:{activeJob:source,sample:{quality:'good',at:new Date().toISOString(),job:{name:'COMMENTS',line:2}}}};
 assert.equal(viewerJobText(state).activeLine,6);
 state.engineering.sample.job.line=6;assert.equal(viewerJobText(state).activeLine,10);
});
