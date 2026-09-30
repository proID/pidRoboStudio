'use strict';
// Explicit loopback-only, read-only protocol fixture. Not a robot execution simulator.
const dgram = require('node:dgram');
const { demoFiles, createDemo } = require('../src/studio-demo');

async function startSimulator({ filePort = 11441, monitorPort = 11440, allowWrites = false, dropWriteReplies = false, fileFixtures = new Map() } = {}) {
  const files = new Map([...demoFiles(), ...fileFixtures]), transactions = new Map(), started = Date.now(), sockets = [];
  const requests = [], variables = new Map(); let status1 = 64 | 128, status2 = 0, selectedJob = 'MAIN';
  const listen = async (port, handler) => {
    const socket = dgram.createSocket('udp4'); sockets.push(socket);
    socket.on('message', (bytes, remote) => {
      if (remote.address !== '127.0.0.1' || bytes.length < 32 || bytes.toString('ascii', 0, 4) !== 'YERC' || bytes.readUInt16LE(6) !== bytes.length - 32) return;
      handler(bytes, reply => socket.send(reply, remote.port, remote.address), `${remote.port}/${bytes[11]}`);
    });
    await new Promise((resolve, reject) => { socket.once('error', reject); socket.bind(port, '127.0.0.1', resolve); }); return socket.address().port;
  };
  const response = (request, data, status = 0, block = 0) => {
    const reply = Buffer.alloc(32 + data.length); request.copy(reply, 0, 0, 32); reply.writeUInt16LE(data.length, 6); reply[10] = 1; reply.writeUInt32LE(block >>> 0, 12); reply.fill(0, 24, 32); reply[24] = request[29] | 0x80; reply[25] = status; data.copy(reply, 32); return reply;
  };
  try {
    filePort = await listen(filePort, (request, send, key) => {
      if (request[9] !== 2) return;
      if (request[29] === 0x09 && allowWrites && request[10] === 0) { requests.push(Buffer.from(request)); const name = request.toString('ascii', 32); const existed = files.delete(name); if (!dropWriteReplies) send(response(request, Buffer.alloc(0), existed ? 0 : 0x1f)); return; }
      if (![0x16, 0x32].includes(request[29])) { send(response(request, Buffer.alloc(0), 0x1f)); return; }
      if (transactions.size > 100) transactions.clear();
      let transaction = transactions.get(key);
      if (request[10] === 0) {
        const name = request.toString('ascii', 32), data = request[29] === 0x32 ? Buffer.from([...files.keys()].filter(file => file.endsWith(name.replace('*', ''))).join('\r\n') + '\r\n') : files.get(name);
        if (!data) { send(response(request, Buffer.alloc(0), 0x1f)); return; }
        transaction = { data }; transactions.set(key, transaction);
      }
      if (!transaction) return;
      const acknowledged = request.readUInt32LE(12);
      if (acknowledged & 0x80000000) { transactions.delete(key); return; }
      const block = request[10] ? acknowledged + 1 : 1, offset = (block - 1) * 479, data = transaction.data.subarray(offset, offset + 479), last = offset + 479 >= transaction.data.length;
      send(response(request, data, 0, block | (last ? 0x80000000 : 0)));
    });
    monitorPort = await listen(monitorPort, (request, send) => {
      if (request[9] !== 1) return;
      const command = request.readUInt16LE(24), attribute = request[28], time = Math.floor((Date.now() - started) / 1000);
      requests.push(Buffer.from(request));
      const { VARIABLES, CATALOG, encode } = require('../src/hses-robot');
      const variable = Object.entries(VARIABLES).find(([,spec]) => spec[0] === command || spec[1] === command);
      const write = [2, 0x10, 0x34].includes(request[29]);
      if (write && !allowWrites) { send(response(request, Buffer.alloc(0), 0x1f)); return; }
      if (variable && (allowWrites || request[29] === 0x33)) {
        const [kind,spec] = variable, many = command === spec[1], count = many && request.length >= 36 ? request.readUInt32LE(32) : 1, index = request.readUInt16LE(26), offset = many ? 36 : 32;
        if (!count || count > spec[3] || request.length !== (write ? offset + count * spec[2] : offset)) { send(response(request, Buffer.alloc(0), 0x1f)); return; }
        if (write) { for (let i=0;i<count;i++) variables.set(`${kind}/${index+i}`,Buffer.from(request.subarray(offset+i*spec[2],offset+(i+1)*spec[2]))); if (!dropWriteReplies) send(response(request,Buffer.alloc(0))); }
        else { const data=Buffer.alloc((many?4:0)+count*spec[2]);if(many)data.writeUInt32LE(count);for(let i=0;i<count;i++)variables.get(`${kind}/${index+i}`)?.copy(data,(many?4:0)+i*spec[2]);send(response(request,data)); }
        return;
      }
      if (write) {
        const item = CATALOG.find(c => c.command === command && c.write);
        if (!item || request.length !== 32 + encode(item.id,item.example).data.length) { send(response(request,Buffer.alloc(0),0x1f));return; }
        const instance=request.readUInt16LE(26),value=request.readInt32LE(32);
        if(command===0x83 && instance===2)status2=value===1?status2|64:status2&~64;
        if(command===0x83 && instance===1)status2=value===1?status2|8:status2&~8;
        if(command===0x82)status2 &= ~48;
        if(command===0x84)status1=(status1&~7)|[0,1,2,4][value];
        if(command===0x87)selectedJob=request.toString('ascii',32,64).replace(/\0.*$/s,'');
        // Acknowledge movement packets, but never simulate trajectory execution.
        if(!dropWriteReplies)send(response(request,Buffer.alloc(0)));return;
      }
      if (request.length !== 32 || request[29] !== (attribute ? 0x0e : 1)) { send(response(request, Buffer.alloc(0), 0x1f)); return; }
      let data;
      if (command === 0x72) { data = Buffer.alloc(8); data.writeUInt32LE(status1); data.writeUInt32LE(status2,4); }
      if (command === 0x73) { data = Buffer.alloc(44); data.write(selectedJob); data.writeUInt32LE(2, 32); }
      if (command === 0x89) { data = Buffer.alloc(48); data.write('DEMO - no execution'); data.write('Loopback', 24); }
      if (command === 0x70) data = Buffer.alloc(60);
      if ([0x78, 0x7a].includes(command)) data = Buffer.from([time % 2]);
      if ([0x79, 0x7b].includes(command)) { data = Buffer.alloc(2); data.writeInt16LE(time % 100); }
      if (command === 0x7c) { data = Buffer.alloc(4); data.writeInt32LE(time); }
      if (command === 0x7d) { data = Buffer.alloc(4); data.writeFloatLE(time / 10); }
      if (command === 0x7e) { data = Buffer.alloc(16); data.write('DEMO'); }
      if (!data) { const item=CATALOG.find(c=>c.command===command&&!c.write&&!/^read/.test(c.id));if(item){try{data=Buffer.alloc(encode(item.id,{instance:request.readUInt16LE(26)}).size);}catch{}} }
      send(response(request, data || Buffer.alloc(0), data ? 0 : 0x1f));
    });
  } catch (error) { sockets.forEach(s => { try { s.close(); } catch {} }); throw error; }
  return { filePort, monitorPort, requests, close: () => Promise.all(sockets.map(s => new Promise(resolve => s.close(resolve)))) };
}
if (require.main === module) (async () => {
  const index = process.argv.indexOf('--project'); if (index >= 0) await createDemo(require('node:path').resolve(process.argv[index + 1]));
  const server = await startSimulator(); console.log(`Read-only HSES demo: 127.0.0.1:${server.filePort}, monitor ${server.monitorPort}. Ctrl+C to stop.`);
  process.on('SIGINT', () => server.close().then(() => process.exit()));
})().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { startSimulator };
