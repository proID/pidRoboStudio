'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const dgram = require('node:dgram');
const { HsesMonitor, readPacket, parseWatch, watchList } = require('../src/hses-monitor');
const { HsesClient } = require('../src/hses-client');
const { startSimulator } = require('../tools/studio-simulator');
async function server(t, handler) {
  const socket = dgram.createSocket('udp4'); await new Promise(resolve => socket.bind(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => socket.close(resolve)));
  socket.on('message', (request, remote) => handler(request, bytes => socket.send(bytes, remote.port, remote.address)));
  return new HsesMonitor({ host: '127.0.0.1', monitorPort: socket.address().port, timeoutMs: 40, retries: 0 });
}
function reply(request, data, status = 0) {
  const bytes = Buffer.alloc(32 + data.length); request.copy(bytes); bytes.writeUInt16LE(data.length, 6); bytes[10] = 1; bytes.fill(0, 24, 32); bytes[24] = request[29] | 0x80; bytes[25] = status; data.copy(bytes, 32); return bytes;
}
test('monitor cannot generate a write/control packet; IO bit mapping and watch limits', () => {
  for (const command of [0x80, 0x83, 0x84, 0x85, 0x86, 0x87]) assert.throws(() => readPacket(command, 1, 0, 0));
  for (const command of [0x70, 0x72, 0x73, 0x78, 0x79, 0x7a, 0x7b, 0x7c, 0x7d, 0x7e, 0x89]) for (const attribute of [0, 1]) {
    const bytes = readPacket(command, 1, attribute, 99); assert.equal(bytes.length, 32); assert.equal(bytes.readUInt16LE(6), 0); assert.ok([1, 0x0e].includes(bytes[29]));
  }
  assert.deepEqual(parseWatch('OT#(9)'), { key: 'OT#(9)', kind: 'IO', index: 1002, bit: 0 });
  assert.equal(parseWatch('IN#(4096)').index, 512); assert.equal(parseWatch('IN#(4096)').bit, 7);
  assert.deepEqual(watchList(['I0001', 'i1']).map(v => v.key), ['I1']);
  for (const key of ['IN#(0)', 'OT#(4097)', 'I65536', 'P1', 'D-1']) assert.throws(() => parseWatch(key));
  assert.throws(() => watchList(Array(33).fill('B1')));
});
test('status word decoding uses documented bit offsets and ignores wrong request ids', async t => {
  const monitor = await server(t, (request, send) => {
    const payload = Buffer.alloc(8); payload.writeUInt32LE(64 | 128 | 8); payload.writeUInt32LE(64 | 16 | 2, 4);
    const wrong = reply(request, payload); wrong[11]++; send(wrong); const final = reply(request, payload); final.writeUInt32LE(0x80000000, 12); send(final);
  });
  const status = await monitor.status(); assert.equal(status.play, true); assert.equal(status.teach, false); assert.equal(status.remote, true); assert.equal(status.running, true); assert.equal(status.servo, true); assert.equal(status.alarm, true); assert.equal(status.holdPendant, true); assert.equal(status.holdExternal, false);
});
test('malformed size, controller error and cancellation never yield valid data', async t => {
  const short = await server(t, (req, send) => send(reply(req, Buffer.alloc(4)))); await assert.rejects(short.status(), /statt 8/);
  const badHeader = await server(t, (req, send) => { const bytes = reply(req, Buffer.alloc(8)); bytes.writeUInt16LE(9, 6); send(bytes); }); await assert.rejects(badHeader.status(), /Ungültige/);
  const controller = await server(t, (req, send) => send(reply(req, Buffer.alloc(0), 0x1f))); await assert.rejects(controller.status(), e => e.controller === true);
  const silent = await server(t, () => {}), abort = new AbortController(); const pending = silent.status(abort.signal); abort.abort(); await assert.rejects(pending, /abgebrochen/); assert.equal(silent.busy, false);
});
test('watch decodes signed integers, floats, strings, bits and unsupported fields', async t => {
  const monitor = await server(t, (req, send) => {
    const command = req.readUInt16LE(24); let data;
    if (command === 0x7b) { data = Buffer.alloc(2); data.writeInt16LE(-42); }
    if (command === 0x7c) { data = Buffer.alloc(4); data.writeInt32LE(-100000); }
    if (command === 0x7d) { data = Buffer.alloc(4); data.writeFloatLE(1.25); }
    if (command === 0x7e) { data = Buffer.alloc(16); data.write('test '); }
    if (command === 0x78) data = Buffer.from([0x81]);
    send(reply(req, data || Buffer.alloc(0), data ? 0 : 0x1f));
  });
  for (const [key, value] of [['I0', -42], ['D1', -100000], ['R2', 1.25], ['S3', 'test '], ['IN#(1)', true], ['IN#(2)', false], ['IN#(8)', true]]) assert.equal(await monitor.watch(parseWatch(key)), value);
  const result = await monitor.sample(['I0', 'B0']); assert.equal(result.quality, 'partial'); assert.equal(result.status, undefined); assert.equal(result.values[0].value, -42); assert.equal(result.values[1].quality, 'unknown');
});
test('loopback demo integrates multiblock file reads and robot diagnosis, rejects upload', async t => {
  const simulator = await startSimulator({ filePort: 0, monitorPort: 0 }); t.after(() => simulator.close());
  const client = new HsesClient({ host: '127.0.0.1', port: simulator.filePort, timeoutMs: 100, retries: 0 });
  assert.ok((await client.list('JBI')).includes('PATH.JBI'));
  assert.match((await client.download('PATH.JBI')).toString(), /MOVL C00002/);
  await assert.rejects(client.upload('MAIN.JBI', Buffer.from('overwrite')), /Controllerfehler/);
  assert.match((await client.download('MAIN.JBI')).toString(), /CALL JOB:PATH/);
  const monitor = new HsesMonitor({ host: '127.0.0.1', monitorPort: simulator.monitorPort });
  const sample = await monitor.sample(['I0', 'IN#(1)']); assert.equal(sample.quality, 'good'); assert.equal(sample.job.name, 'MAIN'); assert.equal(sample.system.model, 'Loopback');
});

test('robot tile lamps read the 14 received CIO inputs from exactly two read-only bytes',async t=>{
 const requests=[];const monitor=await server(t,(request,send)=>{requests.push(request);const command=request.readUInt16LE(24),index=request.readUInt16LE(26);let data;if(command===0x78){assert.ok([2007,2008].includes(index));data=Buffer.from([index===2007?0x55:0xa5]);}else if(command===0x72)data=Buffer.alloc(8);else if(command===0x73)data=Buffer.alloc(44);else if(command===0x89)data=Buffer.alloc(48);else throw Error('Unexpected command');send(reply(request,data));});
 const {SIGNAL_LAMPS}=require('../src/robot-signal-lamps'),sample=await monitor.sample([],undefined,{signalLamps:true});assert.equal(sample.signalLamps.length,14);assert.equal(sample.quality,'good');assert.deepEqual(requests.filter(r=>r.readUInt16LE(24)===0x78).map(r=>r.readUInt16LE(26)),[2007,2008]);
 for(const lamp of sample.signalLamps){const d=SIGNAL_LAMPS.find(s=>s.address===lamp.address);assert.equal(lamp.value,!!((d.index===2007?0x55:0xa5)&(1<<d.bit)));assert.equal(lamp.quality,'good');}
 assert.ok(!sample.signalLamps.some(s=>['#20077','#20081'].includes(s.address)));assert.ok(requests.every(r=>r.length===32&&[0x01,0x0e].includes(r[29])));
});
test('lamp byte failures stay unknown without inventing OFF and aborts propagate',async()=>{
 const {readSignalLamps}=require('../src/robot-signal-lamps');const monitor={watch:async item=>{if(item.index===2007)throw Error('Read unavailable');return 255;}};
 const values=await readSignalLamps(monitor);assert.ok(values.filter(v=>v.address.startsWith('#2007')).every(v=>v.quality==='unknown'&&v.value===undefined));assert.ok(values.filter(v=>v.address.startsWith('#2008')).every(v=>v.quality==='good'&&v.value===true));
 const abort=new AbortController();await assert.rejects(readSignalLamps({watch:async()=>{abort.abort();throw Error('Cancelled');}},abort.signal),/Cancelled/);
});
