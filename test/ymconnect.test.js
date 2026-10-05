'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os');
const { EventEmitter } = require('node:events');
const { PassThrough, Writable } = require('node:stream');
const { spawnSync } = require('node:child_process');
const { YmConnectClient } = require('../src/ymconnect-client');
const { angleJoints } = require('../src/ymconnect-model');
const { parseUrdf } = require('../src/robot-model');
const { importPreset } = require('../src/robot-presets');
const { createRobotTools } = require('../src/studio-robot');
const { RobotSession } = require('../src/studio-session');
const root = path.resolve(__dirname, '..');
const device = { id: 'r', host: '127.0.0.1', port: 10041, monitorPort: 10040, readOnly: true };
const degrees = [142.4379, 19.7583, -42.3005, -56.7928, 73.2482, 23.1292, 0, 0];
const labels = ['S', 'L', 'U', 'R', 'B', 'T'];
const sample = (id = 1) => ({ protocol: 1, id, ok: true, sdk: '1.1.10', group: 1, unit: 'degree', at: new Date().toISOString(), model: '1-06VXCP20-B0*(H', degrees: [...degrees] });
const turn = () => new Promise(resolve => setImmediate(resolve));
function fakeClient(options = {}) {
  const children = [];
  const client = new YmConnectClient(root, { platform: 'win32', arch: 'x64', ...options, launch(exe, args, config) {
    assert.equal(exe, path.join(root, 'resources/native/win32-x64/pidrobostudio-ymconnect.exe'));
    assert.deepEqual(args, ['--stdio']); assert.equal(config.shell, false); assert.equal(config.windowsHide, true);
    const child = new EventEmitter(); Object.assign(child, { stdout: new PassThrough(), stderr: new PassThrough(), requests: [], kills: 0 });
    child.stdin = new Writable({ write(data, _, done) { child.requests.push(JSON.parse(data.toString())); done(); } });
    child.respond = data => child.stdout.write(JSON.stringify(data) + '\n');
    child.kill = () => { child.kills++; if (!options.manualClose) setImmediate(() => child.emit('close', 1)); return true; };
    children.push(child); return child;
  } });
  return { client, children };
}

test('YMConnect transports only angle reads, reuses its process, validates target before launch', async t => {
  const { client, children } = fakeClient(); t.after(() => client.dispose());
  for (const bad of [{ ...device, host: 'localhost' }, { ...device, monitorPort: 42 }, { ...device, port: 42 }]) await assert.rejects(client.read(bad, 1));
  await assert.rejects(client.read(device, 0)); assert.equal(children.length, 0);
  for (let id = 1; id <= 2; id++) {
    const pending = client.read(device, 1); const child = children[0];
    assert.deepEqual(child.requests.at(-1), { protocol: 1, id, operation: 'readAngles', host: device.host, group: 1 });
    await assert.rejects(client.read(device, 1), /läuft bereits/);
    child.respond(sample(id)); assert.deepEqual((await pending).degrees, degrees);
  }
  assert.equal(children.length, 1);
  const unsupported = fakeClient({ platform: 'linux' }); await assert.rejects(unsupported.client.read(device, 1), /Windows x64/); assert.equal(unsupported.children.length, 0);
});

test('saved pulse conversion validates integers and carries supplied target without a read command', async t => {
  const {client,children}=fakeClient();t.after(()=>client.dispose());
  for(const pulses of [[1],Array(8).fill(0.5),Array(8).fill(2147483648),Array(8).fill(NaN)])await assert.rejects(client.convert(device,1,pulses),/Pulsdaten/);
  assert.equal(children.length,0);
  const pulses=[545425,75659,-117730,-151711,171944,54294,0,0],pending=client.convert(device,1,pulses);
  assert.deepEqual(children[0].requests[0],{protocol:1,id:1,operation:'convertPulses',host:device.host,group:1,pulses});
  children[0].respond(sample());assert.deepEqual((await pending).degrees,degrees);
});

test('YMConnect rejects wrong identity, units, stale timestamps, missing/nonfinite angles and excessive output', async () => {
  const cases = [s => ({ ...s, id: 50 }), s => ({ ...s, group: 2 }), s => ({ ...s, unit: 'pulse' }), s => ({ ...s, sdk: 'other' }), s => ({ ...s, at: '2000-01-01' }), s => ({ ...s, degrees: [1, 2] }), s => ({ ...s, degrees: [null, ...s.degrees.slice(1)] }), s => ({ ...s, degrees: ['1', ...s.degrees.slice(1)] })];
  for (const change of cases) {
    const { client, children } = fakeClient(); const pending = assert.rejects(client.read(device, 1), /Ungültige/);
    children[0].respond(change(sample())); await pending; assert.equal(client.child, undefined);
  }
  const { client, children } = fakeClient(); const pending = assert.rejects(client.read(device, 1), /zu groß/); children[0].stdout.write('x'.repeat(16385)); await pending;
});

test('controller errors never return a pose; a crashed helper can restart', async t => {
  const { client, children } = fakeClient(); t.after(() => client.dispose());
  let pending = assert.rejects(client.read(device, 1), /123/); children[0].respond({ protocol: 1, id: 1, ok: false, error: 'Status 123' }); await pending;
  pending = assert.rejects(client.read(device, 1), /beendet/); children[0].emit('close', 42); await pending;
  const read = client.read(device, 1); children[1].respond(sample(3)); assert.deepEqual((await read).degrees, degrees);
});

test('abort and timeout keep the request pending until the native process has actually closed', async () => {
  for (const timeout of [false, true]) {
    const { client, children } = fakeClient({ manualClose: true, timeoutMs: timeout ? 15 : 1000 });
    const controller = new AbortController(); let done = false;
    const pending = assert.rejects(client.read(device, 1, controller.signal), /abgebrochen|Timeout/).then(() => { done = true; });
    if (timeout) await new Promise(r => setTimeout(r, 30)); else controller.abort();
    await turn(); assert.equal(done, false); assert.equal(children[0].kills, 1);
    children[0].respond(sample()); await turn(); assert.equal(done, false);
    children[0].emit('close', 1); await pending; assert.equal(done, true);
  }
});

test('a missing helper returns a concrete launch error without hanging', async () => {
  const client = new YmConnectClient(path.join(root, 'tmp/nonexistent-ymconnect-root'), { platform: 'win32', arch: 'x64' });
  await assert.rejects(client.read(device, 1), /konnte nicht gestartet werden/); assert.equal(client.child, undefined);
});

test('HC20DTP controller angles map to exact bundled kinematics; unknown or modified models never auto-map', async () => {
  const model = parseUrdf(await fs.readFile(path.join(root, 'resources/models/motoman_hc20_support/urdf/hc20dtp.urdf'), 'utf8'));
  const joints = await angleJoints(model, sample(), labels, 6, root);
  assert.deepEqual(Object.values(joints), degrees.slice(0, 6).map(d => d * Math.PI / 180));
  const { forward } = await import('../frontend/kinematics.mjs');
  const transforms = forward(model, joints), tcp = transforms.get('base').clone().invert().multiply(transforms.get('tool0'));
  const actual = tcp.elements.slice(12, 15).map(v => v * 1000), expected = [-543.771, 620.331, -7.473];
  assert.ok(Math.hypot(...actual.map((v, i) => v - expected[i])) < 0.001, JSON.stringify(actual));
  for (const [m, s, names, count] of [[model, { ...sample(), model: 'GP12' }, labels, 6], [model, { ...sample(), model: 'HC20DTPX' }, labels, 6], [model, sample(), [], 6], [model, sample(), labels, 8], [model, { ...sample(), degrees: [10000, ...degrees.slice(1)] }, labels, 6]]) await assert.rejects(angleJoints(m, s, names, count, root));
  const modified = structuredClone(model); modified.joints.find(j => j.name === 'joint_2_l').axis = [0, 0, 1];
  await assert.rejects(angleJoints(modified, sample(), labels, 6, root), /URDF passt nicht/);
});

test('Studio follows direct angles without pulse calibration, falls back visibly, honors HSES-only, and discards cancelled reads', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pid-angles-')); t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await importPreset('hc20dtp', root, dir); const mappingFile = path.join(dir, '.inform-studio/robot-model.json'), before = await fs.readFile(mappingFile);
  const socket = require('node:dgram').createSocket('udp4'); await new Promise(r => socket.bind(0, '127.0.0.1', r)); t.after(() => new Promise(r => socket.close(r)));
  const commands = []; socket.on('message', (request, remote) => {
    const command = request.readUInt16LE(24); commands.push(command); assert.ok([0x74, 0x75].includes(command));
    const size = command === 0x74 ? 32 : 44, reply = Buffer.alloc(32 + size);
    reply.write('YERC'); reply.writeUInt16LE(32, 4); reply.writeUInt16LE(size, 6); reply[8] = 3; reply[9] = 1; reply[10] = 1; reply[11] = request[11]; reply[24] = 0x81; reply.writeUInt32LE(0x80000000, 12);
    if (command === 0x74) labels.forEach((label, i) => reply.write(label, 32 + i * 4));
    else for (let i = 0; i < 6; i++) reply.writeInt32LE(i + 1, 52 + i * 4);
    socket.send(reply, remote.port, remote.address);
  });
  const d = { ...device, monitorPort: socket.address().port }, current = new RobotSession(d, undefined, async () => async () => {}); current.connected = true;
  t.after(() => current.dispose()); let calls = 0, source = 'auto', implementation = async () => sample(), released;
  const reader = { async read() { calls++; assert.equal(current.busy, true); return implementation(); }, async convert(target,group,pulses){assert.equal(current.busy,true);assert.equal(target.id,d.id);assert.equal(group,1);assert.deepEqual(pulses,[100,200,300,400,500,600,0,0]);return implementation();}, async dispose() { if (released) { released(); released = undefined; } } };
  const messages=[];
  const studio = createRobotTools({ project: { root: dir, data:{devices:[d]}, activeId: 'r', device: () => d, folder: () => dir }, context: { extensionUri: { fsPath: root } }, vscode: { window: {} }, session: () => current, publish() {}, post(message) { messages.push(message); }, busy: () => true, requireOnline() {}, poseSource: () => source, angleReaderFactory: () => reader }); t.after(() => studio.dispose());
  await studio.handle({ action: 'robotLoad' }, d); await studio.handle({ action: 'robotRead' }, d);
  let live = studio.view(d).live; assert.equal(live.source, 'ymconnect'); assert.equal(live.modelQuality, 'good'); assert.equal(live.mappingSource, 'controller-angles'); assert.equal(live.axisCount, 6);
  implementation = async () => { throw Error('SDK unavailable'); }; await studio.handle({ action: 'robotRead' }, d);
  live = studio.view(d).live; assert.equal(live.quality, 'good'); assert.equal(live.source, 'hses'); assert.equal(live.joints, undefined); assert.match(live.sourceError, /SDK unavailable/);
  await studio.handle({ action: 'robotRead' }, d); assert.equal(calls, 2, 'backoff must suppress repeated SDK launches');
  source = 'hses'; await studio.handle({ action: 'robotRead' }, d); assert.equal(calls, 2); assert.equal(studio.view(d).live.sourceError, undefined);
  source = 'auto'; implementation = async () => new Promise(resolve => { released = () => resolve(sample()); });
  const read = studio.handle({ action: 'robotLive' }, d); while (!released) await turn(); studio.pause(); await read;
  assert.equal(studio.view(d).live.quality, 'unknown'); assert.equal(studio.view(d).enabled, false);
  await fs.writeFile(path.join(dir,'VAR.DAT'),'///P\n"PULSE"0,0,0,000000000000000000000000,0,0,100,200,300,400,500,600,0,0');
  studio.setManual(d,true);implementation=async()=>sample();
  await studio.handle({action:'robotPositionConvert',key:'var:P0',requestId:1},d);
  let converted=messages.at(-1);assert.equal(converted.type,'robotPositionConverted');assert.equal(converted.error,undefined);assert.equal(converted.item.reason,undefined);assert.deepEqual(Object.values(converted.item.joints),degrees.slice(0,6).map(v=>v*Math.PI/180));
  implementation=async()=>{throw Error('Umrechnung nicht verfügbar');};
  await studio.handle({action:'robotPositionConvert',key:'var:P0',requestId:2},d);assert.match(messages.at(-1).error,/nicht verfügbar/);assert.equal(messages.at(-1).item,undefined);
  implementation=async()=>new Promise(resolve=>{released=()=>resolve(sample());});
  const conversion=studio.handle({action:'robotPositionConvert',key:'var:P0',requestId:3},d);while(!released)await turn();studio.pause(d);await conversion;assert.match(messages.at(-1).error,/verworfen/);
  current.connected=false;await studio.handle({action:'robotPositionConvert',key:'var:P0',requestId:4},d);assert.match(messages.at(-1).error,/verbinden/);
  assert.deepEqual(await fs.readFile(mappingFile), before, 'direct angles must not mutate stored pulse calibration');
});

test('packaged native helper accepts status zero and rejects writes and malformed conversions before connecting', { skip: process.platform !== 'win32' || process.arch !== 'x64' }, () => {
  const exe = path.join(root, 'resources/native/win32-x64/pidrobostudio-ymconnect.exe');
  const options = { encoding: 'utf8', windowsHide: true, timeout: 15000 };
  const check = spawnSync(exe, ['--self-test'], options); assert.equal(check.status, 0, check.stderr || check.error?.message); assert.equal(JSON.parse(check.stdout).zeroStatusAccepted, true);
  const requests = ['servo', 'move', 'writeVariable'].map((operation, i) => JSON.stringify({ protocol: 1, id: i + 1, operation, host: '192.0.2.1', group: 1 })).concat([JSON.stringify({protocol:1,id:4,operation:'convertPulses',host:'192.0.2.1',group:1,pulses:[0.5,0,0,0,0,0,0,0]}),JSON.stringify({protocol:1,id:5,operation:'convertPulses',host:'192.0.2.1',group:1,pulses:[0]})]).join('\n') + '\n';
  const invalid = spawnSync(exe, ['--stdio'], { ...options, input: requests }); assert.equal(invalid.status, 0, invalid.stderr);
  const replies = invalid.stdout.trim().split('\n').map(JSON.parse); assert.equal(replies.length, 5); assert.ok(replies.slice(0,3).every(r => r.ok === false && /Ungültige lesende/.test(r.error)));assert.ok(replies.slice(3).every(r=>r.ok===false&&/Pulsdaten/.test(r.error)));
});
