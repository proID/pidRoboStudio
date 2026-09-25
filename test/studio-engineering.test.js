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
  const engine = createEngineering({ project, vscode: { window: {} }, service: () => service, session: () => ({ run: async (_, task) => task({}, undefined) }), dirty: () => false, publish: () => {}, busy: () => true, requireOnline: () => {}, monitorFactory: () => ({ sample: () => fail ? Promise.reject(new Error('network down')) : new Promise(r => { resolve = r; }) }) }); t.after(() => engine.dispose());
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
