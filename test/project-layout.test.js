'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { StudioProject, TYPES, localFiles, defaultDeviceFolder, dataFile, validateProject } = require('../src/studio-project');
const { StudioService, hash } = require('../src/studio-service');
const { exportArchive, importArchive, StudioStore } = require('../src/studio-store');
const { readSymbolCatalog } = require('../src/studio-symbols');
const { registerFileExplorer } = require('../src/file-explorer');

const robot = { id: 'r1', name: 'Schweißzelle 1', host: '127.0.0.1', profile: 'yrc1000micro', readOnly: true };
const job = Buffer.from('/JOB\n//NAME MAIN\n//INST\nNOP\nEND\n');
async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-layout-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const project = new StudioProject(); await project.create(root, 'Anlage');
  await project.saveDevice(robot);
  const files = new Map(TYPES.map(type => [type === 'JBI' ? 'MAIN.JBI' : 'TEST.' + type, type === 'JBI' ? job : Buffer.from(type)]));
  files.set('VARNAME.DAT', Buffer.from('//VARNAME\n///B\n0000 1,0,Freigabe\n'));
  const client = { list: async type => [...files.keys()].filter(name => name.endsWith('.' + type)), download: async name => Buffer.from(files.get(name)) };
  const service = new StudioService({ device: project.device(), root: project.folder(), storage: path.join(root, '.inform-studio') });
  return { root, project, files, client, service };
}

test('new projects create project docs and freely named robot data/docs; editing names retains the data path', async t => {
  const { root, project } = await fixture(t);
  assert.equal(project.device().folder, 'Robots/Schweißzelle 1/Data');
  assert.equal(project.documentationFolder(), path.join(root, 'Doku'));
  assert.equal(project.documentationFolder(project.device()), path.join(root, 'Robots', 'Schweißzelle 1', 'Doks'));
  for (const directory of ['Doku', 'Robots/Schweißzelle 1/Doks', ...TYPES.map(type => 'Robots/Schweißzelle 1/Data/' + type)]) assert.ok((await fs.stat(path.join(root, directory))).isDirectory());
  await project.saveDevice({ ...project.device(), name: 'Neuer Anzeigename' });
  assert.equal(project.device().folder, 'Robots/Schweißzelle 1/Data');
  const reopened = new StudioProject(); await reopened.open(root);
  assert.deepEqual(reopened.data, project.data);
  assert.equal(defaultDeviceFolder('A/B:C'), 'Robots/A_B_C/Data');
  assert.equal(defaultDeviceFolder('NUL'), 'Robots/_NUL/Data');
  assert.equal(defaultDeviceFolder('Doks'), 'Robots/_Doks/Data');
  await assert.rejects(project.saveDevice({ ...robot, id: 'r2' }), /überlappen/);
  for (const folder of ['Doku', 'Robots/R1/Doks', 'Robots/R1/doku/sub']) assert.throws(() => validateProject({ version: 1, name: 'X', devices: [{ ...robot, folder }] }));
  assert.throws(() => validateProject({ version: 1, name: 'X', devices: [{ ...robot, folder: 'Robots/R1/Data' }, { ...robot, id: 'r2', folder: 'Robots/R1/Other' }] }), /überlappen/);
});

test('full downloads sort controller bytes by type and name imports use DAT; repeated downloads keep backups', async t => {
  const { project, files, client, service } = await fixture(t);
  const report = await service.download(client, [...files.keys()]);
  assert.equal(report.state, 'complete');
  for (const [name, bytes] of files) {
    const target = path.join(project.folder(), path.extname(name).slice(1), name);
    assert.deepEqual(await fs.readFile(target), bytes);
    assert.equal(report.files.find(item => item.name === name).localPath, target);
  }
  assert.equal((await fs.readdir(project.documentationFolder(project.device()))).length, 0);
  assert.equal((await readSymbolCatalog(project.folder())).rows.find(row => row.key === 'B0').name, 'Freigabe');
  const previous = files.get('TEST.DAT'); files.set('TEST.DAT', Buffer.from('changed'));
  const next = await service.download(client, ['TEST.DAT'], undefined, new Map([['TEST.DAT', hash(previous)]]));
  assert.deepEqual(await fs.readFile(next.files[0].backup), previous);
  const expected = new Map([['TEST.DAT', hash(files.get('TEST.DAT'))]]);
  await new StudioStore(service).restoreLocal(next, ['TEST.DAT'], expected);
  assert.deepEqual(await fs.readFile(path.join(project.folder(), 'DAT', 'TEST.DAT')), previous);
  assert.equal((await service.compare(client, TYPES)).files.length, files.size);
  const dirty = new StudioService({ device: project.device(), root: project.folder(), storage: service.storage, dirty: file => file.endsWith('TEST.DAT') });
  await assert.rejects(dirty.download(client, ['TEST.DAT']), /ungespeicherte/);
});

test('legacy data paths stay in place; documentation files never become robot files or job scope', async t => {
  const { root, project, service, client } = await fixture(t);
  await project.saveDevice({ ...robot, id: 'old', name: 'Alter Roboter', folder: 'robots/legacy' });
  const legacy = project.device(), docs = project.documentationFolder(legacy);
  await fs.writeFile(path.join(docs, 'MAIN.JBI'), job);
  await fs.writeFile(path.join(docs, 'TEST.DAT'), 'documentation');
  await fs.writeFile(path.join(project.folder(), 'MAIN.JBI'), job);
  assert.deepEqual([...(await localFiles(project.folder())).keys()], ['MAIN.JBI']);
  assert.equal(project.deviceFor(path.join(docs, 'MAIN.JBI')), undefined);
  const legacyService = new StudioService({ device: legacy, root: project.folder(), storage: path.join(root, 'legacy-history') });
  await legacyService.download(client, ['TEST.DAT']);
  assert.equal(await fs.readFile(path.join(project.folder(), 'TEST.DAT'), 'utf8'), 'DAT');
  assert.equal(await fs.readFile(path.join(docs, 'TEST.DAT'), 'utf8'), 'documentation');
  assert.equal(await dataFile(service.root, 'MAIN.JBI'), path.join(service.root, 'JBI', 'MAIN.JBI'));
  const reopened = new StudioProject(); await reopened.open(root);
  assert.equal(reopened.device('old').folder, 'robots/legacy');
});

test('project archives retain arbitrary nested project/robot documents and restore empty layout directories', async t => {
  const { root, project, client, service } = await fixture(t);
  await service.download(client, ['MAIN.JBI']);
  const docs = project.documentationFolder(project.device());
  await fs.mkdir(path.join(docs, 'Variablenbereiche'));
  const documents = new Map([
    ['Doku/Anlage.pdf', Buffer.from([0, 255, 81])],
    [path.relative(root, path.join(docs, 'Variablenbereiche', 'Bereiche.xlsx')), Buffer.from([32, 0, 128])],
    [path.relative(root, path.join(docs, 'Referenz.JBI')), job]
  ]);
  for (const [file, bytes] of documents) await fs.writeFile(path.join(root, file), bytes);
  const archive = path.join(root, 'stand.pidarchive');
  await exportArchive(project, archive);
  const destination = path.join(root, 'import'); await importArchive(archive, destination);
  const restored = new StudioProject(); await restored.open(destination);
  for (const [file, bytes] of documents) assert.deepEqual(await fs.readFile(path.join(destination, file)), bytes);
  assert.deepEqual([...(await localFiles(restored.folder())).keys()], ['MAIN.JBI']);
  for (const type of TYPES) assert.ok((await fs.stat(path.join(restored.folder(), type))).isDirectory());
  await assert.rejects(exportArchive(project, path.join(root, 'dirty.pidarchive'), file => file.endsWith('Bereiche.xlsx')), /Ungespeicherte/);
});

test('Explorer exposes Doku, Robots and each robot Data/Doks with original document paths', async t => {
  const { project } = await fixture(t), docs = project.documentationFolder(project.device());
  await fs.writeFile(path.join(docs, 'Variablenbereiche.pdf'), 'doc');
  const subscriptions = [], disposable = { dispose() {} };
  const vscode = {
    EventEmitter: class { event = () => {}; fire() {} dispose() {} },
    TreeItem: class { constructor(label) { this.label = label; } },
    TreeItemCollapsibleState: { Collapsed: 1, None: 0 }, ThemeIcon: class {}, Uri: { file: file => ({ fsPath: file }) },
    workspace: { createFileSystemWatcher: () => ({ ...disposable, onDidCreate: () => disposable, onDidDelete: () => disposable }), onDidChangeWorkspaceFolders: () => disposable },
    window: { registerTreeDataProvider: () => disposable }, commands: { registerCommand: () => disposable }
  };
  const explorer = registerFileExplorer({ subscriptions }, vscode, project);
  t.after(() => subscriptions.forEach(item => item.dispose()));
  const [projectDocs, robots] = await explorer.getChildren();
  assert.equal(projectDocs.name, 'Doku'); assert.equal(robots.name, 'Robots');
  const [device] = await explorer.getChildren(robots), children = await explorer.getChildren(device);
  assert.deepEqual(children.map(child => child.name), ['Data', 'Doks']);
  const [group] = await explorer.getChildren(children.find(child => child.name === 'Doks'));
  const [file] = await explorer.getChildren(group);
  assert.equal(explorer.getTreeItem(file).command.arguments[0].fsPath, path.join(docs, 'Variablenbereiche.pdf'));
});

test('linked documentation and type directories block writes beyond the project', async t => {
  const { root, project, service, client } = await fixture(t), outside = path.join(root, 'outside');
  await fs.mkdir(outside);
  const dat = path.join(project.folder(), 'DAT');
  await fs.rmdir(dat);
  await fs.symlink(outside, dat, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(service.download(client, ['TEST.DAT']), /Verknüpfung/);
  assert.deepEqual(await fs.readdir(outside), []);
  await fs.unlink(dat); await fs.mkdir(dat);
  const docs = project.documentationFolder(project.device());
  await fs.rmdir(docs); await fs.symlink(outside, docs, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(project.open(root), /Verknüpfung/);
  await assert.rejects(exportArchive(project, path.join(root, 'linked.pidarchive')), /Dokumentationsordner/);
});

test('extension HSES download uses typed project targets, overwrite confirmation and the checked backup service', async t => {
  const { root, project, files, client } = await fixture(t);
  const { createRequire } = require('node:module'), vm = require('node:vm');
  const source = path.resolve(__dirname, '../src/hses-commands.js'), realRequire = createRequire(source);
  const loaded = { exports: {} };
  vm.runInNewContext(await fs.readFile(source, 'utf8'), { module: loaded, require: name => name === './studio-project' ? { ...realRequire(name), currentProject: project } : realRequire(name), AbortController }, { filename: source });
  const commands = new Map(), errors = [], reads = [], uri = file => ({ scheme: 'file', path: file, fsPath: file, toString: () => file });
  let overwrite = false;
  await fs.writeFile(path.join(project.folder(), 'DAT', 'TEST.DAT'), 'old');
  const vscode = {
    Uri: { file: uri }, ProgressLocation: { Notification: 1 },
    commands: { registerCommand: (name, callback) => { commands.set(name, callback); return { dispose() {} }; } },
    workspace: { isTrusted: true, textDocuments: [], getConfiguration: () => ({ get: (key, fallback) => key === 'hses.host' ? '127.0.0.1' : fallback }) },
    window: {
      createOutputChannel: () => ({ appendLine() {}, dispose() {} }), showQuickPick: async () => 'Alles laden',
      showOpenDialog: async () => [uri(project.folder())], showWarningMessage: async () => overwrite ? 'Überschreiben' : undefined,
      showInformationMessage: async () => {}, showErrorMessage: async message => errors.push(message),
      withProgress: async (_, operation) => operation({}, { isCancellationRequested: false, onCancellationRequested: () => ({ dispose() {} }) })
    }
  };
  const controller = { ...client, host: '127.0.0.1', port: 10041, download: async name => { reads.push(name); return client.download(name); } };
  const storage = path.join(root, 'extension-storage');
  loaded.exports.registerHsesCommands({ subscriptions: [], globalStorageUri: uri(storage) }, vscode, () => controller);
  await commands.get('inform.hses.download')(); assert.deepEqual(reads, []);
  overwrite = true; await commands.get('inform.hses.download')();
  assert.deepEqual(errors, []); assert.equal(reads.length, files.size);
  const service = new StudioService({ device: project.device(), root: project.folder(), storage: path.join(storage, 'studio', hash(project.root).slice(0, 16), 'r1') });
  const [report] = await service.history();
  assert.equal(report.state, 'complete');
  assert.equal(await fs.readFile(report.files.find(item => item.name === 'TEST.DAT').backup, 'utf8'), 'old');
  vscode.workspace.textDocuments.push({ uri: uri(path.join(project.folder(), 'DAT', 'TEST.DAT')), isDirty: true });
  const count = reads.length; await commands.get('inform.hses.download')();
  assert.equal(reads.length, count); assert.match(errors.at(-1), /ungespeicherte/);
});

test('extension HSES comparison recursively finds typed project files and omits documentation', async t => {
  const { root, project, client, service } = await fixture(t);
  await service.download(client, ['MAIN.JBI']);
  await fs.writeFile(path.join(project.documentationFolder(project.device()), 'MAIN.JBI'), 'reference');
  const { createRequire } = require('node:module'), vm = require('node:vm');
  const source = path.resolve(__dirname, '../src/hses-compare.js'), realRequire = createRequire(source), loaded = { exports: {} };
  vm.runInNewContext(await fs.readFile(source, 'utf8'), { module: loaded, Buffer, require: name => name === './studio-project' ? { ...realRequire(name), currentProject: project } : realRequire(name) }, { filename: source });
  const uri = file => ({ scheme: 'file', fsPath: file, toString: () => file });
  const storage = path.join(root, 'compare-storage'); let picks = 0;
  const vscode = {
    Uri: { file: uri, joinPath: (base, ...parts) => uri(path.join(base.fsPath, ...parts)) }, FileType: { File: 1 },
    window: { showQuickPick: async () => ++picks === 1 ? ['JBI'] : undefined, showOpenDialog: async () => [uri(project.folder())] },
    workspace: { getWorkspaceFolder: () => undefined, textDocuments: [], fs: { createDirectory: async target => fs.mkdir(target.fsPath, { recursive: true }), writeFile: async (target, bytes) => fs.writeFile(target.fsPath, bytes), readFile: async target => fs.readFile(target.fsPath) } }
  };
  await loaded.exports.compareFiles({ vscode, context: { globalStorageUri: uri(storage) }, client: { ...client, host: '127.0.0.1', port: 10041 }, progress: async (_, operation) => operation(new AbortController().signal), log: { appendLine() {} } });
  const [operation] = await fs.readdir(path.join(storage, 'hses'));
  const report = JSON.parse(await fs.readFile(path.join(storage, 'hses', operation, 'compare.json')));
  assert.equal(report.files.length, 1);
  assert.equal(report.files[0].status, 'Gleich'); assert.equal(report.files[0].offline, true);
});

test('source import sorts backup files into Data by type without copying robot documentation', async t => {
  const { root, project, files, service } = await fixture(t), source = path.join(root, 'source');
  await fs.mkdir(source); await fs.mkdir(path.join(source, 'Doks'));
  for (const [name, bytes] of files) await fs.writeFile(path.join(source, name), bytes);
  await fs.writeFile(path.join(source, 'Doks', 'MAIN.JBI'), 'reference');
  const vscode = {
    window: { showOpenDialog: async () => [{ scheme: 'file', fsPath: source }], showTextDocument: async () => {}, showWarningMessage: async () => 'Übernehmen' },
    workspace: { openTextDocument: async content => content }
  };
  const engineering = require('../src/studio-engineering').createEngineering({ project, vscode, service: () => service, publish() {}, busy: () => false, monitorFactory: () => ({}), poller: { add: () => () => {} } });
  t.after(() => engineering.dispose());
  assert.equal(await engineering.handle({ action: 'sourceImport' }, project.device()), 'files');
  for (const [name, bytes] of files) assert.deepEqual(await fs.readFile(path.join(project.folder(), path.extname(name).slice(1), name)), bytes);
  assert.deepEqual(await fs.readdir(project.documentationFolder(project.device())), []);
  assert.equal((await readSymbolCatalog(project.folder())).rows.find(row => row.key === 'B0').name, 'Freigabe');
});
