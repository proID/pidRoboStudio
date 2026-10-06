'use strict';

// Read-only robot-channel adapter. No API accepts a service or write payload.
// References and verified wire layout: docs/HSES-MONITOR.md.
const dgram = require('node:dgram');
const net = require('node:net');
const { controllerError } = require('./hses-errors');
const { TextDecoder } = require('node:util');
const {readSignalLamps}=require('./robot-signal-lamps');
const COMMANDS = new Set([0x70, 0x72, 0x73, 0x78, 0x79, 0x7a, 0x7b, 0x7c, 0x7d, 0x7e, 0x89]);
const integer = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
const string = (bytes, trim = true) => { const text = new TextDecoder('shift_jis').decode(bytes).replace(/\0.*$/s, ''); return trim ? text.trimEnd() : text; };

function readPacket(command, instance, attribute, id) {
  if (!COMMANDS.has(command) || !integer(instance, 0, 65535) || !integer(attribute, 0, 4)) throw new Error('Nicht erlaubte Diagnoseabfrage.');
  const bytes = Buffer.alloc(32); bytes.write('YERC'); bytes.writeUInt16LE(32, 4);
  bytes[8] = 3; bytes[9] = 1; bytes[11] = id & 255; bytes.write('99999999', 16);
  bytes.writeUInt16LE(command, 24); bytes.writeUInt16LE(instance, 26); bytes[28] = attribute;
  bytes[29] = attribute ? 0x0e : 0x01;
  return bytes;
}

function parseWatch(value) {
  const key = String(value).trim().toUpperCase();
  let match = /^([BIDRS])(\d{1,5})$/.exec(key);
  if (match && Number(match[2]) <= 65535) return { key: `${match[1]}${Number(match[2])}`, kind: match[1], index: Number(match[2]) };
  match = /^(IN|OT)#\((\d+)\)$/.exec(key);
  if (match && integer(Number(match[2]), 1, 4096)) {
    const index = Number(match[2]);
    return { key: `${match[1]}#(${index})`, kind: 'IO', index: (match[1] === 'OT' ? 1001 : 1) + Math.floor((index - 1) / 8), bit: (index - 1) % 8 };
  }
  match = /^#(\d{4})([0-7])$/.exec(key);
  if (match) return { key, kind: 'IO', index: Number(match[1]), bit: Number(match[2]) };
  match = /^IO\[(\d+)\]$/.exec(key);
  if (match && integer(Number(match[1]), 1, 65535)) return { key, kind: 'IO', index: Number(match[1]) };
  match = /^MREG#\((\d+)\)$/.exec(key);
  if (match && integer(Number(match[1]), 0, 65535)) return { key, kind: 'MREG', index: Number(match[1]) };
  throw new Error(`Nicht unterstützte Watchadresse: ${key}. B/I/D/R/S, IN#(n), OT#(n), MREG#(n) oder IO[Byteadresse] verwenden.`);
}

function watchList(values) {
  if (!Array.isArray(values) || values.length > 32) throw new Error('Maximal 32 Watchwerte erlaubt.');
  return [...new Map(values.map(value => { const item = parseWatch(value); return [item.key, item]; })).values()];
}

class HsesMonitor {
  constructor({ host, monitorPort = 10040, timeoutMs = 800, retries = 1 }) {
    if (!net.isIPv4(host) || !integer(monitorPort, 1, 65535) || !integer(timeoutMs, 20, 60000) || !integer(retries, 0, 3)) throw new Error('Ungültiges Diagnoseziel.');
    Object.assign(this, { host, port: monitorPort, timeoutMs, retries }); this.id = 0; this.busy = false;
  }
  async read(command, instance, attribute, size, signal) {
    const request = readPacket(command, instance, attribute, this.id++);
    if (signal?.aborted) throw new Error('Diagnose abgebrochen.');
    if (this.busy) throw new Error('Diagnoseabfrage läuft bereits.');
    this.busy = true;
    const socket = dgram.createSocket('udp4'); let timer, abort;
    try {
      return await new Promise((resolve, reject) => {
        let attempts = 0;
        abort = () => reject(new Error('Diagnose abgebrochen.'));
        signal?.addEventListener('abort', abort, { once: true });
        socket.on('error', reject);
        socket.on('message', (bytes, remote) => {
          if (remote.address !== this.host || remote.port !== this.port || bytes.length < 32 || bytes.toString('ascii', 0, 4) !== 'YERC' || bytes[11] !== request[11] || bytes[9] !== 1 || bytes[10] !== 1 || bytes[24] !== (request[29] | 0x80)) return;
          if (bytes.readUInt16LE(4) !== 32 || bytes[8] !== 3 || bytes[26] > 2 || bytes.readUInt16LE(6) !== bytes.length - 32 || ![0, 0x80000000].includes(bytes.readUInt32LE(12))) { reject(new Error(`Ungültige Diagnoseantwort: Header=${bytes.subarray(0, 32).toString('hex')}, Nutzdaten=${bytes.length - 32}.`)); return; }
          if (bytes[25]) { reject(controllerError(bytes)); return; }
          if (bytes.length !== 32 + size) { reject(new Error(`Diagnoseantwort: ${bytes.length - 32} statt ${size} Bytes.`)); return; }
          resolve(Buffer.from(bytes.subarray(32)));
        });
        const send = () => {
          socket.send(request, this.port, this.host, error => { if (error) reject(error); });
          timer = setTimeout(() => { if (attempts++ < this.retries) send(); else reject(new Error(`Diagnose-Timeout ${this.host}:${this.port}`)); }, this.timeoutMs);
        };
        send();
      });
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort); socket.close(); this.busy = false; }
  }
  async status(signal) {
    const bytes = await this.read(0x72, 1, 0, 8, signal); const a = bytes.readUInt32LE(), b = bytes.readUInt32LE(4);
    return { step: !!(a & 1), cycle: !!(a & 2), continuous: !!(a & 4), running: !!(a & 8), speedLimited: !!(a & 16), teach: !!(a & 32), play: !!(a & 64), remote: !!(a & 128), holdPendant: !!(b & 2), holdExternal: !!(b & 4), holdCommand: !!(b & 8), alarm: !!(b & 16), error: !!(b & 32), servo: !!(b & 64), raw: [a, b] };
  }
  async job(signal) {
    const bytes = await this.read(0x73, 1, 0, 44, signal);
    return { name: string(bytes.subarray(0, 32)), line: bytes.readUInt32LE(32), step: bytes.readUInt32LE(36), speedOverrideRaw: bytes.readUInt32LE(40) };
  }
  async alarm(signal) {
    const bytes = await this.read(0x70, 1, 0, 60, signal);
    return { code: bytes.readUInt32LE(), data: bytes.readUInt32LE(4), type: bytes.readUInt32LE(8), time: string(bytes.subarray(12, 28)), message: string(bytes.subarray(28, 60)) };
  }
  async system(signal) {
    const bytes = await this.read(0x89, 11, 0, 48, signal);
    return { software: string(bytes.subarray(0, 24)), model: string(bytes.subarray(24, 40)), parameters: string(bytes.subarray(40, 48)) };
  }
  async watch(item, signal) {
    const info = { B: [0x7a, 1], I: [0x7b, 2], D: [0x7c, 4], R: [0x7d, 4], S: [0x7e, 16], IO: [0x78, 1], MREG: [0x79, 2] }[item.kind];
    if (!info) throw new Error('Ungültiger Watchtyp.');
    const bytes = await this.read(info[0], item.index, 1, info[1], signal);
    let value = item.kind === 'S' ? string(bytes, false) : item.kind === 'I' ? bytes.readInt16LE() : item.kind === 'D' ? bytes.readInt32LE() : item.kind === 'R' ? bytes.readFloatLE() : item.kind === 'MREG' ? bytes.readUInt16LE() : bytes[0];
    if (item.bit !== undefined) value = !!(value & (1 << item.bit));
    if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('Ungültiger numerischer Watchwert.');
    return value;
  }
  async sample(keys = [], signal, {signalLamps=false} = {}) {
    const watches = watchList(keys);
    const result = { at: new Date().toISOString(), quality: 'good', values: [], errors: {} };
    for (const kind of ['status', 'job', 'system', 'alarm']) {
      if (kind === 'alarm' && !result.status?.alarm) continue;
      try { result[kind] = await this[kind](signal); }
      catch (error) { if (signal?.aborted || !error.controller) throw error; result.errors[kind] = error.message; result.quality = 'partial'; }
    }
    for (const item of watches) {
      try { result.values.push({ key: item.key, value: await this.watch(item, signal), quality: 'good', at: new Date().toISOString() }); }
      catch (error) { if (signal?.aborted || !error.controller) throw error; result.values.push({ key: item.key, quality: 'unknown', error: error.message, at: new Date().toISOString() }); result.quality = 'partial'; }
    }
    if(signalLamps){result.signalLamps=await readSignalLamps(this,signal);if(result.signalLamps.some(v=>v.quality!=='good'))result.quality='partial';}
    result.finished = new Date().toISOString(); return result;
  }
}
module.exports = { HsesMonitor, parseWatch, watchList, readPacket };
