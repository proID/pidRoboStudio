'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const dgram = require('node:dgram');
const { LadderOnline, operandAddress, readOperands } = require('../src/ladder-online');
const { HsesMonitor } = require('../src/hses-monitor');
const { drawNetwork, pathState } = require('../frontend/ladder-drawing');
const ladder = require('../src/ladder');
function fixture() {
  let time = 10000, notifications = 0;
  const document = { dirty: false, revision: 0, view: () => ({ networks: [{ id: 'n', graph: {}, instructions: [{ args: ['#00030', '#00031', '#10014', 'M010'] }] }] }) };
  let target = { key: 'r1', label: 'R1', connected: true, busy: false, device: {}, run: fn => fn(new AbortController().signal) };
  let watch = async item => item.kind === 'MREG' ? 25 : 17;
  const live = new LadderOnline({ document, target: () => target, publish: () => notifications++, monitorFactory: () => ({ watch: (...args) => watch(...args) }), now: () => time, autoStart: false });
  live.setNetworks(['n']);
  return { live, document, setTarget: value => target = value, getTarget: () => target, setWatch: value => watch = value, advance: ms => time += ms, notifications: () => notifications };
}
test('logical operands use CIO byte addresses, preserve word width and never treat an invalid bit as a relay', async () => {
  assert.equal(operandAddress('#00030').index, 3); assert.equal(operandAddress('#40044').index, 4004);
  assert.equal(operandAddress('#70017').bit, 7); assert.equal(operandAddress('M010').index, 10);
  for (const value of ['#00018', '#00000', '#99990', 'M1000', 'W#10011', 'W#15120', '12']) assert.equal(operandAddress(value), undefined, value);
  const reads = []; const values = await readOperands({ watch: async i => { reads.push(i); return i.kind === 'MREG' ? 300 : i.index === 1 ? 0x81 : 0x12; } }, ['#00010', '#00017', '#00011', 'W#00010', 'M010']);
  assert.equal(reads.length, 3, 'bits and words share deduplicated byte reads');
  assert.equal(values['#00017'].bit, true); assert.equal(values['#00011'].bit, false); assert.equal(values['W#00010'].word, 0x1281); assert.equal(values.M010.value, 300);
});
test('only explicit Online starts sampling; Stop, hidden panels, disconnects and expiration invalidate values', async () => {
  const f = fixture(); await f.live.tick(); assert.deepEqual(f.live.view().values, {});
  f.live.start(); await f.live.tick(); assert.equal(f.live.view().values['#00030'].bit, true);
  f.advance(6000); assert.deepEqual(f.live.view().values, {}); assert.equal(f.live.view().status, 'stale');
  await f.live.tick(); assert.equal(f.live.view().status, 'live');
  f.live.setVisible(false); assert.deepEqual(f.live.view().values, {}); await f.live.tick(); assert.equal(f.live.view().status, 'paused');
  f.live.setVisible(true); await f.live.tick(); assert.equal(f.live.view().status, 'live');
  f.setTarget({ ...f.getTarget(), connected: false }); f.advance(1000); await f.live.tick(); assert.deepEqual(f.live.view().values, {});
  f.live.stop(); assert.equal(f.live.view().enabled, false); f.live.dispose();
});
test('pending replies cannot repaint a stopped view or a new robot; serialized polls do not accumulate', async () => {
  const f = fixture(); let finish, calls = 0;
  f.setWatch(() => { calls++; return new Promise(resolve => { finish = resolve; }); });
  f.live.start(); const pending = f.live.tick(); await f.live.tick(); assert.equal(calls, 1);
  f.live.stop(); finish(1); await pending; assert.deepEqual(f.live.view().values, {});
  f.setWatch(async () => 1); f.live.start(); f.setTarget({ ...f.getTarget(), key: 'r2' }); await f.live.tick(); assert.equal(f.live.enabled, false); assert.deepEqual(f.live.view().values, {}); f.live.dispose();
});
test('timeouts invalidate every value; unsupported individual bytes are unknown and selection/dirty guards work', async () => {
  const f = fixture();
  f.document.dirty = true; assert.throws(() => f.live.start(), /speichern/); f.document.dirty = false;
  assert.throws(() => f.live.setNetworks(['forged']), /aktuell/); assert.throws(() => f.live.setNetworks(Array(17).fill('n')));
  f.live.start(); f.setWatch(async () => { throw new Error('Timeout'); }); await f.live.tick(); assert.equal(f.live.view().status, 'error'); assert.deepEqual(f.live.view().values, {});
  const controller = Object.assign(new Error('Nicht unterstützt'), { controller: true });
  const values = await readOperands({ watch: async i => { if (i.index === 1) throw controller; return 255; } }, ['#00010', 'W#00010', '#10010']);
  assert.equal(values['#00010'].quality, 'unknown'); assert.equal(values['W#00010'].quality, 'unknown'); assert.equal(values['#10010'].bit, true); f.live.dispose();
});
test('native undo or reload stops Online before reading a changed local program', async () => {
  const f = fixture(); f.live.start(); await f.live.tick(); f.document.revision++; await f.live.tick(); assert.equal(f.live.enabled, false); assert.deepEqual(f.live.view().values, {}); f.live.dispose();
});

test('UDP ladder reads have no payload and use only Get Single for I/O bytes and registers', async t => {
  const socket = dgram.createSocket('udp4'); await new Promise(resolve => socket.bind(0, '127.0.0.1', resolve)); t.after(() => new Promise(resolve => socket.close(resolve)));
  const requests = [];
  socket.on('message', (req, remote) => {
    requests.push(Buffer.from(req)); const command = req.readUInt16LE(24), payload = command === 0x78 ? Buffer.from([16]) : Buffer.from([25, 0]);
    const reply = Buffer.alloc(32 + payload.length); req.copy(reply); reply.writeUInt16LE(payload.length, 6); reply[10] = 1; reply.fill(0, 24, 32); reply[24] = 0x8e; payload.copy(reply, 32); socket.send(reply, remote.port, remote.address);
  });
  const values = await readOperands(new HsesMonitor({ host: '127.0.0.1', monitorPort: socket.address().port, timeoutMs: 100, retries: 0 }), ['#00014', '#40044', 'M010']);
  assert.equal(values['#00014'].bit, true); assert.equal(values.M010.value, 25);
  assert.deepEqual(requests.map(r => r.readUInt16LE(26)), [1, 4004, 10]);
  for (const req of requests) { assert.equal(req.length, 32); assert.equal(req.readUInt16LE(6), 0); assert.equal(req[29], 0x0e); assert.ok([0x78, 0x79].includes(req.readUInt16LE(24))); }
});
test('online drawing shows NC contact conduction, actual bit state, coil state and timer values; stale data never stays green', () => {
  const original = global.document;
  const create = tag => ({ tag, attrs: {}, children: [], setAttribute(k, v) { this.attrs[k] = v; }, append(...children) { this.children.push(...children); } });
  const m = ladder.attachMetadata(ladder.parse(Buffer.from('/CIOPRG YBS\nPART 1\nSTR #80011\nOUT #70025\nPART 2\nSTR-NOT #00030\nTMR M010,25\nOUT #00014\nEND\n'))), n = ladder.networks(m).find(n => n.part === 2);
  const canvas = { scrollLeft: 0, contains: () => false, replaceChildren() {}, append(drawing) { this.drawing = drawing; } };
  const online = { enabled: true, status: 'live', validUntil: Date.now() + 5000, values: { '#00030': { quality: 'good', bit: false }, '#00014': { quality: 'good', bit: true }, M010: { quality: 'good', value: 12 } } };
  try {
    global.document = { activeElement: null, createElementNS: (_, tag) => create(tag) };
    drawNetwork(n, canvas, 1, { zoom: 1, signals: {}, online, select() {} });
    assert.ok(canvas.drawing.children.some(n => n.tag === 'line' && n.attrs.class === 'symbol-line live-on'));
    assert.ok(canvas.drawing.children.some(n => n.tag === 'path' && n.attrs.class === 'coil live-on'));
    assert.ok(canvas.drawing.children.some(n => n.tag === 'text' && n.textContent === '0'));
    assert.ok(canvas.drawing.children.some(n => n.tag === 'line' && n.attrs.class === 'wire live-on'));
    assert.ok(canvas.drawing.children.some(n => n.tag === 'line' && n.attrs.class === 'wire live-unknown'));
    assert.ok(canvas.drawing.children.some(n => n.tag === 'line' && n.attrs.class === 'rail live-on'));
    assert.ok(canvas.drawing.children.some(n => n.tag === 'text' && n.textContent === 'M010 = 12'));
    online.validUntil = 0; drawNetwork(n, canvas, 1, { zoom: 1, signals: {}, online, select() {} });
    assert.ok(!canvas.drawing.children.some(n => n.attrs.class?.endsWith('live-on')));
    assert.ok(canvas.drawing.children.some(n => n.tag === 'path' && n.attrs.class === 'coil live-unknown'));
  } finally { if (original === undefined) delete global.document; else global.document = original; }
});

test('active path respects series breaks, NC contacts, parallel bypasses, unknown values and stateful boundaries', () => {
  const contact = (address, op = 'STR') => ({kind:'contact',op,args:[address]});
  const online = {enabled:true,status:'live',validUntil:Date.now()+5000,values:{a:{quality:'good',bit:true},b:{quality:'good',bit:false}}};
  const series={kind:'series',children:[contact('a'),contact('b')]};
  assert.equal(pathState(series,online),false);
  assert.equal(pathState({kind:'parallel',children:[series,contact('b','STR-NOT')]},online),true);
  assert.equal(pathState({kind:'series',children:[contact('a'),contact('unknown')]},online),undefined);
  assert.equal(pathState({kind:'function',op:'TMR',args:['M010','25'],children:[contact('a')]},online),undefined);
  online.validUntil=0;assert.equal(pathState(contact('a'),online),undefined);
});
