'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { prepareRewire, applyRewire, rewriteJob, pair, moveNames } = require('../src/rewire');
const { StudioProject } = require('../src/studio-project');
const { parseNameFile, decodeNameFile } = require('../src/name-file-import');
const { encodeNameFile } = require('../src/name-file-export');
const { createRewireUi } = require('../src/rewire-ui');
const job = code => '/JOB\r\n//NAME B001\r\n//POS\r\nP00001=1,2,3\r\n//INST\r\n///COMM B001\r\nNOP\r\n' + code + '\r\nEND\r\n';
const names = '/VARNAME\r\n///B\r\n0001 1,0,Source\r\n0002 1,0,\r\n0003 1,0,Other\r\n';

test('COMM instructions preserve inactive variables and signals during rewiring', () => {
  for (const [from, to, text] of [['B1', 'B2', 'COMM SET B001 1'], ['OT#(1)', 'OT#(2)', 'COMM DOUT OT#(1) ON']]) {
    const original = job(text);
    assert.equal(rewriteJob(original, pair(from, to).from, pair(from, to).to).text, original);
  }
});
async function fixture(t) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'pid-rewire-')); t.after(() => fs.rm(base, { recursive: true, force: true }));
  const project = new StudioProject(); await project.create(base, 'Rewire test');
  for (const id of ['r1', 'r2']) await project.saveDevice({ id, name: id, host: '127.0.0.1', profile: 'yrc1000micro', folder: id, readOnly: true, watches: ['B1'] });
  project.select('r1'); const root = project.folder();
  await fs.writeFile(path.join(root, 'VARNAME.DAT'), names);
  await fs.writeFile(path.join(root, 'MAIN.JBI'), job('SET B001 1\r\nSET B010 -B1\r\nCALL JOB:B001\r\nJUMP *B001\r\n*B001\r\nMSG "B001"\r\n\' B001\r\nSET B100 1'));
  await fs.writeFile(path.join(root, '.inform-symbols.json'), JSON.stringify({ globals: { B001: { name: 'Source', description: 'Keep me' } }, jobs: { MAIN: { B1: { name: 'LocalName' }, LB001: { name: 'LocalVariable' } } } }));
  await fs.writeFile(path.join(root, 'VAR.DAT'), 'saved values stay unchanged');
  await fs.writeFile(path.join(base, 'r2', 'MAIN.JBI'), job('SET B1 2'));
  return { base, root, project, options: { projectRoot: base, deviceId: 'r1', profile: 'yrc1000micro' } };
}

test('rewires all jobs, names, aliases and watches of one robot with byte backups', async t => {
  const f = await fixture(t), original = await fs.readFile(path.join(f.root, 'MAIN.JBI'));
  await fs.mkdir(path.join(f.root, 'nested')); await fs.writeFile(path.join(f.root, 'nested', 'SECOND.JBI'), job('SET B1 4'));
  await fs.mkdir(path.join(f.root, 'backups')); await fs.writeFile(path.join(f.root, 'backups', 'MAIN.JBI'), original);
  const plan = await prepareRewire(f.root, 'b0001', 'B002', f.options);
  assert.equal(plan.references, 3); assert.equal(plan.changes.length, 5);
  assert.deepEqual(await fs.readFile(path.join(f.root, 'MAIN.JBI')), original, 'preview writes nothing');
  const result = await applyRewire(plan);
  const changed = await fs.readFile(path.join(f.root, 'MAIN.JBI'), 'utf8');
  assert.match(changed, /SET B002 1\r\nSET B010 -B002/);
  for (const text of ['CALL JOB:B001', 'JUMP *B001', '*B001', 'MSG "B001"', "' B001", 'SET B100', '//NAME B001', '///COMM B001', 'P00001=']) assert.ok(changed.includes(text), text);
  const map = JSON.parse(await fs.readFile(path.join(f.root, '.inform-symbols.json')));
  assert.equal(map.globals.B001, undefined); assert.equal(map.globals.B002.description, 'Keep me'); assert.equal(map.jobs.MAIN.B002.name, 'LocalName'); assert.equal(map.jobs.MAIN.LB001.name, 'LocalVariable');
  const parsed = parseNameFile('VARNAME.DAT', await fs.readFile(path.join(f.root, 'VARNAME.DAT'), 'utf8'));
  assert.equal(parsed.entries.find(e => e.canonical === 'B2').name, 'Source'); assert.ok(!parsed.entries.some(e => e.canonical === 'B1'));
  await f.project.open(f.base); assert.deepEqual(f.project.device('r1').watches, ['B2']); assert.deepEqual(f.project.device('r2').watches, ['B1']);
  assert.match(await fs.readFile(path.join(f.base, 'r2', 'MAIN.JBI'), 'utf8'), /SET B1 2/);
  assert.equal(await fs.readFile(path.join(f.root, 'VAR.DAT'), 'utf8'), 'saved values stay unchanged');
  assert.deepEqual(await fs.readFile(path.join(f.root, 'backups', 'MAIN.JBI')), original);
  const manifest = JSON.parse(await fs.readFile(path.join(result.backup, 'manifest.json')));
  const entry = manifest.files.find(e => e.path.endsWith('MAIN.JBI')); assert.deepEqual(await fs.readFile(path.join(result.backup, entry.backup)), original);
  await assert.rejects(applyRewire(plan), /abgelaufen/);
});

test('preserves encodings and line endings in jobs and name files', async t => {
  for (const encoding of ['shift_jis', 'utf-16le', 'utf-16be', 'utf-8']) {
    const f = await fixture(t), bom = encoding === 'utf-8' ? Buffer.from([239,187,191]) : Buffer.alloc(0);
    await fs.writeFile(path.join(f.root, 'MAIN.JBI'), Buffer.concat([bom, encodeNameFile(job('SET B1 1\r\n\' 日本語'), encoding)]));
    await fs.writeFile(path.join(f.root, 'VARNAME.DAT'), Buffer.concat([bom, encodeNameFile(names, encoding)]));
    const plan = await prepareRewire(f.root, 'B1', 'B2'); await applyRewire(plan);
    const bytes = await fs.readFile(path.join(f.root, 'MAIN.JBI')), decoded = decodeNameFile(bytes);
    assert.equal(decoded.encoding, encoding); assert.match(decoded.text, /SET B002 1\r\n' 日本語/);
    if (bom.length) assert.deepEqual(bytes.subarray(0,3), bom);
  }
});

test('moves names and clears the old slot in all supported controller name formats', () => {
  for (const [file, text, from, to] of [
    ['VARNAME.DAT', names, 'B1', 'B2'], ['IONAME.DAT', '/IONAME\r\n//IN\r\nSource,,,\r\n//OUT\r\n,,,\r\n', 'IN#(1)', 'IN#(2)'],
    ['EXIONAME.DAT', '/EXIONAME\n//EXOUT\nSource,,,\n', 'EXOUT#(1)', 'EXOUT#(2)'],
    ['TMNAME.DAT', '/TMNAME\n///TM\nSource,1\n,2\n', 'TM0', 'TM1'], ['IOMNAME.DAT', '/IOMNAME\n//NAME\nSource\nReserve\n', 'MREG#(0)', 'MREG#(1)'], ['FLNAME.DAT', '/FLNAME\n//FLNAME\nSource\n\n', 'FL0', 'FL1']
  ]) {
    const p = pair(from, to), result = moveNames(file, text, p.from, p.to), entries = parseNameFile(file, result.text).entries;
    assert.ok(!entries.some(e => e.canonical === p.from.key), file); assert.equal(entries.find(e => e.canonical === p.to.key).name, 'Source', file);
  }
});

test('rejects occupied targets, missing name files, invalid types and ranges without writing', async t => {
  for (const [from, to] of [['B1','I2'],['B1','B001'],['LB1','LB2'],['$B1','B2'],['P1','P128'],['OT#(1)','OT#(0)'],['B1','B65536'],['TM1','TM60']]) assert.throws(() => pair(from,to));
  const f = await fixture(t);
  await assert.rejects(prepareRewire(f.root,'B1','B3'), /Zieladresse hat bereits einen Namen/);
  await fs.writeFile(path.join(f.root,'OTHER.JBI'), job('SET B2 1'));
  await assert.rejects(prepareRewire(f.root,'B1','B2'), /Zieladresse wird bereits/);
  await fs.unlink(path.join(f.root,'OTHER.JBI'));
  await fs.unlink(path.join(f.root,'VARNAME.DAT'));
  await assert.rejects(prepareRewire(f.root,'B1','B2'), /VARNAME.DAT fehlt/);
});

test('finds index-variable operands, excludes local/system variants and reports unresolved access', () => {
  let p = pair('I1','I2'), r = rewriteJob(job('SET B[I1] 1\r\nWAIT IN#(I001)=ON\r\nSET LI001 2\r\nSET $I001 1'),p.from,p.to);
  assert.equal(r.count,2); assert.match(r.text,/B\[I002\]/); assert.match(r.text,/IN#\(I002\)/); assert.match(r.text,/LI001/); assert.match(r.text,/\$I001/);
  p=pair('B1','B2'); r=rewriteJob(job('SET B[I1] 1'),p.from,p.to); assert.equal(r.warnings.length,1);
  p=pair('OT#(1)','OT#(2)'); r=rewriteJob(job('DOUT OT#(1) ON\r\nDOUT OG#(1) 0\r\nDOUT OT#(I1) OFF'),p.from,p.to); assert.equal(r.count,1); assert.equal(r.warnings.length,2);
});

test('refuses stale snapshots, added files, dirty editors and cancelled apply', async t => {
  const f = await fixture(t);
  let plan = await prepareRewire(f.root,'B1','B2');
  await assert.rejects(applyRewire(plan,{dirty:file=>file.endsWith('MAIN.JBI')}),/ungespeicherte/);
  const controller = new AbortController(); controller.abort(); await assert.rejects(applyRewire(plan,{signal:controller.signal}));
  await fs.writeFile(path.join(f.root,'NEW.JBI'),job('SET B2 1')); await assert.rejects(applyRewire(plan),/Dateiliste/);
  await fs.unlink(path.join(f.root,'NEW.JBI')); plan=await prepareRewire(f.root,'B1','B2');
  await fs.appendFile(path.join(f.root,'MAIN.JBI'),"' external\r\n"); await assert.rejects(applyRewire(plan),/seit der Vorschau geändert/);
  assert.equal(await fs.readFile(path.join(f.root,'VARNAME.DAT'),'utf8'), names);
});

test('rolls back every written file on a later write failure and keeps backups', async t => {
  const f = await fixture(t), plan=await prepareRewire(f.root,'B1','B2',f.options), before=await fs.readFile(path.join(f.root,'MAIN.JBI'));
  const rename=fs.rename; fs.rename=async(from,to)=>{if(to===path.join(f.root,'.inform-symbols.json'))throw Error('Injected failure'); return rename(from,to);};
  try{await assert.rejects(applyRewire(plan),/Injected failure.*zurückgesetzt.*Sicherung/);}finally{fs.rename=rename;}
  assert.deepEqual(await fs.readFile(path.join(f.root,'MAIN.JBI')),before); assert.equal(await fs.readFile(path.join(f.root,'VARNAME.DAT'),'utf8'),names);
});

test('UI cancellation after preview writes nothing; confirmation applies exactly the preview', async t => {
  for (const confirm of [undefined, 'Lokal umverdrahten']) {
    const f = await fixture(t), inputs=['B1','B2'], snapshots=new Map(), seen=[];
    const vscode={Uri:{parse:value=>({toString:()=>value})},workspace:{openTextDocument:async uri=>uri},window:{showInputBox:async()=>inputs.shift(),showTextDocument:async uri=>seen.push(snapshots.get(uri.toString())),showQuickPick:async choices=>choices.find(c=>c.apply),showWarningMessage:async()=>confirm},commands:{executeCommand:async()=>{}}};
    const run=createRewireUi({vscode,project:f.project,dirty:()=>false,snapshots,checkCurrent:()=>{}});
    const result=await run(f.project.device()); assert.ok(seen[0].includes('Variablenwerte')); assert.ok(seen[0].includes('MAIN.JBI'));
    if(confirm)assert.ok(result.backup); else {assert.equal(result,undefined); assert.equal(await fs.readFile(path.join(f.root,'VARNAME.DAT'),'utf8'),names);}
  }
});


test('arithmetic multiplication is not confused with a label reference; CLEAR ranges are explicit', () => {
  const p = pair('B1', 'B2');
  const r = rewriteJob(job('SET B010 B1*B001\r\nJUMP *B001'), p.from, p.to);
  assert.equal(r.count, 2); assert.match(r.text, /B002\*B002/); assert.match(r.text, /JUMP \*B001/);
  assert.throws(() => rewriteJob(job('CLEAR B001 10'), p.from, p.to), /Bereichsoperation/);
  assert.ok(rewriteJob(job('CLEAR B000 10'), p.from, p.to).warnings.length);
});

test('alias-only collisions, changed project metadata and symlink trees cannot bypass preview checks', async t => {
  const f = await fixture(t);
  const mapFile = path.join(f.root, '.inform-symbols.json'), original = await fs.readFile(mapFile), map = JSON.parse(original);
  map.jobs.MAIN.B2 = { name: 'Occupied' }; await fs.writeFile(mapFile, JSON.stringify(map));
  await assert.rejects(prepareRewire(f.root, 'B1', 'B2'), /Zieladresse hat bereits einen Anzeigenamen/);
  await fs.writeFile(mapFile, original);
  const plan = await prepareRewire(f.root, 'B1', 'B2', f.options);
  await f.project.saveDevice({ ...f.project.device(), name: 'Changed robot' });
  await assert.rejects(applyRewire(plan), /seit der Vorschau geändert/);
  await fs.symlink(path.join(f.base, 'r2'), path.join(f.root, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(prepareRewire(f.root, 'B1', 'B2'), /Verknüpfung/);
});


test('editor invocation keeps its document until a preview is explicitly requested', async t => {
  const f = await fixture(t), inputs = ['B1','B2'], snapshots = new Map(), shown = [], diffs = []; let step = 0;
  const vscode = { ViewColumn: { Beside: -2 }, Uri: { parse: value => ({ toString: () => value }) }, workspace: { openTextDocument: async uri => uri }, window: {
    showInputBox: async () => inputs.shift(), showTextDocument: async (doc, options) => shown.push(options),
    showQuickPick: async choices => {
      if (step++ === 0) { assert.equal(shown.length, 0); return choices.find(c => c.summary); }
      if (step === 2) return choices.find(c => c.change);
      return undefined;
    }
  }, commands: { executeCommand: async (...args) => diffs.push(args) } };
  await createRewireUi({ vscode, project:f.project, snapshots, checkCurrent:()=>{}, preserveEditor:true })(f.project.device());
  assert.equal(shown.length,1); assert.equal(shown[0].viewColumn,-2);
  assert.equal(diffs.length,1); assert.equal(diffs[0].at(-1).viewColumn,-2);
  assert.equal(await fs.readFile(path.join(f.root,'VARNAME.DAT'),'utf8'),names);
});

test('target names require explicit permission, are backed up and replace every target spelling', async t => {
  const f = await fixture(t);
  await fs.writeFile(path.join(f.root,'VARNAME.DAT'),names.replace('0002 1,0,','0002 1,0,Occupied'));
  const mapFile=path.join(f.root,'.inform-symbols.json'),map=JSON.parse(await fs.readFile(mapFile));
  map.globals.B0002={name:'OldGlobal'};map.jobs.MAIN.B002={name:'OldLocal'};await fs.writeFile(mapFile,JSON.stringify(map));
  await assert.rejects(prepareRewire(f.root,'B1','B2'),/bereits einen Anzeigenamen/);
  const plan=await prepareRewire(f.root,'B1','B2',{allowNameOverwrite:true});
  assert.equal(plan.nameConflicts.length,3);
  await assert.rejects(applyRewire(plan),/nicht bestätigt/);
  const result=await applyRewire(plan,{overwriteNames:true});
  const after=JSON.parse(await fs.readFile(mapFile));assert.equal(after.globals.B002.name,'Source');assert.equal(after.globals.B0002,undefined);assert.equal(after.jobs.MAIN.B002.name,'LocalName');
  assert.match(await fs.readFile(path.join(f.root,'VARNAME.DAT'),'utf8'),/0002 1,0,Source/);
  const manifest=JSON.parse(await fs.readFile(path.join(result.backup,'manifest.json'))), saved=manifest.files.find(c=>c.path.endsWith('VARNAME.DAT'));
  assert.match(await fs.readFile(path.join(result.backup,saved.backup),'utf8'),/Occupied/);
});

test('direct source asks only for target, and rejecting overwrite or final apply writes nothing', async t => {
  for(const decision of ['rejectOverwrite','rejectApply','apply']){
    const f=await fixture(t);const file=path.join(f.root,'VARNAME.DAT'),before=names.replace('0002 1,0,','0002 1,0,Occupied');await fs.writeFile(file,before);
    const prompts=[],confirmations=[];
    const vscode={Uri:{parse:value=>({toString:()=>value})},workspace:{openTextDocument:async uri=>uri},window:{
      showInputBox:async options=>{prompts.push(options);return 'B2';},showTextDocument:async()=>{},showQuickPick:async choices=>choices.find(c=>c.apply),
      showWarningMessage:async(message,options,button)=>{confirmations.push({message,options,button});if(button==='Namen überschreiben')return decision==='rejectOverwrite'?undefined:button;return decision==='apply'?button:undefined;}
    }};
    const result=await createRewireUi({vscode,project:f.project,snapshots:new Map(),checkCurrent:()=>{},preserveEditor:true})(f.project.device(),'B1');
    assert.equal(prompts.length,1);assert.match(prompts[0].prompt,/Adressnummer für B/);assert.match(confirmations[0].options.detail,/Occupied/);
    if(decision==='apply')assert.ok(result.backup);else{assert.equal(result,undefined);assert.equal(await fs.readFile(file,'utf8'),before);}
  }
});

test('name overwrite does not permit an unknown source or used target, and checks stale target names',async t=>{
  const f=await fixture(t);await fs.writeFile(path.join(f.root,'VARNAME.DAT'),names.replace('0002 1,0,','0002 1,0,Occupied'));
  await assert.rejects(prepareRewire(f.root,'B4','B2',{allowNameOverwrite:true}),/Namensplatz|Keine Verwendungen/);
  const plan=await prepareRewire(f.root,'B1','B2',{allowNameOverwrite:true});await fs.appendFile(path.join(f.root,'VARNAME.DAT'),'\r\n');
  await assert.rejects(applyRewire(plan,{overwriteNames:true}),/seit der Vorschau geändert/);
  await fs.writeFile(path.join(f.root,'USED.JBI'),job('SET B002 1'));
  await assert.rejects(prepareRewire(f.root,'B1','B2',{allowNameOverwrite:true}),/Zieladresse wird bereits/);
});

test('overwriting an alias without a source alias adopts the source controller name',async t=>{
  const f=await fixture(t),file=path.join(f.root,'.inform-symbols.json');await fs.writeFile(file,JSON.stringify({globals:{B002:{name:'Old'}}}));
  const plan=await prepareRewire(f.root,'B1','B2',{allowNameOverwrite:true});assert.equal(plan.nameConflicts[0].newName,'Source');
  await applyRewire(plan,{overwriteNames:true});assert.equal(JSON.parse(await fs.readFile(file)).globals.B002.name,'Source');
});

test('target number inherits the variable or IO family while preserving validation',()=>{
  const {targetAddress}=require('../src/rewire');
  for(const [from,input,wanted] of [['B10','20','B020'],['OT#(10)','20','OT#(20)'],['IN#(10)','0020','IN#(20)'],['I1','0','I000'],['MREG#(1)','0','MREG#(0)'],['B1','B20','B020']])assert.equal(targetAddress(from,input),wanted);
  for(const [from,input] of [['B1','1'],['B1','I20'],['OT#(1)','0'],['TM1','60'],['B1',''],['B1','-1'],['B1','1.5']])assert.throws(()=>targetAddress(from,input));
});

test('used target requires separate approval and preserves existing references',async t=>{
  const f=await fixture(t),used=path.join(f.root,'USED.JBI');await fs.writeFile(used,job('SET B002 9'));
  const before=await fs.readFile(used),plan=await prepareRewire(f.root,'B1','B2',{allowUsedTarget:true});
  assert.deepEqual(plan.targetUsages,[{file:'USED.JBI',count:1}]);
  await assert.rejects(applyRewire(plan),/belegten Zieladresse wurde nicht bestätigt/);
  await applyRewire(plan,{useOccupiedTarget:true});
  assert.deepEqual(await fs.readFile(used),before);assert.match(await fs.readFile(path.join(f.root,'MAIN.JBI'),'utf8'),/SET B002 1/);
});

test('UI confirms both existing target usages and names; cancel keeps files unchanged',async t=>{
  for(const approve of [false,true]){
    const f=await fixture(t),used=path.join(f.root,'USED.JBI'),namesFile=path.join(f.root,'VARNAME.DAT');
    await fs.writeFile(used,job('SET B2 7'));await fs.writeFile(namesFile,names.replace('0002 1,0,','0002 1,0,Occupied'));
    const before=await fs.readFile(namesFile),questions=[],inputs=[];
    const vscode={Uri:{parse:value=>({toString:()=>value})},workspace:{openTextDocument:async uri=>uri},window:{
      showInputBox:async options=>{inputs.push(options);assert.equal(options.validateInput('2'),undefined);return '2';},
      showTextDocument:async()=>{},showQuickPick:async choices=>choices.find(c=>c.apply),showWarningMessage:async(message,options,button)=>{questions.push({message,options,button});return approve?button:undefined;}
    }};
    const result=await createRewireUi({vscode,project:f.project,snapshots:new Map(),checkCurrent:()=>{},preserveEditor:true})(f.project.device(),'B1');
    assert.equal(inputs.length,1);assert.equal(questions[0].button,'Zieladresse verwenden');assert.match(questions[0].options.detail,/USED.JBI/);assert.match(questions[0].options.detail,/Occupied/);assert.match(questions[0].options.detail,/dieselbe Adresse/);
    if(approve){assert.equal(result.to,'B002');assert.match(await fs.readFile(namesFile,'utf8'),/0002 1,0,Source/);}else{assert.equal(result,undefined);assert.deepEqual(await fs.readFile(namesFile),before);}
  }
});

test('occupied target confirmation cannot bypass changed target files',async t=>{
  const f=await fixture(t),used=path.join(f.root,'USED.JBI');await fs.writeFile(used,job('SET B2 7'));
  const plan=await prepareRewire(f.root,'B1','B2',{allowUsedTarget:true});await fs.writeFile(used,job('SET B2 8'));
  await assert.rejects(applyRewire(plan,{useOccupiedTarget:true}),/seit der Vorschau geändert/);
  assert.equal(await fs.readFile(path.join(f.root,'VARNAME.DAT'),'utf8'),names);
});
