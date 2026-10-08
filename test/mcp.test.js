'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');
const { IdeBridge } = require('../src/mcp-bridge');
const { createMcpTools } = require('../src/studio-mcp');
const { createRobotTools } = require('../src/studio-robot');
const { StudioProject } = require('../src/studio-project');
const { StudioService, hash } = require('../src/studio-service');
const { RobotSession } = require('../src/studio-session');
const { startSimulator } = require('../tools/studio-simulator');
const { validateCall, TOOLS } = require('../src/mcp-contract');
async function folder(t) { const root = await fs.mkdtemp(path.join(os.tmpdir(), 'pid-mcp-')); t.after(() => fs.rm(root, { recursive: true, force: true })); return root; }
async function fixture(t) {
  const root = await folder(t), sim = await startSimulator({ filePort: 0, monitorPort: 0, allowWrites: true }); t.after(() => sim.close());
  const project = new StudioProject(); await project.create(root, 'MCP Test');
  await project.saveDevice({ id: 'r', name: 'Loopback', folder: 'robot', host: '127.0.0.1', port: sim.filePort, monitorPort: sim.monitorPort, profile: 'yrc1000micro', readOnly: true });
  const d = project.device(), file = path.join(project.folder(), 'MAIN.JBI'); await fs.writeFile(file, require('../src/studio-demo').demoFiles().get('MAIN.JBI'));
  const current = new RobotSession(d, undefined, async () => async () => {}); t.after(() => current.dispose());
  const controls = { prompts: [], previews: [], answer: () => undefined, dirty: false };
  const vscode = { workspace: { isTrusted: true }, env: {}, window: { showWarningMessage: async (...args) => { controls.prompts.push(args); return controls.answer(...args); } } };
  const options = { project, vscode, context: { extensionUri: { fsPath: path.resolve(__dirname, '..') } }, session: () => current,
    service: () => new StudioService({ device: d, root: project.folder(), storage: path.join(root, 'storage'), dirty: () => controls.dirty }),
    dirty: () => controls.dirty, busy: () => true, publish: () => {}, post: () => {}, requireOnline: s => { if (!s.connected) throw new Error('Offline'); },
    plans: new Map(), comparisons: new Map(), showTab: () => {}, preview: async (...args) => controls.previews.push(args),
    viewerRequest: async (...args) => controls.viewerRequest(...args)
  };
  const robotTools = createRobotTools(options); t.after(() => robotTools.dispose()); options.robotTools = robotTools; options.pause = () => robotTools.pause();
  const invoke = createMcpTools(options);
  const call = (name, args = {}, signal) => invoke({ kind: 'tool', name, args }, signal);
  return { root, project, d, file, current, controls, options, call, invoke, sim };
}
test('MCP rejects unknown tools, path traversal, extra host/policy fields and empty type filters', () => {
  for (const [name, args] of [['shell', {}], ['robot_connect', { deviceId: 'r', host: '192.168.11.90' }], ['project_read_file', { deviceId: 'r', name: '../MAIN.JBI' }], ['robot_compare', { deviceId: 'r', types: [] }], ['robot_command', { deviceId: 'r', operation: 'servo', args: { on: true }, readOnly: false }]]) assert.throws(() => validateCall(name, args));
});
test('3D tools work offline on read-only devices without controller access or IDE write approval', async t => {
  const f = await fixture(t); let calls = 0;
  f.controls.viewerRequest = async (name, args) => { calls++; return { name, deviceId: args.deviceId, localOnly: true }; };
  for (const [name, args] of [['viewer_scene', {}], ['viewer_pose', { mode: 'joints', joints: { joint1: .1 } }], ['viewer_visibility', { kind: 'tcp', visible: false }]]) {
    const result = await f.call(name, { deviceId: 'r', ...args }); assert.equal(result.localOnly, true);
  }
  assert.equal(calls, 3); assert.equal(f.controls.prompts.length, 0); assert.equal(f.current.connected, false); assert.equal(f.sim.requests.length, 0);
  await f.project.saveDevice({ ...f.d, id: 'second', folder: 'second' });
  await assert.rejects(f.call('viewer_scene', { deviceId: 'r' }), /ausgewählt/); assert.equal(calls, 3);
});

test('MCP project reads and analyses are device-scoped and respect unsaved edits and trust', async t => {
  const f = await fixture(t);
  assert.equal((await f.call('project_info')).devices[0].readOnly, true);
  assert.deepEqual((await f.call('project_list_files', { deviceId: 'r', types: ['JBI'] })).files, ['MAIN.JBI']);
  const read = await f.call('project_read_file', { deviceId: 'r', name: 'MAIN.JBI' }); assert.equal(read.sha256, hash(await fs.readFile(f.file)));
  assert.ok((await f.call('project_analyze_file', { deviceId: 'r', name: 'MAIN.JBI' })).analysis.instructions.length);
  await assert.rejects(f.call('project_read_file', { deviceId: 'missing', name: 'MAIN.JBI' }), /Gerät/);
  f.controls.dirty = true; await assert.rejects(f.call('project_read_file', { deviceId: 'r', name: 'MAIN.JBI' }), /ungespeicherte/);
  f.options.vscode.workspace.isTrusted = false; await assert.rejects(f.call('project_info'), /verworfen/);
});
test('MCP local edit needs diff + approval, preserves BOM, backs up exact bytes and rejects stale hashes', async t => {
  const f = await fixture(t); const before = Buffer.from('\uFEFF/JOB\r\n//NAME MAIN\r\n//INST\r\nNOP\r\nEND\r\n'); await fs.writeFile(f.file, before);
  const args = { deviceId: 'r', name: 'MAIN.JBI', expectedHash: hash(before), text: before.toString('utf8').replace('NOP', "NOP\r\n'KI") };
  assert.equal((await f.call('project_edit_file', args)).state, 'cancelled'); assert.deepEqual(await fs.readFile(f.file), before); assert.equal(f.controls.previews.length, 1);
  f.controls.answer = () => 'Bestätigen'; const result = await f.call('project_edit_file', args);
  assert.equal(result.state, 'applied-local'); assert.deepEqual(await fs.readFile(result.backup), before); assert.equal((await fs.readFile(f.file))[0], 239);
  await assert.rejects(f.call('project_edit_file', args), /verändert/); assert.equal(f.sim.requests.length, 0);
});
test('MCP edit revalidates cancellation, concurrent changes and project replacement after modal', async t => {
  const f = await fixture(t), bytes = await fs.readFile(f.file), args = { deviceId: 'r', name: 'MAIN.JBI', expectedHash: hash(bytes), text: 'changed' };
  const cancel = new AbortController(); f.controls.answer = () => { cancel.abort(); return 'Bestätigen'; };
  await assert.rejects(f.call('project_edit_file', args, cancel.signal), /abgebrochen/); assert.deepEqual(await fs.readFile(f.file), bytes);
  f.controls.answer = async () => { await fs.writeFile(f.file, 'external edit'); return 'Bestätigen'; };
  await assert.rejects(f.call('project_edit_file', args), /verändert|geändert/); assert.equal(await fs.readFile(f.file, 'utf8'), 'external edit');
  await fs.writeFile(f.file, bytes); f.controls.answer = () => { f.project.root += '-other'; return 'Bestätigen'; };
  await assert.rejects(f.call('project_edit_file', args), /Projekt/); assert.deepEqual(await fs.readFile(f.file), bytes);
});
test('MCP read-only denies controls, upload and deletion even when approval would be accepted', async t => {
  const f = await fixture(t); f.controls.answer = () => 'Ausführen';
  for (const [name, args] of [['robot_command', { operation: 'servo', args: { on: true } }], ['robot_apply_upload', { planId: 'fake' }], ['robot_delete_job', { name: 'MAIN.JBI' }]]) await assert.rejects(f.call(name, { deviceId: 'r', ...args }), /lesend/);
  await assert.rejects(f.call('robot_read', { deviceId: 'r', operation: 'servo', args: { on: true } }), /Leseoperationen/);
  assert.equal(f.controls.prompts.length, 0); assert.equal(f.sim.requests.length, 0);
});
test('MCP control reuses IDE confirmation, cancels pending approval and sends once after approval', async t => {
  const f = await fixture(t); f.d.readOnly = false; await f.call('robot_connect', { deviceId: 'r' });
  const args = { deviceId: 'r', operation: 'servo', args: { on: true } };
  assert.equal((await f.call('robot_command', args)).state, 'cancelled'); assert.equal(f.sim.requests.length, 0);
  const cancel = new AbortController(); f.controls.answer = () => { cancel.abort(); return 'Ausführen'; };
  await assert.rejects(f.call('robot_command', args, cancel.signal), /abgebrochen/); assert.equal(f.sim.requests.length, 0);
  f.controls.answer = () => 'Ausführen'; const result = await f.call('robot_command', args); assert.equal(result.state, 'acknowledged');
  assert.equal(f.sim.requests.filter(r => r.readUInt16LE(24) === 0x83).length, 1); assert.match(f.controls.prompts.at(-1)[0], /KI-Auftrag/);
  f.controls.answer = () => undefined; assert.equal((await f.call('robot_command', args)).state, 'cancelled'); // No stale success from prior operation.
});
test('MCP online compare/download use selected types, explicit overwrite approval and local backup', async t => {
  const f = await fixture(t); await f.call('robot_connect', { deviceId: 'r' });
  assert.deepEqual(await f.call('robot_read', { deviceId: 'r', operation: 'status', args: {} }), { word1: 192, word2: 0 });
  const names = await f.call('robot_list_files', { deviceId: 'r', types: ['JBI'] }); assert.ok(names.names.includes('MAIN.JBI')); assert.ok(names.names.every(n => n.endsWith('.JBI')));
  const report = await f.call('robot_compare', { deviceId: 'r', types: ['JBI'] }); assert.equal(report.state, 'complete'); assert.equal(f.options.comparisons.get('r').id, report.id);
  await fs.writeFile(f.file, 'local version'); const args = { deviceId: 'r', types: ['JBI'], names: ['MAIN.JBI'] };
  assert.equal((await f.call('robot_download', args)).state, 'cancelled'); assert.equal(await fs.readFile(f.file, 'utf8'), 'local version');
  f.controls.answer = () => 'Bestätigen'; const result = await f.call('robot_download', args); assert.equal(result.state, 'complete'); assert.equal(await fs.readFile(result.files[0].backup, 'utf8'), 'local version');
  const plan = await f.call('robot_prepare_upload', { deviceId: 'r', names: ['MAIN.JBI'] }); assert.equal(plan.state, 'prepared'); assert.equal(f.options.plans.get('r').id, plan.id);
  assert.equal(f.sim.requests.filter(r => r[9] === 2 && r[29] === 0x15).length, 0);
});
test('MCP upload binds exact plan ID, shows diff, declines without writing and rechecks hashes after approval', async t => {
  const f = await fixture(t); f.d.readOnly = false; await f.call('robot_connect', { deviceId: 'r' });
  await fs.writeFile(f.file, (await fs.readFile(f.file, 'utf8')).replace('END\r\n', "'local\r\nEND\r\n")); const plan = await f.call('robot_prepare_upload', { deviceId: 'r', names: ['MAIN.JBI'] });
  await assert.rejects(f.call('robot_apply_upload', { deviceId: 'r', planId: 'different' }), /Transferplan/);
  const args = { deviceId: 'r', planId: plan.id }; assert.equal((await f.call('robot_apply_upload', args)).state, 'cancelled'); assert.equal(f.controls.previews.length, 1);
  f.controls.answer = async () => { await fs.appendFile(f.file, 'another edit'); return 'Bestätigen'; };
  await assert.rejects(f.call('robot_apply_upload', args), /Lokaler Stand/); assert.equal(plan.state, 'failed'); assert.equal(f.sim.requests.length, 0);
});
test('IDE bridge authenticates, rejects browser origins/hosts, rotates secret and cancels on stop', async t => {
  const root = await folder(t); let calls = 0, aborted;
  const bridge = new IdeBridge({ file: path.join(root, 'connection.json'), invoke: async (_, signal) => { calls++; return new Promise(resolve => { signal.addEventListener('abort', () => { aborted = true; resolve({ cancelled: true }); }, { once: true }); }); } }); t.after(() => bridge.stop());
  await bridge.start(); let descriptor = JSON.parse(await fs.readFile(bridge.file));
  const url = `http://127.0.0.1:${descriptor.port}/rpc`, headers = { 'content-type': 'application/json', authorization: `Bearer ${descriptor.token}` };
  for (const bad of [{ ...headers, authorization: 'Bearer bad' }, { ...headers, origin: 'https://attacker.example' }]) assert.equal((await fetch(url, { method: 'POST', headers: bad, body: '{}' })).status, 403);
  const badHost = await new Promise((resolve, reject) => { const req = require('node:http').request(url, { method: 'POST', headers: { ...headers, host: 'attacker.example' } }, res => { res.resume(); resolve(res.statusCode); }); req.on('error', reject); req.end('{}'); }); assert.equal(badHost, 403);
  assert.equal(calls, 0);
  const duplicate = new IdeBridge({ file: bridge.file, invoke: async () => {} }); await assert.rejects(duplicate.start(), /anderen IDE-Fenster/);
  const pending = fetch(url, { method: 'POST', headers, body: '{"kind":"tool","name":"test"}' }).catch(() => {});
  while (!calls) await new Promise(r => setTimeout(r, 5)); await bridge.stop(); await pending; assert.equal(aborted, true); await assert.rejects(fs.access(bridge.file));
  await bridge.start(); const second = JSON.parse(await fs.readFile(bridge.file)); assert.notEqual(second.token, descriptor.token);
});
test('official MCP client initializes bundled stdio server and uses resources/tools against real IDE adapter', async t => {
  const f = await fixture(t), bridge = new IdeBridge({ file: path.join(f.root, 'connection.json'), invoke: f.invoke }); t.after(() => bridge.stop()); await bridge.start();
  const transport = new StdioClientTransport({ command: process.execPath, args: [path.resolve(__dirname, '../src/vendor/mcp-server.cjs'), '--connection', bridge.file], stderr: 'pipe' });
  const client = new Client({ name: 'pid-test', version: '1.0.0' }); t.after(() => client.close());
  await client.connect(transport); assert.equal(client.getServerVersion().name, 'pidRoboStudio');
  const tools = await client.listTools(); assert.equal(tools.tools.length, TOOLS.length); assert.equal(tools.tools.find(t => t.name === 'robot_command').annotations.readOnlyHint, false);
  assert.equal(tools.tools.filter(t => t.name.startsWith('viewer_')).length, 6);
  f.controls.viewerRequest = async (name, args) => ({ image: { mimeType: 'image/png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1sAAAAASUVORK5CYII=' }, width: 1, height: 1, scene: { deviceId: args.deviceId } });
  const capture = await client.callTool({ name: 'viewer_capture', arguments: { deviceId: 'r' } });
  assert.equal(capture.isError, undefined); assert.equal(capture.content[1].type, 'image'); assert.equal(capture.content[1].mimeType, 'image/png');
  assert.equal(JSON.parse(capture.content[0].text).scene.deviceId, 'r'); assert.equal(f.sim.requests.length, 0);
  assert.equal((await client.listResources()).resources.length, 2); const resource = await client.readResource({ uri: 'pidrobostudio://project' }); assert.equal(JSON.parse(resource.contents[0].text).devices[0].host, '127.0.0.1');
  const read = await client.callTool({ name: 'project_read_file', arguments: { deviceId: 'r', name: 'MAIN.JBI' } }); assert.equal(read.isError, undefined); assert.match(JSON.parse(read.content[0].text).text, /\/JOB/);
  const denied = await client.callTool({ name: 'robot_command', arguments: { deviceId: 'r', operation: 'servo', args: { on: true } } }); assert.equal(denied.isError, true); assert.match(denied.content[0].text, /lesend/);
  // Cancel a real stdio request while its IDE confirmation is still open.
  let accept, reached; const waiting = new Promise(resolve => { reached = resolve; });
  f.controls.answer = () => new Promise(resolve => { accept = resolve; reached(); });
  const before = await fs.readFile(f.file), controller = new AbortController();
  const pending = client.callTool({ name: 'project_edit_file', arguments: { deviceId: 'r', name: 'MAIN.JBI', expectedHash: hash(before), text: 'cancelled proposal' } }, undefined, { signal: controller.signal });
  const rejection = assert.rejects(pending); await waiting; controller.abort(); await rejection;
  // The notification reaches the SDK handler, aborts its HTTP call and invalidates approval.
  for (let i = 0; i < 100 && ![...bridge.pending].every(c => c.signal.aborted); i++) await new Promise(r => setTimeout(r, 5));
  assert.ok([...bridge.pending].every(c => c.signal.aborted)); accept('Bestätigen');
  while (bridge.pending.size) await new Promise(r => setTimeout(r, 5)); assert.deepEqual(await fs.readFile(f.file), before);
  await bridge.stop(); const offline = await client.callTool({ name: 'project_info' }); assert.equal(offline.isError, true); assert.match(offline.content[0].text, /starten/);
});
