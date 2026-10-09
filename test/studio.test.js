'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { StudioProject, validateProject, localFiles } = require('../src/studio-project');
const { RobotSession, endpointLock } = require('../src/studio-session');
const { StudioService, hash } = require('../src/studio-service');
const { transferComparedFile } = require('../src/studio-compare-actions');
const { buildProjectIndex } = require('../src/project-index');
const device = { id: 'r1', name: 'Robot 1', host: '127.0.0.1', port: 10041, profile: 'yrc1000micro', folder: 'robots/r1', readOnly: false };
const job = value => Buffer.from(`/JOB\r\n//NAME TEST\r\n//INST\r\nNOP\r\nSET I000 ${value}\r\nEND\r\n`);

async function workspaceHarness(t, { folders = [], remembered, global = new Map(), startup = false, client, engineeringFactory, robotFactory, storage = os.tmpdir(), confirmation = async () => undefined, picker = async () => undefined, rewireFactory } = {}) {
  const vm = require('node:vm'), { createRequire } = require('node:module');
  const source = path.resolve(__dirname, '../src/studio.js'), realRequire = createRequire(source);
  const project = new StudioProject(), commands = new Map(), calls = [], notices = [], information = [], subscriptions = [], state = new Map(), states = [], contents = new Map();
  if (remembered) state.set('studio.projectRoot', remembered);
  let handle, selected, viewChange, testPanel, panels = 0, reveals = 0, inputName = 'New project'; const disposable = { dispose() {} };
  const uri = file => ({ scheme: file.startsWith('inform-snapshot:') ? 'inform-snapshot' : 'file', fsPath: file, toString: () => file });
  const scopeModule = { exports: {} };
  vm.runInNewContext(await fs.readFile(path.join(path.dirname(source), 'studio-scope.js'), 'utf8'), { module: scopeModule, require: name => name === './studio-project' ? { ...realRequire(name), currentProject: project } : realRequire(name) });
  const feature = () => ({ view() {}, pause() {}, reset() {}, dispose() {}, async handle() {} });
  const vscode = { EventEmitter: class { fire() {} dispose() {} }, StatusBarAlignment: { Left: 1 }, ViewColumn: { One: 1 }, Uri: { file: uri, parse: uri, joinPath: (_, name) => uri(name) },
    window: { createOutputChannel: () => ({ ...disposable, appendLine() {} }), createStatusBarItem: () => ({ ...disposable, show() {} }), registerTreeDataProvider: () => disposable,
      showErrorMessage: message => { notices.push(message); }, showOpenDialog: async () => selected ? [uri(selected)] : undefined, showInputBox: async () => inputName,
      showInformationMessage: message => { information.push(message); return new Promise(() => {}); },
      showWarningMessage: confirmation,
      showQuickPick: picker,
      createWebviewPanel: () => { panels++; return testPanel = { visible: true, onDidChangeViewState(fn) { viewChange=fn; }, dispose() {}, reveal() { reveals++; }, webview: { asWebviewUri: u => u, postMessage(message) { states.push(message.state); }, onDidReceiveMessage: fn => { handle = fn; } }, onDidDispose() {} }; } },
    workspace: { isTrusted: true, workspaceFolders: folders.map(f => ({ uri: uri(f) })), textDocuments: [], registerTextDocumentContentProvider: (scheme, provider) => { contents.set(scheme, provider); return disposable; }, getConfiguration: () => ({ get: (key, fallback) => key === 'studio.openOnStartup' ? startup : fallback }) },
    commands: { registerCommand: (name, fn) => { commands.set(name, fn); return disposable; }, executeCommand: async (...args) => { calls.push(args); } }, env: {} };
  const loaded = { exports: {} }; vm.runInNewContext(await fs.readFile(source, 'utf8'), { module: loaded, require: name => {
    if (name === './studio-project') return { ...realRequire(name), currentProject: project };
    if (name === './studio-scope') return scopeModule.exports;
    if (name === './studio-session' && client) return { ...realRequire(name), RobotSession: class extends RobotSession { constructor(device) { super(device, options => typeof client === 'function' ? client(options) : client, async () => async () => {}); } } };
    if (name === './studio-engineering') return { createEngineering: engineeringFactory || feature };
    if (name === './rewire-ui' && rewireFactory) return { createRewireUi: rewireFactory };
    if (name === './studio-robot') return { createRobotTools: robotFactory || feature };
    if (name === './studio-mcp') return { createStudioMcp: () => ({ ...feature(), stop: async () => {}, cancel() {} }) };
    return realRequire(name);
  } }, { filename: source });
  const memento = map => ({ get: key => map.get(key), update: async (key, value) => { if (value === undefined) map.delete(key); else map.set(key, value); } });
  loaded.exports.registerStudio({ subscriptions, extensionUri: uri(rootForTest()), globalStorageUri: uri(storage), workspaceState: memento(state), globalState: memento(global) }, vscode);
  t.after(() => { for (const s of subscriptions) s.dispose?.(); });
  return { project, calls, notices, information, state, states, global, vscode, contents, scope: scopeModule.exports, command: name => commands.get(name)(), panels: () => panels, reveals: () => reveals, visibility: visible => { testPanel.visible=visible; viewChange(); }, show: () => commands.get('inform.studio.open')(), choose: file => { selected = file; }, handle: input => handle(input) };
}
function rootForTest() { return path.resolve(__dirname, '..'); }

test('Ladder navigation opens only the selected robot program offline, including legacy spelling', async t => {
  const f = await fixture(t), first = f.project.folder();
  await f.project.saveDevice({ ...device, id: 'r2', name: 'Other robot', folder: 'robots/r2', readOnly: true });
  const second = f.project.folder(f.project.device('r2'));
  const firstFile = path.join(first, 'cioprg.lst'), secondFile = path.join(second, 'COIPRG.LST');
  await fs.writeFile(firstFile, '/CIOPRG YBS\nPART 1\nPART 2\nEND\n');
  await fs.writeFile(secondFile, '/CIOPRG YBS\nPART 1\nPART 2\nEND\n');
  const h = await workspaceHarness(t, { folders: [f.root] }); await h.show();
  h.vscode.window.showOpenDialog = async () => { throw new Error('Existing robot program must open directly'); };
  await h.handle({ action: 'select', id: 'r1' });
  await h.handle({ action: 'openLadder', deviceId: 'r2' });
  assert.equal(h.calls.filter(call => call[0] === 'inform.ladder.open').length, 0, 'reject stale robot context');
  await h.handle({ action: 'openLadder', deviceId: 'r1' });
  await h.handle({ action: 'select', id: 'r2' });
  await h.handle({ action: 'openLadder', deviceId: 'r2' });
  assert.deepEqual(h.calls.filter(call => call[0] === 'inform.ladder.open').map(call => call[1].fsPath), [firstFile, secondFile]);
});

test('Ladder navigation offers local selection when missing and cancellation opens nothing', async t => {
  const f = await fixture(t), h = await workspaceHarness(t, { folders: [f.root] }); await h.show();
  let options, chosen;
  h.vscode.window.showOpenDialog = async input => { options = input; return chosen; };
  await h.handle({ action: 'openLadder', deviceId: 'r1' });
  assert.equal(options.defaultUri.fsPath, f.project.folder());
  assert.equal(options.canSelectFiles, true); assert.equal(options.canSelectFolders, false);
  assert.equal(h.calls.filter(call => call[0] === 'inform.ladder.open').length, 0);
  const selected = h.vscode.Uri.file(path.join(f.root, 'REFERENCE.LST')); chosen = [selected];
  await h.handle({ action: 'openLadder', deviceId: 'r1' });
  assert.equal(h.calls.find(call => call[0] === 'inform.ladder.open')[1], selected);
});

async function nameProviders(vscode, scope, workspaceRoot) {
  const vm = require('node:vm'), providers = {};
  const source = await fs.readFile(path.join(rootForTest(), 'src/extension.js'), 'utf8');
  const position = class { constructor(line, character) { Object.assign(this, { line, character }); } };
  const editorApi = { ...vscode,
    Uri: { ...vscode.Uri, joinPath: (base, ...parts) => vscode.Uri.file(path.join(base.fsPath, ...parts)) },
    workspace: { ...vscode.workspace, fs: { readFile: uri => fs.readFile(uri.fsPath) }, getWorkspaceFolder: uri => uri.scheme === 'file' && uri.fsPath.startsWith(workspaceRoot) ? { uri: vscode.Uri.file(workspaceRoot) } : undefined },
    Position: position, Range: class {}, InlayHintKind: { Parameter: 1, Type: 2 },
    MarkdownString: class { constructor(value) { this.value = value; } },
    Hover: class { constructor(contents) { this.contents = contents; } },
    InlayHint: class { constructor(position, label) { Object.assign(this, { position, label }); } },
    languages: { registerHoverProvider: (_, provider) => { providers.hover = provider; }, registerInlayHintsProvider: (_, provider) => { providers.inlay = provider; } }
  };
  const helpers = source.slice(source.indexOf('function folderForDocument('), source.indexOf('async function preferredWorkspaceSpellings('));
  const registrations = source.slice(source.indexOf('  context.subscriptions.push(vscode.languages.registerHoverProvider('), source.indexOf('  context.subscriptions.push(vscode.languages.registerDefinitionProvider('));
  vm.runInNewContext(helpers + registrations, { vscode: editorApi, studioScope: scope, symbolMap: require('../src/symbol-map'), path, Buffer, context: { subscriptions: [] }, selector: {}, inlayChangeEmitter: {} });
  return providers;
}

test('comparison names use the owning robot for both snapshots, hints and hover after switching robots', async t => {
  const f = await fixture(t), first = f.project.folder();
  const text = '/JOB\n//NAME TEST\n//INST\nIFTHENEXP IN#(149)=ON\nSET B002 1\nENDIF\nEND';
  f.remote.set('TEST.JBI', Buffer.from(text));
  await fs.writeFile(path.join(first, 'TEST.JBI'), text.replace('B002 1', 'B002 2'));
  await fs.writeFile(path.join(f.root, '.inform-symbols.json'), JSON.stringify({ signals: { 'IN#(149)': 'Quit cutted' } }));
  await fs.writeFile(path.join(first, '.inform-symbols.json'), JSON.stringify({ signals: { 'IN#(149)': 'EnOpenSide1' }, jobs: { TEST: { B2: 'PackageOpened' } } }));
  await f.project.saveDevice({ ...device, id: 'r2', name: 'Robot 2', folder: 'robots/r2' });
  await fs.writeFile(path.join(f.project.folder(), '.inform-symbols.json'), JSON.stringify({ signals: { 'IN#(149)': 'OtherRobot' } }));
  const h = await workspaceHarness(t, { folders: [f.root], client: f.client, storage: path.join(f.root, 'storage') });
  await h.show(); h.project.select('r1');
  await h.handle({ action: 'connect', deviceId: 'r1' });
  await h.handle({ action: 'compare', deviceId: 'r1', types: ['JBI'] });
  await h.handle({ action: 'diff', deviceId: 'r1', name: 'TEST.JBI' });
  assert.deepEqual(h.notices, []);
  const diff = h.calls.find(call => call[0] === 'vscode.diff'); assert.ok(diff);
  h.project.select('r2');
  const providers = await nameProviders(h.vscode, h.scope, f.root);
  for (const uri of diff.slice(1, 3)) {
    const lines = h.contents.get(uri.scheme).provideTextDocumentContent(uri).split('\n');
    const document = { uri, getText: () => lines.join('\n'), lineCount: lines.length, lineAt: line => ({ text: lines[line] }) };
    const hints = await providers.inlay.provideInlayHints(document, { start: { line: 0 }, end: { line: lines.length - 1 } });
    assert.deepEqual(Array.from(hints, hint => hint.label), ['EnOpenSide1', 'PackageOpened']);
    assert.match(hints[0].tooltip.value, /IN#\(149\).*EnOpenSide1/);
    const hover = await providers.hover.provideHover(document, { line: 3, character: 12 });
    assert.match(hover.contents.value, /EnOpenSide1/);
    assert.equal(h.scope.deviceFor(uri).id, 'r1');
  }
  const orphan = { uri: h.vscode.Uri.parse('inform-snapshot:/unknown/TEST.JBI'), getText: () => text, lineCount: 1, lineAt: () => ({ text: 'WAIT IN#(149)=ON' }) };
  assert.equal((await providers.inlay.provideInlayHints(orphan, { start: { line: 0 }, end: { line: 0 } })).length, 0, 'unknown previews must not borrow workspace aliases');
  await fs.unlink(path.join(first, '.inform-symbols.json'));
  orphan.uri = diff[1];
  assert.equal((await providers.inlay.provideInlayHints(orphan, { start: { line: 0 }, end: { line: 0 } })).length, 0, 'a missing robot map must not fall back to workspace or selected robot names');
});

test('standalone HSES comparison binds names to the explicitly chosen offline folder', async t => {
  const f = await fixture(t), first = f.project.folder();
  await fs.writeFile(path.join(f.root, '.inform-symbols.json'), JSON.stringify({ signals: { 'IN#(149)': 'Quit cutted' } }));
  await fs.writeFile(path.join(first, '.inform-symbols.json'), JSON.stringify({ signals: { 'IN#(149)': 'EnOpenSide1' } }));
  const h = await workspaceHarness(t, { folders: [f.root] }); await h.show();
  const vm = require('node:vm'), { createRequire } = require('node:module');
  const source = path.join(rootForTest(), 'src/hses-compare.js'), realRequire = createRequire(source), loaded = { exports: {} };
  vm.runInNewContext(await fs.readFile(source, 'utf8'), { module: loaded, Buffer, require: name => name === './studio-scope' ? h.scope : name === './studio-project' ? { ...realRequire(name), currentProject: h.project } : realRequire(name) });
  let picks = 0; const subscriptions = [];
  t.after(() => subscriptions.forEach(item => item.dispose()));
  const vscode = { ...h.vscode,
    Uri: { ...h.vscode.Uri, joinPath: (base, ...parts) => h.vscode.Uri.file(path.join(base.fsPath, ...parts)) },
    window: { ...h.vscode.window, showOpenDialog: async () => [h.vscode.Uri.file(first)], showQuickPick: async choices => ++picks === 1 ? ['JBI'] : picks === 2 ? choices[0] : undefined },
    workspace: { ...h.vscode.workspace, fs: { createDirectory: uri => fs.mkdir(uri.fsPath, { recursive: true }), writeFile: (uri, bytes) => fs.writeFile(uri.fsPath, bytes), readFile: uri => fs.readFile(uri.fsPath) } }
  };
  await loaded.exports.compareFiles({ vscode, context: { subscriptions, globalStorageUri: vscode.Uri.file(path.join(f.root, 'storage')) }, client: { ...f.client, host: '127.0.0.1', port: 10041 }, progress: async (_, action) => action(new AbortController().signal), log: { appendLine() {} } });
  const diff = h.calls.find(call => call[0] === 'vscode.diff'); assert.ok(diff);
  const providers = await nameProviders(vscode, h.scope, f.root);
  for (const uri of diff.slice(1, 3)) {
    const document = { uri, getText: () => 'WAIT IN#(149)=ON', lineCount: 1, lineAt: () => ({ text: 'WAIT IN#(149)=ON' }) };
    const hints = await providers.inlay.provideInlayHints(document, { start: { line: 0 }, end: { line: 0 } });
    assert.deepEqual(Array.from(hints, hint => hint.label), ['EnOpenSide1']);
    assert.equal(h.scope.sourceFolder(vscode, uri).uri.fsPath, first);
  }
  subscriptions.forEach(item => item.dispose());
  assert.equal(h.scope.sourceFolder(vscode, diff[1]), undefined);
});

test('archive and comparison exclusions persist per robot, normalize names and validate jobs', async t => {
  const f = await fixture(t);
  await f.project.saveDevice({ ...f.project.device(), archivedJobs: ['test.jbi', 'TEST.JBI'], comparisonExcludedFiles: ['var.dat'] });
  await f.project.saveDevice({ ...device, id: 'r2', folder: 'robots/r2' });
  const reopened = new StudioProject(); await reopened.open(f.root);
  assert.deepEqual(reopened.device('r1').archivedJobs, ['TEST.JBI']);
  assert.deepEqual(reopened.device('r1').comparisonExcludedFiles, ['VAR.DAT']);
  assert.deepEqual(reopened.device('r2').archivedJobs, []);
  await reopened.saveDevice({ ...reopened.device('r1'), name: 'Renamed' });
  assert.deepEqual(reopened.device('r1').archivedJobs, ['TEST.JBI']);
  for (const patch of [{ archivedJobs: ['VAR.DAT'] }, { archivedJobs: ['../TEST.JBI'] }, { comparisonExcludedFiles: 'VAR.DAT' }, { comparisonExcludedFiles: [null] }]) {
    await assert.rejects(reopened.saveDevice({ ...reopened.device('r1'), ...patch }));
  }
});

test('comparisons skip archived jobs and runtime files without reading either side, including explicit selections', async t => {
  const f = await fixture(t);
  f.remote.set('ACTIVE.JBI', job(1)); f.remote.set('VAR.DAT', Buffer.from('runtime'));
  await fs.writeFile(path.join(f.project.folder(), 'TEST.JBI'), job(2));
  const reads = [], download = f.client.download;
  f.client.download = async (...args) => { reads.push(args[0]); return download(...args); };
  const service = new StudioService({ device: { ...device, archivedJobs: ['TEST.JBI'], comparisonExcludedFiles: ['VAR.DAT'] }, root: f.project.folder(), storage: path.join(f.root, 'reports'), dirty: () => { throw Error('Skipped local file must not be read'); } });
  const report = await service.compare(f.client, ['JBI', 'DAT']);
  assert.deepEqual(reads, ['ACTIVE.JBI']); assert.equal(report.state, 'complete');
  assert.deepEqual(report.files.map(item => item.name), ['ACTIVE.JBI']);
  assert.deepEqual(report.skipped, [{ name: 'TEST.JBI', reason: 'archived' }, { name: 'VAR.DAT', reason: 'excluded' }]);
  const { StudioStore } = require('../src/studio-store');
  const store = new StudioStore(service); await store.saveBaseline(report, 'Without ignored files');
  const unmarked = { files: [{ name: 'TEST.JBI', onlineHash: hash(job(1)), offlineHash: hash(job(2)) }] };
  await store.annotate(unmarked); assert.equal(unmarked.files[0].baseline, 'no-baseline');
  reads.length = 0;
  const selected = await service.compare(f.client, ['JBI'], undefined, ['TEST.JBI']);
  assert.deepEqual(selected.files, []); assert.deepEqual(reads, []);
  await assert.rejects(service.refreshComparedFile(f.client, report, 'TEST.JBI'), /ausgenommen/);
  const normal = await f.service.compare(f.client, ['JBI', 'DAT']);
  assert.equal(normal.files.length, 3); assert.equal(f.writes(), 0);
});

test('Studio marks online-only reference jobs offline, keeps the session and restores comparison inclusion', async t => {
  const f = await fixture(t);
  f.remote.set('VAR.DAT', Buffer.from('runtime'));
  const reads = [], download = f.client.download;
  f.client.download = async (...args) => { reads.push(args[0]); return download(...args); };
  const app = await workspaceHarness(t, { folders: [f.root], client: f.client, storage: path.join(f.root, 'test-storage') });
  await app.show(); await app.handle({ action: 'connect', deviceId: 'r1' });
  await app.handle({ action: 'compare', deviceId: 'r1', types: ['JBI', 'DAT'] }); reads.length = 0;
  for (const [name, rule] of [['TEST.JBI', 'archivedJobs'], ['VAR.DAT', 'comparisonExcludedFiles']]) {
    await app.handle({ action: 'setFileRule', deviceId: 'r1', name, rule, enabled: true });
  }
  assert.deepEqual(app.notices, []); assert.deepEqual(reads, []);
  assert.equal(app.states.at(-1).connection.state, 'online');
  await app.handle({ action: 'compare', deviceId: 'r1', types: ['JBI', 'DAT'] });
  assert.equal(app.states.at(-1).comparison.files.length, 0); assert.deepEqual(reads, []);
  await app.handle({ action: 'disconnect', deviceId: 'r1' });
  await app.handle({ action: 'setFileRule', deviceId: 'r1', name: 'TEST.JBI', rule: 'archivedJobs', enabled: false });
  assert.deepEqual(app.notices, []); assert.deepEqual(app.project.device().archivedJobs, []);
  await app.handle({ action: 'connect', deviceId: 'r1' }); reads.length = 0;
  await app.handle({ action: 'compare', deviceId: 'r1', types: ['JBI', 'DAT'] });
  assert.deepEqual(reads, ['TEST.JBI']); assert.equal(app.states.at(-1).comparison.files[0].name, 'TEST.JBI');
  assert.equal(f.writes(), 0); assert.equal(f.remote.size, 2); assert.equal((await localFiles(f.project.folder())).size, 0);
});

test('selected comparisons read only requested files regardless of type checkboxes', async t => {
  const f = await fixture(t), reads = [], download = f.client.download;
  f.remote.set('OTHER.JBI', job(8)); f.remote.set('ONLY.DAT', Buffer.from('online'));
  await fs.writeFile(path.join(f.project.folder(), 'LOCAL.DAT'), 'local');
  f.client.download = async (...args) => { reads.push(args[0]); return download(...args); };
  const app = await workspaceHarness(t, { folders: [f.root], client: f.client, storage: path.join(f.root, 'test-storage') });
  await app.show(); await app.handle({ action: 'connect', deviceId: 'r1' }); reads.length = 0;
  await app.handle({ action: 'compare', deviceId: 'r1', types: ['JBI'], names: ['ONLY.DAT', 'LOCAL.DAT', 'ONLY.DAT'] });
  assert.deepEqual(app.notices, []); assert.deepEqual(reads, ['ONLY.DAT']);
  assert.deepEqual(app.states.at(-1).comparison.files.map(f => [f.name, f.status]), [['LOCAL.DAT', 'offline-only'], ['ONLY.DAT', 'online-only']]);
  await assert.rejects(f.service.compare(f.client, ['JBI'], undefined, ['../TEST.JBI']));
  await assert.rejects(f.service.compare(f.client, ['JBI'], undefined, ['MISSING.JBI']), /weder lokal noch online/);
  await assert.rejects(f.service.compare(f.client, ['JBI'], undefined, []), /auswählen/);
});

test('project file row comparison stays in place, reports progress and retains every project entry', async t => {
  const f = await fixture(t), reads = [], download = f.client.download;
  await fs.writeFile(path.join(f.project.folder(), 'TEST.JBI'), job(2));
  await fs.writeFile(path.join(f.project.folder(), 'UNTOUCHED.DAT'), 'local');
  f.client.download = async (...args) => { reads.push(args[0]); return download(...args); };
  const app = await workspaceHarness(t, { folders: [f.root], client: f.client, storage: path.join(f.root, 'test-storage') });
  await app.show(); await app.handle({ action: 'connect', deviceId: 'r1' }); reads.length = 0;
  const start = app.states.length, files = app.states.at(-1).files;
  await app.handle({ action: 'compareFile', deviceId: 'r1', tab: 'files', name: 'TEST.JBI', names: ['UNTOUCHED.DAT'], types: ['DAT'] });
  assert.deepEqual(app.notices, []); assert.deepEqual(reads, ['TEST.JBI']);
  assert.ok(app.states.slice(start).every(state => !state.showTab), 'row comparison must not change the tab or clear selection');
  assert.ok(app.states.slice(start).every(state => JSON.stringify(state.files) === JSON.stringify(files)), 'other project entries must remain throughout comparison');
  assert.ok(app.states.slice(start).some(state => state.comparingFile === 'TEST.JBI' && state.busy));
  const state = app.states.at(-1);
  assert.equal(state.comparingFile, undefined);
  assert.deepEqual(state.comparison.files.map(item => [item.name, item.status]), [['TEST.JBI', 'changed']]);
  assert.equal(app.calls.filter(call => call[0] === 'vscode.diff').length, 0);
  assert.equal(f.writes(), 0);
});

test('project file row comparisons update and extend one report while keeping unrelated results and snapshots', async t => {
  const f = await fixture(t), reads = [], download = f.client.download;
  await fs.writeFile(path.join(f.project.folder(), 'TEST.JBI'), job(1));
  await fs.writeFile(path.join(f.project.folder(), 'OTHER.JBI'), job(2));
  f.remote.set('OTHER.JBI', job(2));
  f.client.download = async (...args) => { reads.push(args[0]); return download(...args); };
  const app = await workspaceHarness(t, { folders: [f.root], client: f.client, storage: path.join(f.root, 'test-storage') });
  await app.show(); await app.handle({ action: 'connect', deviceId: 'r1' });
  await app.handle({ action: 'compare', deviceId: 'r1', types: ['JBI'] });
  const before = app.states.at(-1).comparison;
  await fs.writeFile(path.join(f.project.folder(), 'TEST.JBI'), job(3)); reads.length = 0;
  await app.handle({ action: 'compareFile', deviceId: 'r1', tab: 'files', name: 'TEST.JBI' });
  let report = app.states.at(-1).comparison;
  assert.deepEqual(app.notices, []); assert.deepEqual(reads, ['TEST.JBI']);
  assert.equal(report.id, before.id);
  assert.equal(report.files.find(item => item.name === 'TEST.JBI').status, 'changed');
  assert.deepEqual(report.files.find(item => item.name === 'OTHER.JBI'), before.files.find(item => item.name === 'OTHER.JBI'));
  assert.deepEqual(await fs.readFile(before.files.find(item => item.name === 'TEST.JBI').offlineSnapshot), job(1));
  await fs.writeFile(path.join(f.project.folder(), 'NEW.DAT'), 'new'); f.remote.set('NEW.DAT', Buffer.from('new')); reads.length = 0;
  const previous = report;
  await app.handle({ action: 'compareFile', deviceId: 'r1', tab: 'files', name: 'NEW.DAT', types: ['JBI'] });
  report = app.states.at(-1).comparison;
  assert.deepEqual(app.notices, []); assert.deepEqual(reads, ['NEW.DAT']);
  assert.equal(report.id, before.id); assert.deepEqual(report.types, ['JBI', 'DAT']);
  assert.equal(report.files.find(item => item.name === 'NEW.DAT').status, 'equal');
  for (const item of previous.files) assert.deepEqual(report.files.find(row => row.name === item.name), item);
  assert.deepEqual(app.states.at(-1).history.find(item => item.id === report.id).files, JSON.parse(JSON.stringify(report.files)));
  await assert.rejects(f.service.refreshComparedFile(f.client, before, 'NEW.DAT'), /Ungültiger Dateivergleich/);
});

test('project file row comparison keeps unrelated results on read failure and recovers in the same row', async t => {
  const f = await fixture(t), download = f.client.download;
  await fs.writeFile(path.join(f.project.folder(), 'TEST.JBI'), job(1));
  await fs.writeFile(path.join(f.project.folder(), 'NEW.DAT'), 'new'); f.remote.set('NEW.DAT', Buffer.from('new'));
  const app = await workspaceHarness(t, { folders: [f.root], client: f.client, storage: path.join(f.root, 'test-storage') });
  await app.show(); await app.handle({ action: 'connect', deviceId: 'r1' });
  await app.handle({ action: 'compareFile', deviceId: 'r1', tab: 'files', name: 'TEST.JBI' });
  const before = app.states.at(-1).comparison, start = app.states.length;
  f.client.download = async () => { throw Error('Read failed'); };
  await app.handle({ action: 'compareFile', deviceId: 'r1', tab: 'files', name: 'NEW.DAT' });
  const failed = app.states.at(-1).comparison;
  assert.equal(failed.id, before.id); assert.equal(failed.state, 'partial');
  assert.deepEqual(failed.files[0], before.files[0]);
  assert.equal(failed.files[1].status, 'error'); assert.equal(failed.files[1].error, 'Read failed');
  f.client.download = download;
  await app.handle({ action: 'compareFile', deviceId: 'r1', tab: 'files', name: 'NEW.DAT' });
  const state = app.states.at(-1);
  assert.equal(state.comparison.id, before.id); assert.equal(state.comparison.state, 'complete');
  assert.deepEqual(state.comparison.files[0], before.files[0]);
  assert.equal(state.comparison.files[1].status, 'equal'); assert.equal(state.comparison.files[1].error, undefined);
  assert.equal(state.comparingFile, undefined); assert.equal(state.busy, false);
  assert.ok(app.states.slice(start).every(update => !update.showTab)); assert.deepEqual(app.notices, []);
});

test('cancelling a project file row comparison clears progress without replacing previous results', async t => {
  const f = await fixture(t), download = f.client.download;
  await fs.writeFile(path.join(f.project.folder(), 'TEST.JBI'), job(1));
  const app = await workspaceHarness(t, { folders: [f.root], client: f.client, storage: path.join(f.root, 'test-storage') });
  await app.show(); await app.handle({ action: 'connect', deviceId: 'r1' });
  await app.handle({ action: 'compareFile', deviceId: 'r1', tab: 'files', name: 'TEST.JBI' });
  const before = app.states.at(-1).comparison, start = app.states.length;
  f.client.download = async (...args) => { await app.handle({ action: 'cancel', deviceId: 'r1' }); return download(...args); };
  await app.handle({ action: 'compareFile', deviceId: 'r1', tab: 'files', name: 'TEST.JBI' });
  const state = app.states.at(-1);
  assert.deepEqual(state.comparison, before); assert.equal(state.comparingFile, undefined); assert.equal(state.busy, false);
  assert.match(state.message, /abgebrochen/); assert.ok(app.states.slice(start).every(update => !update.showTab));
  assert.deepEqual(state.history.find(item => item.id === before.id).files, JSON.parse(JSON.stringify(before.files)));
  assert.equal(f.writes(), 0);
});

test('online picker downloads only chosen files and cancellation downloads nothing', async t => {
  for (const chosen of [undefined, [], [{ label: 'ONLY.DAT' }]]) {
    const f = await fixture(t), reads = [], download = f.client.download;
    f.remote.set('ONLY.DAT', Buffer.from('online')); f.remote.set('OTHER.DAT', Buffer.from('other'));
    f.client.download = async (...args) => { reads.push(args[0]); return download(...args); };
    let picks = 0;
    const app = await workspaceHarness(t, { folders: [f.root], client: f.client, storage: path.join(f.root, 'test-storage'), picker: async (items, options) => {
      picks++; assert.deepEqual(Array.from(items, i => i.label), ['ONLY.DAT', 'OTHER.DAT']); assert.equal(options.canPickMany, true); return chosen;
    } });
    await app.show(); await app.handle({ action: 'connect', deviceId: 'r1' }); reads.length = 0;
    await app.handle({ action: 'downloadPick', deviceId: 'r1', types: ['DAT'], names: ['TEST.JBI'] });
    assert.deepEqual(app.notices, []); assert.equal(picks, 1);
    assert.deepEqual(reads, chosen?.length ? ['ONLY.DAT'] : []);
    assert.deepEqual([...(await localFiles(f.project.folder())).keys()], chosen?.length ? ['ONLY.DAT'] : []);
    if (chosen?.length) assert.equal(await fs.readFile(path.join(f.project.folder(), 'ONLY.DAT'), 'utf8'), 'online');
  }
});

test('single-file download ignores unrelated type filters and keeps a local backup', async t => {
  const f = await fixture(t), reads = [], download = f.client.download;
  await fs.writeFile(path.join(f.project.folder(), 'TEST.JBI'), job(2));
  f.client.download = async (...args) => { reads.push(args[0]); return download(...args); };
  const app = await workspaceHarness(t, { folders: [f.root], client: f.client, storage: path.join(f.root, 'test-storage'), confirmation: async () => 'Laden' });
  await app.show(); await app.handle({ action: 'connect', deviceId: 'r1' }); reads.length = 0;
  await app.handle({ action: 'download', deviceId: 'r1', names: ['TEST.JBI'], types: [] });
  assert.deepEqual(app.notices, []); assert.deepEqual(reads, ['TEST.JBI']);
  assert.deepEqual(await fs.readFile(path.join(f.project.folder(), 'TEST.JBI')), job(1));
  const report = app.states.at(-1).history.find(item => item.kind === 'download');
  assert.deepEqual(await fs.readFile(report.files[0].backup), job(2));
});
test('creating robots always allocates a new ID even if the form carries a previous device ID', async t => {
  const f = await fixture(t), app = await workspaceHarness(t, { folders: [f.root], storage: path.join(f.root, 'test-storage') });
  await app.show(); const original = JSON.parse(JSON.stringify(app.project.device()));
  for (let n = 2; n <= 3; n++) {
    await app.handle({ action: 'saveDevice', mode: 'create', deviceId: app.project.activeId, device: { ...device, id: original.id, name: `Robot ${n}`, host: `127.0.0.${n}`, folder: `robots/r${n}`, readOnly: true } });
    assert.deepEqual(app.notices, []); assert.equal(app.project.data.devices.length, n); assert.notEqual(app.project.activeId, original.id);
    assert.deepEqual(app.project.device(original.id), original); assert.equal(new Set(app.project.data.devices.map(d => d.id)).size, n);
  }
  const saved = JSON.parse(await fs.readFile(path.join(f.root, 'proinform.project.json'), 'utf8'));
  assert.deepEqual(saved, JSON.parse(JSON.stringify(app.project.data)));
});

test('editing a robot preserves all other devices and rejects missing targets or ambiguous save modes', async t => {
  const f = await fixture(t); await f.project.saveDevice({ ...device, id: 'r2', name: 'Robot 2', host: '127.0.0.2', folder: 'robots/r2', watches: ['B9'], installedOptions: ['test-option'] });
  const app = await workspaceHarness(t, { folders: [f.root], storage: path.join(f.root, 'test-storage') }); await app.show();
  const first = JSON.parse(JSON.stringify(app.project.device('r1'))), second = JSON.parse(JSON.stringify(app.project.device('r2')));
  await app.handle({ action: 'saveDevice', mode: 'edit', deviceId: 'r2', device: { id: 'r2', name: 'Renamed' } });
  assert.deepEqual(app.notices, []); assert.equal(app.project.data.devices.length, 2); assert.deepEqual(app.project.device('r1'), first);
  assert.deepEqual(app.project.device('r2'), { ...second, name: 'Renamed' });
  const before = await fs.readFile(path.join(f.root, 'proinform.project.json'), 'utf8');
  for (const request of [{ mode: 'edit', device: { ...device, id: 'missing' } }, { mode: 'edit', device: { name: 'Missing ID' } }, { device: { ...device } }, { mode: 'unexpected', device: { ...device } }]) {
    const notices = app.notices.length; await app.handle({ action: 'saveDevice', ...request });
    assert.equal(app.notices.length, notices + 1); assert.equal(await fs.readFile(path.join(f.root, 'proinform.project.json'), 'utf8'), before);
  }
});

async function emptyProjects(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pid-workspace-')); t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const roots = ['old', 'chosen', 'unrelated'].map(name => path.join(dir, name));
  for (const root of roots) { await fs.mkdir(root); await new StudioProject().create(root, path.basename(root)); }
  return roots;
}

test('opening a Studio project opens its actual folder and restores Studio after the host restarts', async t => {
  const [old, chosen] = await emptyProjects(t), global = new Map();
  const first = await workspaceHarness(t, { folders: [old], global }); await first.show(); first.choose(path.join(chosen, 'proinform.project.json'));
  await first.handle({ action: 'openProject' });
  const request = first.calls.find(([name]) => name === 'vscode.openFolder');
  assert.ok(request, 'opening project metadata must also open its VS Code folder'); assert.equal(request[1].fsPath, chosen); assert.equal(request[2].forceReuseWindow, true);
  assert.equal(first.state.get('studio.projectRoot'), old, 'do not store the selected project in the previous workspace');
  assert.equal(first.project.root, old, 'cancelled folder switches must leave the previous project selected');
  assert.equal(global.size, 1, 'persist the Studio view request across the extension-host restart');
  const restarted = await workspaceHarness(t, { folders: [chosen], global });
  for (let i = 0; i < 100 && restarted.panels() === 0; i++) await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(restarted.project.root, chosen); assert.equal(restarted.panels(), 1); assert.equal(global.size, 0); assert.equal(restarted.notices.length, 0);
});

test('startup opens a project with its last robot deleted and reports the removal once without blocking', async t => {
  const f = await fixture(t);
  await fs.rm(f.project.robotFolder(), { recursive: true });
  const app = await workspaceHarness(t, { folders: [f.root] }); await app.show();
  assert.equal(app.project.root, await fs.realpath(f.root));
  assert.deepEqual(app.project.data.devices, []);
  assert.equal(app.states.at(-1).projectName, 'Test');
  assert.equal(app.states.at(-1).activeId, undefined);
  assert.deepEqual(app.information, ['Ein Roboter wurde entfernt: Robot 1. Die Projektdatei wurde aktualisiert.']);
  assert.deepEqual(app.notices, []);
  await app.handle({ action: 'refresh' }); await app.show();
  assert.equal(app.information.length, 1);
  assert.equal(app.states.at(-1).busy, false);
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(f.root, 'proinform.project.json'), 'utf8')).devices, []);
});

test('manual opening in the same workspace repairs deleted robots and shows one notification', async t => {
  const [old, chosen] = await emptyProjects(t);
  const target = new StudioProject(); await target.open(chosen);
  await target.saveDevice(device); const deleted = target.device();
  await target.saveDevice({ ...device, id: 'r2', name: 'Robot 2', folder: 'Robots/Robot 2/Data', readOnly: true });
  await fs.rm(target.robotFolder(deleted), { recursive: true });
  const app = await workspaceHarness(t, { folders: [path.dirname(old)], remembered: old }); await app.show();
  app.choose(path.join(chosen, 'proinform.project.json')); await app.handle({ action: 'openProject' });
  assert.equal(app.project.root, await fs.realpath(chosen));
  assert.deepEqual(app.project.data.devices.map(d => d.id), ['r2']);
  assert.equal(app.states.at(-1).activeId, 'r2');
  assert.equal(app.information.length, 1); assert.match(app.information[0], /Ein Roboter wurde entfernt: Robot 1/);
  assert.deepEqual(app.notices, []);
  await app.handle({ action: 'openProject' });
  assert.equal(app.information.length, 1);
  assert.equal(app.states.at(-1).busy, false);
});

test('folder-switch preflight defers manifest repair and the single combined notification until restart', async t => {
  const [old, chosen] = await emptyProjects(t), global = new Map();
  const target = new StudioProject(); await target.open(chosen);
  await target.saveDevice(device);
  await target.saveDevice({ ...device, id: 'r2', name: 'Robot 2', folder: 'Robots/Robot 2/Data' });
  for (const device of target.data.devices) await fs.rm(target.robotFolder(device), { recursive: true });
  const manifest = path.join(chosen, 'proinform.project.json'), original = await fs.readFile(manifest, 'utf8');
  const first = await workspaceHarness(t, { folders: [old], global }); await first.show(); first.choose(manifest);
  await first.handle({ action: 'openProject' });
  assert.ok(first.calls.some(([name]) => name === 'vscode.openFolder'));
  assert.equal(first.project.root, old);
  assert.equal(await fs.readFile(manifest, 'utf8'), original);
  assert.deepEqual(first.notices, []); assert.deepEqual(first.information, []);
  const restarted = await workspaceHarness(t, { folders: [chosen], global }); await restarted.show();
  assert.equal(restarted.project.root, chosen); assert.deepEqual(restarted.project.data.devices, []);
  assert.deepEqual(restarted.information, ['2 Roboter wurden entfernt: Robot 1, Robot 2. Die Projektdatei wurde aktualisiert.']);
  assert.deepEqual(restarted.notices, []);
  assert.deepEqual(JSON.parse(await fs.readFile(manifest, 'utf8')).devices, []);
});

test('repair respects unsaved project JSON in the editor', async t => {
  const f = await fixture(t), app = await workspaceHarness(t, { folders: [f.root] }); await app.show();
  const manifest = path.join(f.root, 'proinform.project.json'), original = await fs.readFile(manifest, 'utf8');
  await fs.rm(f.project.robotFolder(), { recursive: true });
  app.vscode.workspace.textDocuments.push({ uri: app.vscode.Uri.file(manifest), isDirty: true });
  app.choose(manifest); await app.handle({ action: 'openProject' });
  assert.equal(await fs.readFile(manifest, 'utf8'), original);
  assert.deepEqual(app.information, []);
  assert.match(app.notices[0], /ungespeicherte Änderungen/);
  assert.equal(app.project.device().id, 'r1');
});

test('an empty window opens the selected project folder; matching and enclosing workspaces do not reload', async t => {
  const [old, chosen] = await emptyProjects(t);
  for (const folders of [[], [chosen], [path.dirname(chosen)], [old, chosen]]) {
    const app = await workspaceHarness(t, { folders }); await app.show(); app.choose(path.join(chosen, 'proinform.project.json')); await app.handle({ action: 'openProject' });
    assert.equal(app.notices.length, 0);
    assert.equal(app.calls.filter(([name]) => name === 'vscode.openFolder').length, folders.length ? 0 : 1);
    if (folders.length) { assert.equal(app.project.root, chosen); assert.equal(app.state.get('studio.projectRoot'), chosen); assert.ok(app.calls.some(([name]) => name === 'workbench.view.explorer')); }
  }
});

test('cancelled and invalid selections preserve the current workspace and project', async t => {
  const [old, chosen] = await emptyProjects(t), app = await workspaceHarness(t, { folders: [old] }); await app.show();
  await app.handle({ action: 'openProject' }); assert.equal(app.calls.length, 0);
  app.choose(path.join(chosen, 'wrong.json')); await app.handle({ action: 'openProject' }); assert.match(app.notices.at(-1), /proinform.project.json/);
  await fs.writeFile(path.join(chosen, 'proinform.project.json'), '{broken'); app.choose(path.join(chosen, 'proinform.project.json')); await app.handle({ action: 'openProject' });
  assert.equal(app.calls.length, 0); assert.equal(app.project.root, old); assert.equal(app.state.get('studio.projectRoot'), old); assert.equal(app.global.size, 0);
});

test('startup chooses the current workspace instead of a stale project remembered for another folder', async t => {
  const [old, chosen, unrelated] = await emptyProjects(t);
  const app = await workspaceHarness(t, { folders: [chosen], remembered: old }); await app.show(); assert.equal(app.project.root, chosen); assert.equal(app.calls.length, 0);
  const multi = await workspaceHarness(t, { folders: [old, chosen], remembered: chosen }); await multi.show(); assert.equal(multi.project.root, chosen);
  const noManifest = path.join(unrelated, 'plain'); await fs.mkdir(noManifest);
  const plain = await workspaceHarness(t, { folders: [noManifest], remembered: old }); await plain.show(); assert.equal(plain.project.root, undefined); assert.equal(plain.calls.length, 0);
});

test('creating a project opens its new folder without replacing the previous workspace memory', async t => {
  const [old, chosen] = await emptyProjects(t), destination = path.join(chosen, 'new'); await fs.mkdir(destination);
  const app = await workspaceHarness(t, { folders: [old] }); await app.show(); app.choose(destination); await app.handle({ action: 'newProject' });
  assert.equal(app.notices.length, 0); assert.equal(JSON.parse(await fs.readFile(path.join(destination, 'proinform.project.json'), 'utf8')).name, 'New project');
  assert.equal(app.calls.find(([name]) => name === 'vscode.openFolder')[1].fsPath, destination); assert.equal(app.state.get('studio.projectRoot'), old);
});

test('Studio releases action lock while an error notification remains open', async () => {
  const vm = require('node:vm');
  const { createRequire } = require('node:module');
  const { EventEmitter } = require('node:events');
  const source = path.resolve(__dirname, '../src/studio.js');
  const realRequire = createRequire(source);
  const project = new EventEmitter();
  project.device = () => undefined;
  let attempts = 0;
  project.open = async () => { attempts++; throw new Error('Mehrdeutige Datei im Geräteordner: 0_ROB_MAIN.JBI.'); };
  const feature = () => ({ view() {}, pause() {}, reset() {}, dispose() {} });
  const commands = new Map(), states = [], notices = [];
  let handle;
  const disposable = { dispose() {} };
  const vscode = {
    EventEmitter: class { fire() {} dispose() {} }, StatusBarAlignment: { Left: 1 }, ViewColumn: { One: 1 },
    Uri: { joinPath: (_, name) => name },
    window: {
      createOutputChannel: () => ({ ...disposable, appendLine() {} }),
      createStatusBarItem: () => ({ ...disposable, show() {} }),
      registerTreeDataProvider: () => disposable,
      showErrorMessage: message => { notices.push(message); return new Promise(() => {}); },
      createWebviewPanel: () => ({ webview: { asWebviewUri: uri => uri, postMessage: value => states.push(value.state), onDidReceiveMessage: fn => { handle = fn; } }, onDidDispose() {} }),
    },
    workspace: { isTrusted: true, textDocuments: [], registerTextDocumentContentProvider: () => disposable, getConfiguration: () => ({ get: () => false }) },
    commands: { registerCommand: (name, fn) => { commands.set(name, fn); return disposable; } },
  };
  const loaded = { exports: {} };
  vm.runInNewContext(await fs.readFile(source, 'utf8'), {
    module: loaded, setInterval: () => ({ unref() {} }), clearInterval() {},
    require: name => name === './studio-project' ? { currentProject: project } : name === './studio-engineering' ? { createEngineering: feature } : name === './studio-robot' ? { createRobotTools: feature } : realRequire(name),
  }, { filename: source });
  loaded.exports.registerStudio({ subscriptions: [], workspaceState: { get() {} }, extensionUri: 'test' }, vscode);
  await commands.get('inform.studio.open')();
  project.root = 'test-project';
  // Leave the notification unresolved, just as a dismissed toast can remain in the notification center.
  void handle({ action: 'refresh' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(notices.length, 1);
  assert.equal(states.at(-1).busy, false, 'an open error notification must not hold the action lock');
  void handle({ action: 'refresh' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(attempts, 2, 'the next action must reach the host');
});
async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'proinform-studio-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const project = new StudioProject(); await project.create(root, 'Test'); await project.saveDevice(device);
  const storage = path.join(root, '.inform-studio');
  const service = new StudioService({ device, root: project.folder(), storage });
  const remote = new Map([['TEST.JBI', job(1)]]); let writes = 0;
  const client = { list: async type => [...remote.keys()].filter(name => name.endsWith(type)), download: async name => { if (!remote.has(name)) throw new Error('Nicht gefunden'); return Buffer.from(remote.get(name)); }, upload: async (name, bytes) => { writes++; remote.set(name, Buffer.from(bytes)); } };
  return { root, project, service, remote, client, writes: () => writes };
}

test('custom instructions persist per robot, normalize names and reject invalid lists without changing the project', async t => {
  const { project, root } = await fixture(t);
  await project.saveDevice({ ...project.device(), customInstructions: [' pstart ', 'PSTART', 'pwait', 'MY_CMD$'] });
  await project.saveDevice({ ...device, id: 'r2', name: 'Robot 2', folder: 'robots/r2' });
  const reopened = new StudioProject(); await reopened.open(root);
  assert.deepEqual(reopened.device('r1').customInstructions, ['PSTART', 'PWAIT', 'MY_CMD$']);
  assert.deepEqual(reopened.device('r2').customInstructions, []);
  await reopened.saveDevice({ ...reopened.device('r1'), name: 'Renamed' });
  assert.deepEqual(reopened.device('r1').customInstructions, ['PSTART', 'PWAIT', 'MY_CMD$']);
  const manifest = path.join(root, 'proinform.project.json'), before = await fs.readFile(manifest, 'utf8');
  for (const customInstructions of ['ARCON', ['ARCON V=10'], [null], [''], Array(257).fill('ARCON')]) {
    await assert.rejects(reopened.saveDevice({ ...reopened.device('r1'), customInstructions }), /Zusätzliche INFORM-Befehle/);
    assert.equal(await fs.readFile(manifest, 'utf8'), before);
  }
  await reopened.saveDevice({ ...reopened.device('r1'), customInstructions: [] });
  await reopened.open(root);
  assert.deepEqual(reopened.device('r1').customInstructions, []);
});

test('device properties save and clear custom instructions without affecting other robots', async t => {
  const f = await fixture(t);
  await f.project.saveDevice({ ...device, id: 'r2', name: 'Robot 2', folder: 'robots/r2', customInstructions: ['SETLOAD'] });
  const app = await workspaceHarness(t, { folders: [f.root] }); await app.show();
  await app.handle({ action: 'saveDevice', mode: 'edit', device: { id: 'r1', customInstructions: ['pstart', 'PWAIT'] } });
  assert.deepEqual(app.notices, []);
  assert.deepEqual(app.project.device('r1').customInstructions, ['PSTART', 'PWAIT']);
  assert.deepEqual(app.project.device('r2').customInstructions, ['SETLOAD']);
  await app.handle({ action: 'saveDevice', mode: 'edit', device: { id: 'r1', customInstructions: [] } });
  assert.deepEqual(app.project.device('r1').customInstructions, []);
});

test('project validates device boundaries, overlapping roots and read-only defaults', () => {
  const validate = devices => validateProject({ version: 1, name: 'X', devices });
  assert.throws(() => validate([device, { ...device, id: 'r2', folder: 'robots/r1/nested' }]), /überlappen/);
  assert.throws(() => validate([device, { ...device, id: 'r2', folder: 'robots/./r1' }]), /überlappen/);
  for (const folder of ['../robot', '/robot', 'C:/robot', 'backups/robot']) assert.throws(() => validate([{ ...device, folder }]));
  assert.equal(validate([{ ...device, readOnly: undefined }]).devices[0].readOnly, true);
  assert.throws(() => validate([{ ...device, host: 'bad' }]));
});

test('two devices retain identical job names in isolated source indexes; backups excluded', async t => {
  const { project } = await fixture(t);
  await fs.writeFile(path.join(project.folder(), 'TEST.JBI'), job(1));
  const first = project.folder();
  await project.saveDevice({ ...device, id: 'r2', folder: 'robots/r2', name: 'Robot 2' });
  await fs.writeFile(path.join(project.folder(), 'TEST.JBI'), job(2));
  await fs.mkdir(path.join(first, 'backups')); await fs.writeFile(path.join(first, 'backups', 'TEST.JBI'), job(99));
  await fs.mkdir(path.join(first, 'Backup')); await fs.writeFile(path.join(first, 'Backup', 'TEST.JBI'), job(98));
  for (const [root, value] of [[first, 1], [project.folder(), 2]]) {
    const files = await localFiles(root, ['JBI']); assert.equal(files.size, 1);
    const index = buildProjectIndex(await Promise.all([...files.values()].map(async file => ({ path: file, text: await fs.readFile(file, 'utf8') }))));
    assert.equal(index.jobs.size, 1); assert.equal(index.jobs.get('TEST').path, path.join(root, 'TEST.JBI'));
    assert.ok((await fs.readFile(index.jobs.get('TEST').path, 'utf8')).includes(`I000 ${value}`));
  }
  await fs.mkdir(path.join(first, 'nested')); await fs.writeFile(path.join(first, 'nested', 'test.jbi'), job(3));
  await assert.rejects(localFiles(first), /Mehrdeutig/);
});

test('session cancellation, stale status, disconnect and window endpoint locks', async () => {
  let release;
  const session = new RobotSession(device, () => ({ list: () => new Promise(resolve => { release = resolve; }) }), async () => async () => {});
  const connecting = session.connect();
  await new Promise(resolve => setImmediate(resolve));
  await assert.rejects(session.run('Second', () => {}), /bereits/);
  session.disconnect(); release([]); await connecting; assert.equal(session.state, 'offline');
  session.state = 'online'; session.lastSeen = '2000-01-01T00:00:00Z'; assert.equal(session.snapshot().state, 'unknown');
  const unlock = await endpointLock('127.0.0.2', 10441);
  try { await assert.rejects(endpointLock('127.0.0.2', 10441), /anderen Fenster/); } finally { await unlock(); }
  const again = await endpointLock('127.0.0.2', 10441); await again(); session.dispose();
});

test('Windows endpoint lock survives excluded TCP ports while excluding other windows', { skip: process.platform !== 'win32' }, async t => {
  const net = require('node:net');
  const listen = net.Server.prototype.listen;
  t.mock.method(net.Server.prototype, 'listen', function (options, ...args) {
    if (options.port) {
      process.nextTick(() => this.emit('error', Object.assign(new Error('Excluded port'), { code: 'EACCES' })));
      return this;
    }
    return listen.call(this, options, ...args);
  });
  const unlock = await endpointLock('192.0.2.82', 10041);
  try {
    await assert.rejects(endpointLock('192.0.2.82', 10041), /anderen Fenster/);
    const other = await endpointLock('192.0.2.90', 10041);
    await other();
  } finally { await unlock(); }
  const again = await endpointLock('192.0.2.82', 10041);
  await again();
});

test('Windows endpoint lock preserves legacy TCP conflicts and releases its pipe on failure', { skip: process.platform !== 'win32' }, async t => {
  const net = require('node:net');
  const listen = net.Server.prototype.listen;
  let tcpError = 'EADDRINUSE';
  t.mock.method(net.Server.prototype, 'listen', function (options, ...args) {
    if (options.port) {
      process.nextTick(() => this.emit('error', Object.assign(new Error(tcpError), { code: tcpError })));
      return this;
    }
    return listen.call(this, options, ...args);
  });
  await assert.rejects(endpointLock('192.0.2.83', 10041), /anderen Fenster/);
  tcpError = 'EMFILE';
  await assert.rejects(endpointLock('192.0.2.83', 10041), /EMFILE/);
  tcpError = 'EACCES';
  const unlock = await endpointLock('192.0.2.83', 10041);
  await unlock();
});

test('cancelled transfers preserve reachability without refreshing stale evidence', async t => {
  const session = new RobotSession(device, () => ({ list: async () => [] }), async () => async () => {});
  t.after(() => session.dispose());
  await session.connect();
  for (const stale of [false, true]) {
    if (stale) session.lastSeen = '2000-01-01T00:00:00Z';
    const lastSeen = session.lastSeen;
    let started;
    const ready = new Promise(resolve => { started = resolve; });
    const transfer = session.run('Datei senden', (_, signal) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('Aktion abgebrochen.')), { once: true });
      started();
    }));
    await ready;
    session.cancel();
    await assert.rejects(transfer, /abgebrochen/);
    assert.equal(session.snapshot().state, stale ? 'unknown' : 'online');
    assert.equal(session.lastSeen, lastSeen);
    assert.equal(session.connected, true);
    assert.equal(session.busy, false);
    assert.equal(session.operation, '');
    assert.match(session.error, /abgebrochen/);
  }
});

test('controller rejections confirm reachability but transport errors do not', async t => {
  const rejection = Object.assign(new Error('Dateitransfer abgewiesen'), { controller: true });
  const session = new RobotSession(device, () => ({ list: async () => { throw rejection; } }), async () => async () => {});
  t.after(() => session.dispose());
  await assert.rejects(session.connect(), error => error === rejection);
  assert.equal(session.snapshot().state, 'online');
  session.lastSeen = '2000-01-01T00:00:00Z';
  await assert.rejects(session.run('Datei senden', async () => { throw rejection; }), error => error === rejection);
  assert.equal(session.snapshot().state, 'online');
  assert.equal(session.error, rejection.message);
  const lastSeen = session.lastSeen;
  await assert.rejects(session.run('Datei senden', async () => { throw new Error('HSES-Zeitüberschreitung'); }), /Zeitüberschreitung/);
  assert.equal(session.snapshot().state, 'unknown');
  assert.equal(session.lastSeen, lastSeen);
  await assert.rejects(session.run('Datei senden', async () => { session.disconnect(); throw rejection; }), error => error === rejection);
  assert.equal(session.snapshot().state, 'offline');
  assert.equal(session.connected, false);
});

test('comparison preserves raw bytes and originals, records one-sided files', async t => {
  const { project, service, client, remote, writes } = await fixture(t);
  const local = path.join(project.folder(), 'TEST.JBI'); await fs.writeFile(local, job(2));
  await fs.writeFile(path.join(project.folder(), 'LOCAL.DAT'), Buffer.from([0xff, 0x82])); remote.set('REMOTE.DAT', Buffer.from([0x81, 0]));
  const result = await service.compare(client, ['JBI', 'DAT']);
  assert.equal(result.state, 'complete'); assert.equal(writes(), 0);
  assert.deepEqual(result.files.map(item => [item.name, item.status]), [['LOCAL.DAT', 'offline-only'], ['REMOTE.DAT', 'online-only'], ['TEST.JBI', 'changed']]);
  assert.deepEqual(await fs.readFile(local), job(2));
});

test('prepared upload backs up, verifies readback and refuses replay', async t => {
  const { project, service, client, remote, writes } = await fixture(t);
  await fs.writeFile(path.join(project.folder(), 'TEST.JBI'), job(2));
  const plan = await service.prepare(client, ['TEST.JBI']); assert.equal(writes(), 0);
  assert.deepEqual(await fs.readFile(plan.files[0].backup), job(1));
  await service.apply(client, plan); assert.equal(plan.state, 'verified'); assert.deepEqual(remote.get('TEST.JBI'), job(2));
  await assert.rejects(service.apply(client, plan), /Transferplan/); assert.equal(writes(), 1);
});

test('read-only profile, changed local or changed robot block prepared writes', async t => {
  for (const mode of ['readOnly', 'local', 'remote', 'snapshot']) {
    const { project, service, client, remote, writes } = await fixture(t);
    const file = path.join(project.folder(), 'TEST.JBI'); await fs.writeFile(file, job(2));
    const plan = await service.prepare(client, ['TEST.JBI']);
    if (mode === 'readOnly') service.device.readOnly = true;
    if (mode === 'local') await fs.writeFile(file, job(3));
    if (mode === 'remote') remote.set('TEST.JBI', job(3));
    if (mode === 'snapshot') await fs.writeFile(plan.files[0].payload, job(3));
    await assert.rejects(service.apply(client, plan)); assert.equal(writes(), 0);
  }
});

test('uncertain upload is recorded and remaining files are not transferred', async t => {
  const { project, service, client, writes } = await fixture(t);
  await fs.writeFile(path.join(project.folder(), 'TEST.JBI'), job(2));
  await fs.writeFile(path.join(project.folder(), 'OTHER.DAT'), 'other');
  const plan = await service.prepare(client, ['TEST.JBI', 'OTHER.DAT']);
  client.upload = async () => { throw new Error('Timeout after send'); };
  await assert.rejects(service.apply(client, plan), /Timeout/);
  assert.equal(plan.state, 'failed'); assert.equal(plan.files[0].state, 'uncertain'); assert.equal(plan.files[1].state, 'prepared');
  const reports = await service.history(); assert.equal(reports[0].files[0].state, 'uncertain'); assert.equal(writes(), 0);
});

test('download needs expected local hash, backs up originals and preserves dirty documents', async t => {
  const { project, service, client } = await fixture(t);
  const file = path.join(project.folder(), 'TEST.JBI'); await fs.writeFile(file, job(2));
  await assert.rejects(service.download(client, ['TEST.JBI']), /Lokaler Stand/);
  const expected = new Map([['TEST.JBI', hash(job(2))]]);
  service.dirty = () => true; await assert.rejects(service.download(client, ['TEST.JBI'], undefined, expected), /ungespeicherte/);
  service.dirty = () => false;
  const report = await service.download(client, ['TEST.JBI'], undefined, expected);
  assert.deepEqual(await fs.readFile(report.files[0].backup), job(2)); assert.deepEqual(await fs.readFile(file), job(1));
});

async function rowFixture(t, direction) {
  const f = await fixture(t), file = path.join(f.project.folder(), 'TEST.JBI'); await fs.writeFile(file, job(2));
  const report = await f.service.compare(f.client, ['JBI']);
  const args = { direction, report, reportId: report.id, name: 'TEST.JBI', device: f.project.device(), service: f.service,
    session: { run: async (_, fn) => fn(f.client, new AbortController().signal) }, checkCurrent() {} };
  return { ...f, file, args };
}

test('comparison row actions transfer exactly one file directly and preserve backups', async t => {
  for (const direction of ['download', 'upload']) {
    const f = await rowFixture(t, direction); f.remote.set('OTHER.DAT', Buffer.from('untouched'));
    assert.equal((await transferComparedFile(f.args)).outcome, 'transferred');
    assert.deepEqual(f.remote.get('OTHER.DAT'), Buffer.from('untouched'));
    const result = (await f.service.history()).find(r => r.kind === direction);
    assert.equal(result.files.length, 1); assert.deepEqual(await fs.readFile(result.files[0].backup), job(direction === 'upload' ? 1 : 2));
    assert.deepEqual(await fs.readFile(f.file), job(direction === 'upload' ? 2 : 1));
    assert.deepEqual(f.remote.get('TEST.JBI'), job(direction === 'upload' ? 2 : 1)); assert.equal(f.writes(), direction === 'upload' ? 1 : 0);
  }
});

test('one-sided comparison rows permit only a transfer from the existing side', async t => {
  for (const direction of ['download', 'upload']) {
    const f = await rowFixture(t, direction);
    if (direction === 'download') await fs.unlink(f.file); else f.remote.delete('TEST.JBI');
    f.args.report = await f.service.compare(f.client, ['JBI']); f.args.reportId = f.args.report.id;
    await assert.rejects(transferComparedFile({ ...f.args, direction: direction === 'download' ? 'upload' : 'download' }), /Richtung/);
    assert.equal((await transferComparedFile(f.args)).outcome, 'transferred');
    assert.deepEqual(await fs.readFile(f.file), f.remote.get('TEST.JBI'));
  }
});

test('row transfers reject stale reports, changed snapshots, read-only writes and cancelled actions', async t => {
  for (const mode of ['report', 'snapshot', 'readOnly', 'cancel']) {
    const f = await rowFixture(t, mode === 'snapshot' ? 'download' : 'upload');
    if (mode === 'report') f.args.reportId = 'stale';
    if (mode === 'snapshot') await fs.writeFile(f.args.report.files[0].onlineSnapshot, 'corrupted');
    if (mode === 'readOnly') f.args.device.readOnly = true;
    if (mode === 'cancel') f.args.checkCurrent = () => { throw Error('Cancelled'); };
    await assert.rejects(transferComparedFile(f.args));
    assert.equal(f.writes(), 0); assert.deepEqual(await fs.readFile(f.file), job(2)); assert.deepEqual(f.remote.get('TEST.JBI'), job(1));
  }
});

test('direct row transfers recheck file changes, dirty documents and cancellation at execution', async t => {
  for (const direction of ['download', 'upload']) for (const side of ['local', 'online', 'dirty', 'cancel', 'abort']) {
    const f = await rowFixture(t, direction); let cancelled = false;
    f.args.checkCurrent = () => { if (cancelled) throw Error('Cancelled'); };
    f.args.session.run = async (label, fn) => {
      const abort = new AbortController();
      if (label !== 'Einzeldatei prüfen') {
        if (side === 'local') await fs.writeFile(f.file, job(3));
        if (side === 'online') f.remote.set('TEST.JBI', job(3));
        if (side === 'dirty') f.service.dirty = () => true;
        if (side === 'cancel') cancelled = true;
        if (side === 'abort') abort.abort();
      }
      return fn(f.client, abort.signal);
    };
    if (direction === 'download' && ['local', 'online'].includes(side)) assert.equal((await transferComparedFile(f.args)).outcome, 'changed');
    else await assert.rejects(transferComparedFile(f.args));
    assert.equal(f.writes(), 0);
    assert.deepEqual(await fs.readFile(f.file), job(side === 'local' ? 3 : 2)); assert.deepEqual(f.remote.get('TEST.JBI'), job(side === 'online' ? 3 : 1));
  }
  for (const side of ['local', 'online']) {
    const f = await rowFixture(t, 'upload');
    if (side === 'local') await fs.writeFile(f.file, job(3)); else f.remote.set('TEST.JBI', job(3));
    assert.equal((await transferComparedFile(f.args)).outcome, 'changed'); assert.equal(f.writes(), 0);
  }
});

test('Studio refreshes only the transferred row without clearing the comparison, changing tabs or opening a popup', async t => {
  for (const direction of ['Download', 'Upload']) {
    const f = await rowFixture(t, direction.toLowerCase());
    f.remote.set('OTHER.JBI', job(3)); f.remote.set('OTHER.DAT', Buffer.from('other type'));
    const reads = [], download = f.client.download; f.client.download = async (...args) => { reads.push(args[0]); return download(...args); };
    let confirmations = 0;
    const app = await workspaceHarness(t, { folders: [f.project.root], client: f.client, storage: path.join(f.project.root, 'test-storage'), confirmation: async () => { confirmations++; throw Error('Unexpected popup'); } });
    await app.show(); await app.handle({ action: 'connect', deviceId: 'r1' }); await app.handle({ action: 'compare', deviceId: 'r1', types: ['JBI', 'DAT'] });
    const id = app.states.at(-1).comparison.id;
    const before = app.states.at(-1).comparison, firstState = app.states.length; reads.length = 0;
    await app.handle({ action: 'compare' + direction, deviceId: 'r1', reportId: id, name: 'TEST.JBI', names: ['OTHER.DAT'], types: ['DAT'] });
    assert.deepEqual(app.notices, []); const state = app.states.at(-1);
    assert.equal(state.comparison.files.find(f => f.name === 'TEST.JBI').status, 'equal'); assert.equal(state.comparison.id, id);
    assert.ok(reads.length > 0 && reads.every(name => name === 'TEST.JBI'), `Unrelated files downloaded: ${reads}`);
    assert.equal(reads.length, direction === 'Upload' ? 3 : 1, 'use the existing transfer readback, never download again just to refresh the row');
    assert.ok(app.states.slice(firstState).every(s => s.comparison?.files.length === before.files.length), 'comparison must stay visible throughout transfer and refresh');
    assert.ok(app.states.slice(firstState).every(s => !s.showTab), 'row actions must preserve the current tab and selection');
    for (const item of before.files.filter(f => f.name !== 'TEST.JBI')) assert.deepEqual(state.comparison.files.find(f => f.name === item.name), item);
    assert.deepEqual(state.comparison.types, before.types);
    const updated = state.comparison.files.find(file => file.name === 'TEST.JBI');
    assert.notEqual(updated.onlineSnapshot, before.files.find(file => file.name === 'TEST.JBI').onlineSnapshot);
    assert.equal(hash(await fs.readFile(updated.onlineSnapshot)), updated.onlineHash); assert.equal(updated.onlineHash, updated.offlineHash);
    assert.deepEqual(await fs.readFile(before.files.find(file => file.name === 'TEST.JBI').onlineSnapshot), job(1), 'keep the earlier comparison snapshot immutable');
    assert.deepEqual(state.history.find(report => report.id === id).files, JSON.parse(JSON.stringify(state.comparison.files)), 'persist the updated comparison for reports and manual diffs');
    assert.equal(f.writes(), direction === 'Upload' ? 1 : 0); assert.equal(confirmations, 0); assert.equal(app.calls.filter(([name]) => name === 'vscode.diff').length, 0);
    await app.handle({ action: 'diff', deviceId: 'r1', kind: 'compare', name: 'TEST.JBI' });
    assert.deepEqual(app.notices, []); assert.equal(app.calls.filter(([name]) => name === 'vscode.diff').length, 1);
    await app.handle({ action: 'compare' + direction, deviceId: 'r1', reportId: 'stale-' + id, name: 'TEST.JBI' }); assert.match(app.notices.at(-1), /nicht mehr aktuell/);
  }
});

test('different upload readback updates only that row without an error popup or an extra read and can be accepted online', async t => {
    const f = await rowFixture(t, 'upload'); f.remote.set('OTHER.JBI', job(4));
    const upload = f.client.upload; f.client.upload = async name => upload(name, job(3));
    const app = await workspaceHarness(t, { folders: [f.project.root], client: f.client, storage: path.join(f.project.root, 'test-storage') });
    await app.show(); await app.handle({ action: 'connect', deviceId: 'r1' }); await app.handle({ action: 'compare', deviceId: 'r1', types: ['JBI'] });
    const before = app.states.at(-1).comparison, firstState = app.states.length, download = f.client.download;
    let reads = 0;
    f.client.download = async (...args) => {
      assert.equal(args[0], 'TEST.JBI'); reads++;
      return download(...args);
    };
    await app.handle({ action: 'compareUpload', deviceId: 'r1', reportId: before.id, name: 'TEST.JBI' });
    const state = app.states.at(-1), item = state.comparison.files.find(file => file.name === 'TEST.JBI');
    assert.equal(state.comparison.id, before.id); assert.equal(item.status, 'changed'); assert.equal(item.error, undefined);
    assert.match(item.transferNote, /Rücklesung weicht ab/); assert.equal(state.connection.state, 'online'); assert.equal(reads, 3); assert.deepEqual(app.notices, []);
    const transfer = state.history.find(report => report.kind === 'upload');
    assert.equal(transfer.state, 'failed'); assert.equal(transfer.files[0].state, 'verification-mismatch');
    assert.deepEqual(await fs.readFile(transfer.files[0].readback), job(3)); assert.deepEqual(await fs.readFile(item.onlineSnapshot), job(3));
    assert.ok(app.states.slice(firstState).every(s => s.comparison?.files.length === 2 && !s.showTab));
    assert.deepEqual(state.comparison.files.find(file => file.name === 'OTHER.JBI'), before.files.find(file => file.name === 'OTHER.JBI'));
    assert.deepEqual(await fs.readFile(f.file), job(2)); assert.equal(f.writes(), 1);
    await app.handle({ action: 'compareDownload', deviceId: 'r1', reportId: before.id, name: 'TEST.JBI' });
    assert.equal(reads, 4); assert.deepEqual(app.notices, []); assert.deepEqual(await fs.readFile(f.file), job(3));
    assert.equal(app.states.at(-1).comparison.files.find(file => file.name === 'TEST.JBI').status, 'equal');
});

test('stale local or online files refresh their own row and allow retry without another complete comparison', async t => {
  for (const direction of ['Upload', 'Download']) for (const side of ['local', 'online']) {
    const f = await rowFixture(t, direction.toLowerCase()); f.remote.set('OTHER.JBI', job(4));
    const app = await workspaceHarness(t, { folders: [f.project.root], client: f.client, storage: path.join(f.project.root, 'test-storage') });
    await app.show(); await app.handle({ action: 'connect', deviceId: 'r1' }); await app.handle({ action: 'compare', deviceId: 'r1', types: ['JBI'] });
    const before = app.states.at(-1).comparison;
    if (side === 'local') await fs.writeFile(f.file, job(3)); else f.remote.set('TEST.JBI', job(3));
    const download = f.client.download; let reads = 0;
    f.client.download = async (...args) => { assert.equal(args[0], 'TEST.JBI'); reads++; return download(...args); };
    const action = { action: 'compare' + direction, deviceId: 'r1', reportId: before.id, name: 'TEST.JBI' };
    await app.handle(action);
    assert.equal(reads, 1); assert.equal(f.writes(), 0); assert.deepEqual(app.notices, []);
    assert.deepEqual(await fs.readFile(f.file), job(side === 'local' ? 3 : 2));
    assert.match(app.states.at(-1).message, /Stand dieser Datei aktualisiert/);
    await app.handle(action); assert.deepEqual(app.notices, []);
    assert.equal(app.states.at(-1).comparison.files.find(file => file.name === 'TEST.JBI').status, 'equal');
    assert.deepEqual(app.states.at(-1).comparison.files.find(file => file.name === 'OTHER.JBI'), before.files.find(file => file.name === 'OTHER.JBI'));
    assert.equal(reads, direction === 'Upload' ? 4 : 2); assert.equal(f.writes(), direction === 'Upload' ? 1 : 0);
  }
});

test('toolbar download and prepared upload retain comparison rows and use their existing transfer data', async t => {
  for (const direction of ['download', 'upload']) {
    const f = await rowFixture(t, direction);
    await fs.writeFile(path.join(f.project.folder(), 'SECOND.DAT'), 'local'); f.remote.set('SECOND.DAT', Buffer.from('remote')); f.remote.set('UNTOUCHED.JBI', job(9));
    const app = await workspaceHarness(t, { folders: [f.project.root], client: f.client, storage: path.join(f.project.root, 'test-storage'), confirmation: async (_, __, accept) => accept });
    await app.show(); await app.handle({ action: 'connect', deviceId: 'r1' }); await app.handle({ action: 'compare', deviceId: 'r1', types: ['JBI', 'DAT'] });
    const before = app.states.at(-1).comparison, names = ['TEST.JBI', 'SECOND.DAT'], reads = [], download = f.client.download;
    f.client.download = async (...args) => { reads.push(args[0]); return download(...args); };
    if (direction === 'upload') await app.handle({ action: 'prepare', deviceId: 'r1', names });
    const firstState = app.states.length;
    await app.handle({ action: direction === 'upload' ? 'apply' : 'download', deviceId: 'r1', names, types: ['JBI', 'DAT'] });
    assert.deepEqual(app.notices, []); const state = app.states.at(-1);
    assert.equal(state.comparison.id, before.id); assert.ok(app.states.slice(firstState).every(s => s.comparison?.files.length === 3 && !s.showTab));
    for (const name of names) { assert.equal(reads.filter(n => n === name).length, direction === 'upload' ? 3 : 1); assert.equal(state.comparison.files.find(file => file.name === name).status, 'equal'); }
    assert.ok(!reads.includes('UNTOUCHED.JBI')); assert.deepEqual(state.comparison.files.find(file => file.name === 'UNTOUCHED.JBI'), before.files.find(file => file.name === 'UNTOUCHED.JBI'));
  }
});

test('missing readback never marks an upload equal and only the affected row needs explicit recovery', async t => {
  const f = await rowFixture(t, 'upload'); f.remote.set('OTHER.JBI', job(9));
  const app = await workspaceHarness(t, { folders: [f.project.root], client: f.client, storage: path.join(f.project.root, 'test-storage') });
  await app.show(); await app.handle({ action: 'connect', deviceId: 'r1' }); await app.handle({ action: 'compare', deviceId: 'r1', types: ['JBI'] });
  const before = app.states.at(-1).comparison, download = f.client.download; let reads = 0;
  f.client.download = async (...args) => { assert.equal(args[0], 'TEST.JBI'); if (++reads === 3) throw Error('Readback timeout'); return download(...args); };
  await app.handle({ action: 'compareUpload', deviceId: 'r1', reportId: before.id, name: 'TEST.JBI' });
  assert.equal(f.writes(), 1); assert.equal(reads, 3); assert.equal(app.states.at(-1).comparison.files.find(file => file.name === 'TEST.JBI').status, 'error');
  await app.handle({ action: 'connect', deviceId: 'r1' });
  await app.handle({ action: 'compareRefresh', deviceId: 'r1', reportId: before.id, name: 'TEST.JBI' });
  assert.equal(reads, 4); assert.equal(f.writes(), 1); assert.equal(app.states.at(-1).comparison.files.find(file => file.name === 'TEST.JBI').status, 'equal');
  assert.deepEqual(app.states.at(-1).comparison.files.find(file => file.name === 'OTHER.JBI'), before.files.find(file => file.name === 'OTHER.JBI'));
});

test('cancelled comparison records partial result instead of reporting success', async t => {
  const { service, client } = await fixture(t); const abort = new AbortController();
  const download = client.download; client.download = async name => { const bytes = await download(name); abort.abort(); return bytes; };
  await assert.rejects(service.compare(client, ['JBI'], abort.signal), /abgebrochen/);
  assert.equal((await service.history())[0].state, 'cancelled');
});

test('restore prepares a new checked transfer and retains the current robot backup', async t => {
  const { project, service, client, remote, writes } = await fixture(t);
  await fs.writeFile(path.join(project.folder(), 'TEST.JBI'), job(2));
  const first = await service.prepare(client, ['TEST.JBI']); await service.apply(client, first);
  const restore = await service.prepare(client, ['TEST.JBI'], undefined, new Map([['TEST.JBI', first.files[0].backup]]));
  assert.equal(restore.kind, 'restore'); assert.notEqual(first.id, restore.id); assert.equal(writes(), 1);
  assert.deepEqual(await fs.readFile(restore.files[0].backup), job(2));
  await service.apply(client, restore); assert.equal(restore.state, 'verified');
  assert.deepEqual(remote.get('TEST.JBI'), job(1)); assert.equal(writes(), 2);
});

test('acknowledged upload with unreadable verification is never reported as verified', async t => {
  const { project, service, client } = await fixture(t);
  await fs.writeFile(path.join(project.folder(), 'TEST.JBI'), job(2));
  const plan = await service.prepare(client, ['TEST.JBI']);
  const upload = client.upload;
  client.upload = async (...args) => { await upload(...args); client.download = async () => { throw new Error('Readback unavailable'); }; };
  await assert.rejects(service.apply(client, plan), /Readback unavailable/);
  assert.equal(plan.state, 'failed'); assert.equal(plan.files[0].state, 'acknowledged');
  assert.equal(plan.files[0].actualHash, undefined);
});

test('unchanged files are rechecked before reporting the transfer verified', async t => {
  const { project, service, client, remote, writes } = await fixture(t);
  await fs.writeFile(path.join(project.folder(), 'TEST.JBI'), job(1));
  const plan = await service.prepare(client, ['TEST.JBI']); assert.equal(plan.files[0].state, 'unchanged');
  remote.set('TEST.JBI', job(2));
  await assert.rejects(service.apply(client, plan), /Roboterstand/);
  assert.equal(plan.state, 'failed'); assert.equal(writes(), 0);
});

test('name import button passes the selected robot folder explicitly to the editor command',async t=>{
 const f=await fixture(t),h=await workspaceHarness(t,{folders:[f.root]});await h.show();await h.handle({action:'importNamesLocal',deviceId:'r1',tab:'files'});const call=h.calls.find(c=>c[0]==='inform.importNameFiles');assert.equal(call[1].fsPath,f.project.folder());
});

test('connect all skips online robots, continues after a failure, preserves selection and retries only failed targets',async t=>{
 const f=await fixture(t),reads=[];let fail=true;
 for(const id of ['r2','r3'])await f.project.saveDevice({...device,id,name:'Robot '+id,folder:'robots/'+id});
 const h=await workspaceHarness(t,{folders:[f.root],client:d=>({list:async()=>{reads.push(d.id);if(d.id==='r2'&&fail)throw new Error('Test timeout');return [];}})});
 await h.show();await h.handle({action:'select',id:'r1'});await h.handle({action:'viewTab',deviceId:'r1',tab:'robot'});await h.handle({action:'connect',deviceId:'r1'});
 reads.length=0;await h.handle({action:'connectAll',deviceId:'r1'});
 assert.deepEqual(reads,['r2','r3']);assert.equal(h.project.activeId,'r1');assert.equal(h.states.at(-1).busy,false);
 assert.match(h.states.at(-1).message,/2\/3 Roboter verbunden.*Robot r2: Test timeout/);
 const connections=new Map(h.states.at(-1).liveDevices.map(d=>[d.id,d.connection.state]));assert.equal(connections.get('r1'),'online');assert.equal(connections.get('r2'),'unknown');assert.equal(connections.get('r3'),'online');
 fail=false;reads.length=0;await h.handle({action:'connectAll',deviceId:'r1'});assert.deepEqual(reads,['r2']);assert.match(h.states.at(-1).message,/3\/3 Roboter verbunden/);
 reads.length=0;await h.handle({action:'connectAll',deviceId:'r1'});assert.deepEqual(reads,[]);
 await h.handle({action:'disconnectAll',deviceId:'stale'});assert.ok(h.states.at(-1).liveDevices.every(d=>d.connection.connected));
 await h.handle({action:'disconnectAll',deviceId:'r1'});assert.equal(h.project.activeId,'r1');assert.ok(h.states.at(-1).liveDevices.every(d=>d.connection.state==='offline'&&!d.connection.connected));assert.match(h.states.at(-1).message,/Alle Roboter getrennt/);
 reads.length=0;await h.handle({action:'connectAll',deviceId:'r1'});assert.deepEqual(reads,['r1','r2','r3']);
});

test('cancel and disconnect abort an in-flight connection to an unselected robot and do not connect later targets',async t=>{
 for(const action of ['cancel','disconnect','disconnectAll']){
   const f=await fixture(t),reads=[];let entered=false,aborted=false;
   for(const id of ['r2','r3'])await f.project.saveDevice({...device,id,name:id,folder:'robots/'+id});
   const h=await workspaceHarness(t,{folders:[f.root],client:d=>({list:async(_,signal)=>{reads.push(d.id);if(d.id!=='r2')return [];entered=true;return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>{aborted=true;reject(new Error('Abgebrochen'));},{once:true}));}})});
   await h.show();await h.handle({action:'select',id:'r1'});const pending=h.handle({action:'connectAll',deviceId:'r1'});
   while(!entered)await new Promise(resolve=>setImmediate(resolve));await h.handle({action,deviceId:'r1'});await pending;
   assert.equal(aborted,true);assert.deepEqual(reads,['r1','r2']);assert.match(h.states.at(-1).message,/abgebrochen/);assert.equal(h.states.at(-1).busy,false);
   const live=new Map(h.states.at(-1).liveDevices.map(d=>[d.id,d.connection]));assert.equal(live.get('r2').connected,false);assert.equal(live.get('r3').connected,false);assert.equal(live.get('r1').connected,action==='cancel');
 }
});

test('connect all retains trusted-local and current-device checks',async t=>{
 const f=await fixture(t),reads=[],h=await workspaceHarness(t,{folders:[f.root],client:{list:async()=>{reads.push(true);return [];}}});await h.show();
 h.vscode.env.remoteName='ssh';await h.handle({action:'connectAll',deviceId:h.project.activeId});assert.deepEqual(reads,[]);assert.match(h.notices.at(-1),/lokales VS-Code/);
 h.vscode.env.remoteName=undefined;h.vscode.workspace.isTrusted=false;await h.handle({action:'connectAll',deviceId:h.project.activeId});assert.deepEqual(reads,[]);assert.match(h.notices.at(-1),/vertrauenswürdigen/);
 h.vscode.workspace.isTrusted=true;await h.handle({action:'connectAll',deviceId:'stale'});assert.deepEqual(reads,[]);assert.match(h.notices.at(-1),/Geräteauswahl/);
});

test('viewer visibility automatically enables connected robots, including a robot outside the active selection',async t=>{
 const f=await fixture(t);await f.project.saveDevice({...device,id:'r2',name:'Robot 2',folder:'robots/r2'});
 const enabled=new Map();let visible=false;
 const h=await workspaceHarness(t,{folders:[f.root],client:f.client,robotFactory:({session})=>({
   view:d=>({enabled:enabled.get(d?.id)||false}),reset(){enabled.clear();},pause(d){if(d)enabled.set(d.id,false);else enabled.clear();},dispose(){},
   setVisible(devices,value){visible=value;for(const d of devices)enabled.set(d.id,value&&session(d).connected);}
 })});
 await h.show();await h.handle({action:'viewTab',deviceId:h.project.activeId,tab:'robot'});assert.equal(visible,true);assert.ok([...enabled.values()].every(value=>!value));
 await h.handle({action:'connect',deviceId:h.project.activeId});const connectedId=h.project.activeId;assert.equal(enabled.get(connectedId),true);
 const otherId=connectedId==='r1'?'r2':'r1';await h.handle({action:'select',id:otherId});assert.equal(enabled.get(connectedId),true);assert.equal(enabled.get(otherId),false);
 assert.equal(h.states.at(-1).liveDevices.find(d=>d.id===connectedId).connection.connected,true);
 h.visibility(false);assert.ok([...enabled.values()].every(value=>!value));h.visibility(true);assert.equal(enabled.get(connectedId),true);
 await h.handle({action:'viewTab',deviceId:otherId,tab:'files'});assert.equal(visible,false);
 await h.handle({action:'viewTab',deviceId:otherId,tab:'positions'});assert.equal(enabled.get(connectedId),true);
 await h.handle({action:'connect',deviceId:otherId});assert.equal(enabled.get(otherId),true);
 await h.handle({action:'disconnect',deviceId:otherId});assert.equal(enabled.get(otherId),false);assert.equal(enabled.get(connectedId),true);
});

test('background model loading never changes the tab, manual mode is scoped and survives selection and disconnect',async t=>{
 const f=await fixture(t);await f.project.saveDevice({...device,id:'r2',name:'Robot 2',folder:'robots/r2'});const modes=new Map();let loaded=0;
 const h=await workspaceHarness(t,{folders:[f.root],client:f.client,robotFactory:()=>({view:d=>({manual:modes.get(d?.id)}),reset(){modes.clear();},pause(){},dispose(){},setManual(d,value){modes.set(d.id,value);},async handle(input){if(input.action==='robotLoad')loaded++;return 'robot';}})});
 await h.show();await h.handle({action:'viewTab',deviceId:h.project.activeId,tab:'positions'});await h.handle({action:'robotLoad',deviceId:h.project.activeId,tab:'positions'});assert.equal(loaded,1);assert.equal(h.states.at(-1).showTab,undefined);
 await h.handle({action:'connectAll',deviceId:h.project.activeId});await h.handle({action:'robotMode',deviceId:h.project.activeId,id:'r1',manual:true});assert.equal(h.project.activeId,'r1');assert.equal(modes.get('r1'),true);assert.equal(modes.has('r2'),false);
 await h.handle({action:'select',id:'r2'});assert.equal(h.states.at(-1).showTab,undefined);assert.equal(modes.get('r1'),true);
 await h.handle({action:'robotMode',deviceId:'r2',id:'r1',manual:false});assert.equal(modes.get('r1'),false);assert.equal(h.project.activeId,'r2');
 await h.handle({action:'disconnect',deviceId:'r2'});assert.equal(modes.get('r2'),true);await h.handle({action:'robotMode',deviceId:'r2',id:'r2',manual:false});assert.equal(modes.get('r2'),true);
});

test('diagnosis follows tab/panel visibility, connects on demand and cannot restore an abandoned tab',async t=>{
 const f=await fixture(t);let running=false,reads=0,pendingResolve;
 const h=await workspaceHarness(t,{folders:[f.root],client:f.client,engineeringFactory:({session})=>({view:()=>({enabled:running}),reset(){running=false;},pause(){running=false;},dispose(){},setVisible(d,visible){running=!!visible&&!!d&&session(d).connected;},async handle(input){if(input.action==='monitorRead'){reads++;await new Promise(r=>{pendingResolve=r;});return 'diagnostics';}}})});
 await h.show();await h.handle({action:'viewTab',deviceId:'r1',tab:'diagnostics'});assert.equal(running,false);
 await h.handle({action:'connect',deviceId:'r1'});assert.equal(running,true);
 h.visibility(false);assert.equal(running,false);h.visibility(true);assert.equal(running,true);
 await h.handle({action:'monitorStop',deviceId:'r1'});await h.handle({action:'viewTab',deviceId:'r1',tab:'diagnostics'});assert.equal(running,false,'duplicate renders do not override manual stop');
 await h.handle({action:'viewTab',deviceId:'r1',tab:'positions'});await h.handle({action:'viewTab',deviceId:'r1',tab:'diagnostics'});assert.equal(running,true);
 const pending=h.handle({action:'monitorRead',deviceId:'r1',tab:'diagnostics'});while(!pendingResolve)await new Promise(r=>setImmediate(r));await h.handle({action:'viewTab',deviceId:'r1',tab:'positions'});assert.equal(running,false);pendingResolve();await pending;assert.equal(reads,1);assert.notEqual(h.states.at(-1).showTab,'diagnostics');
 await h.handle({action:'disconnect',deviceId:'r1'});await h.handle({action:'viewTab',deviceId:'r1',tab:'diagnostics'});assert.equal(running,false);
});

test('visible symbol subscriptions require the current trusted local panel, device, project and catalog tab', async t => {
  const f = await fixture(t), subscriptions = [], visibility = [];
  const h = await workspaceHarness(t, { folders: [f.root], engineeringFactory: () => ({
    view() {}, reset() {}, pause() {}, dispose() {}, async handle() {},
    setCatalogVisible(device, visible, tab) { visibility.push({ id: device?.id, visible, tab }); },
    setVisibleSymbols(device, input) { subscriptions.push({ id: device.id, ...input }); return true; }
  }) });
  await h.show();
  const message = { action: 'visibleSymbols', deviceId: 'r1', root: f.root, tab: 'variables', keys: ['B000'] };
  await h.handle(message); assert.equal(subscriptions.length, 0);
  await h.handle({ action: 'viewTab', deviceId: 'r1', tab: 'variables' });
  assert.deepEqual(visibility.at(-1), { id: 'r1', visible: true, tab: 'variables' });
  await h.handle(message); assert.equal(subscriptions.length, 1);
  for (const patch of [{ deviceId: 'old-device' }, { root: 'old-project' }, { tab: 'ios' }, { tab: 'files' }]) await h.handle({ ...message, ...patch });
  assert.equal(subscriptions.length, 1);
  h.visibility(false); assert.equal(visibility.at(-1).visible, false);
  await h.handle(message); assert.equal(subscriptions.length, 1);
  h.visibility(true);
  h.vscode.workspace.isTrusted = false; await h.handle(message); assert.equal(subscriptions.length, 1);
  h.vscode.workspace.isTrusted = true; h.vscode.env.remoteName = 'ssh-remote'; await h.handle(message); assert.equal(subscriptions.length, 1);
  h.vscode.env.remoteName = undefined;
  await h.handle({ action: 'viewTab', deviceId: 'r1', tab: 'ios' });
  await h.handle(message); assert.equal(subscriptions.length, 1);
  await h.handle({ ...message, tab: 'ios', keys: ['IN#(1)'] }); assert.equal(subscriptions.length, 2);
  await h.handle({ action: 'viewTab', deviceId: 'r1', tab: 'files' }); assert.equal(visibility.at(-1).visible, false);
});

test('online name import selects every supported name file automatically and preserves robot isolation and backups',async t=>{
 const f=await fixture(t),{installNameFile}=require('../src/name-sync');await f.project.saveDevice({...device,id:'r2',folder:'robots/r2',name:'Other robot'});
 const first=f.project.folder(f.project.device('r1')),second=f.project.folder(f.project.device('r2'));
 const before=Buffer.from('//VARNAME\n///B\n0001 1,0,Old\n');await installNameFile(first,'VARNAME.DAT',before);await installNameFile(second,'VARNAME.DAT',before);
 const remote=new Map([
 ['VARNAME.DAT',Buffer.from('//VARNAME\n///B\n0001 1,0,Remote\n')],['IONAME.DAT',Buffer.from('/IONAME\n//IN\nInput,,,\n')],['EXIONAME.DAT',Buffer.from('/EXIONAME\n//EXIN\nExternal,,,\n')],['TMNAME.DAT',Buffer.from('//TMNAME\n///TM\nTimer,0\n')],['IOMNAME.DAT',Buffer.from('/IOMNAME\n//NAME\nRegister\n')],['FLNAME.DAT',Buffer.from('//FLNAME\nFlag\n')],['VAR.DAT',Buffer.from('runtime')],['OTHERNAME.DAT',Buffer.from('unsupported')]]);
 const reads=[],lists=[],client={list:async type=>{lists.push(type);return type==='DAT'?[...remote.keys()]:[];},download:async name=>{reads.push(name);return remote.get(name);}};
 const h=await workspaceHarness(t,{folders:[f.root],storage:path.join(f.root,'reports'),client,confirmation:async()=>{throw new Error('No replacement dialog expected');},picker:async()=>{throw new Error('No picker expected');}});await h.show();await h.handle({action:'connect',deviceId:'r1'});lists.length=0;
 await h.handle({action:'importNames',deviceId:'r1',types:['JBI'],names:['TEST.JBI'],tab:'files'});
 assert.deepEqual(h.notices,[]);assert.deepEqual(lists,['DAT']);assert.deepEqual(reads,[...remote.keys()].filter(n=>!['VAR.DAT','OTHERNAME.DAT'].includes(n)).sort());assert.ok(!h.calls.some(c=>c[0]==='inform.importNameFiles'));
 assert.match(h.states.at(-1).message,/6 Namensdatei.*6 Namen importiert/);assert.match(await fs.readFile(path.join(first,'.inform-symbols.json'),'utf8'),/Remote/);assert.deepEqual(await fs.readFile(path.join(second,'VARNAME.DAT')),before);
 const report=h.states.at(-1).history.find(r=>r.kind==='download');assert.equal(report.state,'complete');const replaced=report.files.find(r=>r.name==='VARNAME.DAT');assert.deepEqual(await fs.readFile(replaced.backup),before);assert.ok(replaced.nameSync.backup);
});
test('online name import requires connection, reports an empty match and stops cleanly when disconnected during listing',async t=>{
 const f=await fixture(t);let lists=0,reads=0,release;const client={list:async type=>{lists++;return type==='DAT'?(release===null?new Promise(r=>{release=r;}):['VAR.DAT']):[];},download:async()=>{reads++;return Buffer.alloc(0);}};
 const h=await workspaceHarness(t,{folders:[f.root],client});await h.show();await h.handle({action:'importNames',deviceId:'r1'});assert.equal(lists,0);assert.match(h.notices.at(-1),/Verbindung/);
 await h.handle({action:'connect',deviceId:'r1'});await h.handle({action:'importNames',deviceId:'r1'});assert.equal(reads,0);assert.match(h.states.at(-1).message,/Keine unterstützten/);assert.equal(h.states.at(-1).connection.state,'online');
 release=null;const pending=h.handle({action:'importNames',deviceId:'r1'});while(typeof release!=='function')await new Promise(r=>setImmediate(r));await h.handle({action:'disconnect',deviceId:'r1'});release(['VARNAME.DAT']);await pending;assert.equal(reads,0);assert.match(h.notices.at(-1),/abgebrochen/);
});


test('editor rewiring neither opens nor reveals Studio and works without a panel', async t => {
  for (const opened of [false, true]) {
    const f = await fixture(t); let invoked = 0;
    const app = await workspaceHarness(t, { folders: [f.root], rewireFactory: options => async (device, address) => {
      options.checkCurrent(); assert.equal(options.preserveEditor, true); assert.equal(device.id, 'r1'); assert.equal(address, 'I000'); invoked++;
    } });
    if (opened) { await app.show(); }
    app.vscode.window.activeTextEditor = { document: { languageId: 'yaskawa-inform', uri: { fsPath: path.join(f.project.folder(), 'TEST.JBI') }, lineAt: () => ({ text: 'SET I000 1' }) }, selection: { active: { line: 4, character: 6 } } };
    await app.command('inform.rewire');
    assert.equal(invoked, 1); assert.equal(app.panels(), opened ? 1 : 0); assert.equal(app.reveals(), 0); assert.deepEqual(app.notices, []);
  }
});

test('editor rewiring saves dirty source first and stops on failed save or changed robot',async t=>{
  for(const mode of ['success','failed','changed']){
    const f=await fixture(t);let saved=0,invoked=0;
    const app=await workspaceHarness(t,{folders:[f.root],rewireFactory:()=>async()=>{assert.equal(saved,1);invoked++;}});
    const document={isDirty:true,languageId:'yaskawa-inform',uri:{fsPath:path.join(f.project.folder(),'TEST.JBI')},lineAt:()=>({text:'SET I000 1'}),save:async()=>{saved++;if(mode==='failed')return false;document.isDirty=false;if(mode==='changed')app.project.activeId='other';return true;}};
    app.vscode.window.activeTextEditor={document,selection:{active:{line:4,character:6}}};
    await app.command('inform.rewire');assert.equal(saved,1);assert.equal(invoked,mode==='success'?1:0);assert.equal(app.panels(),0);
    if(mode==='failed')assert.match(app.notices[0],/nicht gespeichert/);
    if(mode==='changed')assert.match(app.notices[0],/während des Speicherns geändert/);
  }
});


test('job comparison ignores only bytes before the first NOP instruction', () => {
  const { compareContent } = require('../src/file-comparison');
  const a = job(1), header = Buffer.from(a.toString().replace('//INST', '//POS\r\nC00000=1,2,3\r\n//INST'));
  assert.deepEqual(compareContent('TEST.JBI', a, a), { equal: true, headerOnly: false });
  assert.deepEqual(compareContent('test.jbi', a, header), { equal: true, headerOnly: true });
  for (const [name, b] of [
    ['TEST.DAT', header], ['TEST.JBI', job(2)],
    ['TEST.JBI', Buffer.from(header.toString().replace('NOP', 'NOP\r\nNOP'))],
    ['TEST.JBI', Buffer.from(header.toString().replace('NOP', "' NOP"))],
    ['TEST.JBI', Buffer.from(header.toString().replace('NOP', 'NOPX'))],
    ['TEST.JBI', Buffer.from(header.toString().replace('NOP', "NOP ' comment"))],
    ['TEST.JBI', Buffer.from(header.toString().replace('END\r\n', 'END\n'))]
  ]) assert.equal(compareContent(name, a, b).equal, false);
  assert.equal(compareContent('TEST.JBI', a, undefined).equal, false);
  assert.equal(compareContent('TEST.JBI', Buffer.from('//NAME A'), Buffer.from('//NAME B')).equal, false);
});

test('header-only comparison keeps snapshots and hashes and updates after refresh and transfer', async t => {
  const f = await fixture(t), local = Buffer.from(job(1).toString().replace('//INST', '///DATE 2026/09/28\r\n//INST'));
  await fs.writeFile(path.join(f.project.folder(), 'TEST.JBI'), local);
  let report = await f.service.compare(f.client, ['JBI']);
  const check = async report => {
    const row = report.files.find(file => file.name === 'TEST.JBI');
    assert.equal(row.status, 'equal'); assert.equal(row.headerOnly, true);
    assert.notEqual(row.onlineHash, row.offlineHash);
    assert.deepEqual(await fs.readFile(row.onlineSnapshot), job(1));
    assert.deepEqual(await fs.readFile(row.offlineSnapshot), local);
  };
  await check(report);
  report = await f.service.refreshComparedFile(f.client, report, 'TEST.JBI'); await check(report);
  const transfer = await f.service.prepare(f.client, ['TEST.JBI']);
  assert.equal(transfer.files[0].state, 'prepared');
  await check(await f.service.updateComparisonFromTransfer(report, transfer));
  await fs.writeFile(path.join(f.project.folder(), 'TEST.JBI'), job(2));
  report = await f.service.refreshComparedFile(f.client, report, 'TEST.JBI');
  assert.equal(report.files[0].status, 'changed'); assert.equal(report.files[0].headerOnly, false);
  assert.equal(f.writes(), 0);
});

test('Studio creates named data folders by default and opens project/robot document folders offline', async t => {
  const f = await fixture(t), h = await workspaceHarness(t, { folders: [f.root] });
  await h.show();
  await h.handle({ action: 'openDocs' });
  await h.handle({ action: 'openRobotDocs', deviceId: 'r1' });
  assert.deepEqual(h.calls.filter(call => call[0] === 'revealInExplorer').map(call => call[1].fsPath), [h.project.documentationFolder(), h.project.documentationFolder(h.project.device())]);
  await h.handle({ action: 'saveDevice', mode: 'create', device: { ...device, name: 'Freier Name', folder: '' } });
  assert.equal(h.project.device().folder, 'Robots/Freier Name/Data');
  await h.handle({ action: 'openRobotDocs', deviceId: h.project.activeId });
  assert.equal(h.calls.at(-1)[1].fsPath, path.join(f.root, 'Robots', 'Freier Name', 'Doks'));
  assert.equal(h.notices.length, 0);
});

test('published robot tile states include lamp definitions and per-device signal samples',async t=>{
 const f=await fixture(t);await f.project.saveDevice({...device,id:'r2',folder:'robots/r2'});
 const {SIGNAL_LAMPS}=require('../src/robot-signal-lamps');
 const h=await workspaceHarness(t,{folders:[f.root],engineeringFactory:()=>({pause(){},reset(){},dispose(){},async handle(){},view(d){return {enabled:true,signalLampDefinitions:SIGNAL_LAMPS,sample:{quality:'good',signalLamps:SIGNAL_LAMPS.map(s=>({address:s.address,quality:'good',value:d.id==='r1'}))}};}})});
 await h.show();const published=h.states.at(-1);assert.equal(published.liveDevices.length,2);
 for(const item of published.liveDevices){assert.equal(item.engineering.signalLampDefinitions.length,14);assert.equal(item.engineering.signalLampDefinitions[0].address,'#20070');assert.ok(item.engineering.sample.signalLamps.every(v=>v.value===(item.id==='r1')));}
});


test('equal comparison rows allow explicit download and resend with backups and readback', async t => {
  for (const direction of ['download', 'upload']) {
    const f = await fixture(t), file = path.join(f.project.folder(), 'TEST.JBI');
    await fs.writeFile(file, job(1));
    const before = await fs.readFile(file);
    const report = await f.service.compare(f.client, ['JBI']);
    assert.equal(report.files.find(item => item.name === 'TEST.JBI').status, 'equal');
    const result = await transferComparedFile({ direction, report, reportId: report.id, name: 'TEST.JBI', device: f.project.device(), service: f.service,
      session: { run: async (_, fn) => fn(f.client, new AbortController().signal) }, checkCurrent() {} });
    assert.equal(result.outcome, 'transferred');
    assert.deepEqual(await fs.readFile(result.report.files[0].backup), before);
    assert.deepEqual(await fs.readFile(file), before);
    assert.deepEqual(f.remote.get('TEST.JBI'), before);
    if (direction === 'upload') {
      assert.equal(f.writes(), 1);
      assert.equal(result.report.files[0].state, 'verified');
      assert.deepEqual(await fs.readFile(result.report.files[0].readback), before);
    }
  }
});


test('project file row sends one file directly, including identical bytes, without a plan tab or popup', async t => {
  for (const value of [1, 2]) {
    const f = await fixture(t), file = path.join(f.project.folder(), 'TEST.JBI');
    await fs.writeFile(file, job(value));
    f.remote.set('OTHER.DAT', Buffer.from('untouched'));
    const app = await workspaceHarness(t, { folders: [f.project.root], client: f.client, storage: path.join(f.project.root, 'test-storage'), confirmation: async () => { throw Error('Unexpected popup'); } });
    await app.show(); await app.handle({ action: 'connect', deviceId: 'r1' });
    const firstState = app.states.length;
    await app.handle({ action: 'uploadFile', deviceId: 'r1', tab: 'files', name: 'TEST.JBI', names: ['OTHER.DAT'] });
    assert.deepEqual(app.notices, []);
    assert.equal(f.writes(), 1);
    assert.deepEqual(f.remote.get('TEST.JBI'), job(value));
    assert.deepEqual(f.remote.get('OTHER.DAT'), Buffer.from('untouched'));
    assert.ok(app.states.slice(firstState).every(state => !state.showTab && !state.plan));
    const [report] = app.states.at(-1).history;
    assert.equal(report.state, 'verified');
    assert.deepEqual(await fs.readFile(report.files[0].backup), job(1));
    assert.deepEqual(await fs.readFile(report.files[0].readback), job(value));
  }
});


test('direct project file upload rejects read-only, offline, dirty and invalid jobs before writing', async t => {
  for (const mode of ['readOnly', 'offline', 'dirty', 'invalid']) {
    const f = await fixture(t), file = path.join(f.project.folder(), 'TEST.JBI');
    await fs.writeFile(file, mode === 'invalid' ? job(2).subarray(0, job(2).length - 2) : job(2));
    const app = await workspaceHarness(t, { folders: [f.project.root], client: f.client, storage: path.join(f.project.root, 'test-storage'), confirmation: async () => { throw Error('Unexpected popup'); } });
    await app.show();
    if (mode === 'readOnly') await app.project.saveDevice({ ...app.project.device(), readOnly: true });
    if (mode !== 'offline') await app.handle({ action: 'connect', deviceId: 'r1' });
    if (mode === 'dirty') app.vscode.workspace.textDocuments.push({ isDirty: true, uri: { scheme: 'file', fsPath: file } });
    await app.handle({ action: 'uploadFile', deviceId: 'r1', name: 'TEST.JBI' });
    assert.equal(f.writes(), 0);
    assert.deepEqual(f.remote.get('TEST.JBI'), job(1));
    assert.ok(app.notices.length > 0, mode);
  }
});
