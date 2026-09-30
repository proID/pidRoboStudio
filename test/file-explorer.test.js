'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { groupFiles } = require('../resources/file-groups');
const { registerFileExplorer } = require('../src/file-explorer');

test('file groups preserve paths and unknown files, handle case and sort numbers', () => {
  const files = ['JOB10.jbi', 'notes.txt', 'JOB2.JBI', 'VAR.DAT', 'A.PRM', 'A.SYS', 'A.CND', 'A.LST'].map(name => ({ name, file: '/original/' + name }));
  const groups = groupFiles(files);
  assert.deepEqual(groups.map(g => g.id), ['JBI', 'DAT', 'CND', 'PRM', 'SYS', 'LST', 'other']);
  assert.deepEqual(groups[0].files.map(f => f.name), ['JOB2.JBI', 'JOB10.jbi']);
  assert.equal(groups[0].files[0], files[2]);
  assert.equal(groups.flatMap(g => g.files).length, files.length);
  assert.deepEqual(groupFiles([]), []);
});

test('Explorer navigates real folders, opens original files and refreshes after downloads', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'robot-groups-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.mkdir(path.join(root, 'nested'));
  await fs.writeFile(path.join(root, 'MAIN.JBI'), 'NOP');
  await fs.writeFile(path.join(root, 'nested', 'VAR.DAT'), 'data');
  const subscriptions = [], disposable = { dispose() {} }, events = {};
  let notifications = 0;
  const project = Object.assign(new EventEmitter(), { root, data: { devices: [{ name: 'Robot' }] }, folder: () => root, robotFolder: () => root, documentationFolder: () => path.join(root, 'Doku') });
  const vscode = {
    EventEmitter: class { event = () => {}; fire() { notifications++; } dispose() {} },
    TreeItem: class { constructor(label) { this.label = label; } }, TreeItemCollapsibleState: { Collapsed: 1, None: 0 }, ThemeIcon: class {}, Uri: { file: file => ({ fsPath: file }) },
    workspace: { createFileSystemWatcher: () => ({ ...disposable, onDidCreate(fn) { events.create = fn; return disposable; }, onDidDelete(fn) { events.delete = fn; return disposable; } }), onDidChangeWorkspaceFolders: () => disposable },
    window: { registerTreeDataProvider: () => disposable }, commands: { registerCommand: () => disposable }
  };
  const provider = registerFileExplorer({ subscriptions }, vscode, project);
  t.after(() => subscriptions.forEach(item => item.dispose()));
  const [docs, robots] = await provider.getChildren();
  assert.equal(docs.name, 'Doku'); assert.equal(robots.name, 'Robots');
  const [robot] = await provider.getChildren(robots);
  const nodes = await provider.getChildren(robot);
  const jobGroup = nodes.find(n => n.id === 'JBI');
  const [job] = await provider.getChildren(jobGroup);
  assert.equal(provider.getTreeItem(job).command.arguments[0].fsPath, path.join(root, 'MAIN.JBI'));
  const nested = await provider.getChildren(nodes.find(n => n.name === 'nested'));
  assert.equal(nested[0].id, 'DAT');
  await fs.writeFile(path.join(root, 'TOOL.PRM'), 'parameters'); events.create();
  await new Promise(resolve => setTimeout(resolve, 200));
  assert.equal(notifications, 1);
  assert.ok((await provider.getChildren(robot)).some(n => n.id === 'PRM'));
  assert.equal(await fs.readFile(path.join(root, 'MAIN.JBI'), 'utf8'), 'NOP');
  await fs.unlink(path.join(root, 'MAIN.JBI')); events.delete();
  assert.ok(!(await provider.getChildren(robot)).some(n => n.id === 'JBI'));
});
