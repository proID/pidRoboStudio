'use strict';

const dgram = require('node:dgram');
const net = require('node:net');
const { controllerError } = require('./hses-errors');
const MAX_DATA = 479;
const MAX_FILE = 32 * 1024 * 1024;
const LAST = 0x80000000;

function fileName(value) {
  if (typeof value !== 'string' || !/^[A-Z0-9_$-][A-Z0-9_$ .-]*\.[A-Z0-9]{1,8}$/.test(value) || value.includes('..') || value.length > MAX_DATA) {
    throw new Error('Ungültiger HSES-Dateiname (ASCII, Großbuchstaben, ohne Pfad).');
  }
  return value;
}

function packet(service, id, block = 0, data = Buffer.alloc(0), ack = 0) {
  if (data.length > MAX_DATA) throw new Error('HSES-Datenblock zu groß.');
  const bytes = Buffer.alloc(32 + data.length);
  bytes.write('YERC');
  bytes.writeUInt16LE(32, 4);
  bytes.writeUInt16LE(data.length, 6);
  bytes[8] = 3;
  bytes[9] = 2;
  bytes[10] = ack;
  bytes[11] = id;
  bytes.writeUInt32LE(block >>> 0, 12);
  bytes.write('99999999', 16);
  bytes[29] = service;
  data.copy(bytes, 32);
  return bytes;
}

function response(bytes, service, id) {
  if (bytes.length < 32 || bytes.toString('ascii', 0, 4) !== 'YERC' || bytes.readUInt16LE(4) !== 32 ||
      bytes[8] !== 3 || bytes[9] !== 2 || bytes[10] !== 1 || bytes[11] !== id || bytes[24] !== (service | 0x80)) return null;
  if (bytes.readUInt16LE(6) !== bytes.length - 32 || bytes.length > 32 + MAX_DATA || bytes[26] > 2) {
    throw new Error('Ungültige HSES-Antwortlänge.');
  }
  if (bytes[25]) throw controllerError(bytes);
  return { block: bytes.readUInt32LE(12), data: bytes.subarray(32) };
}

class HsesClient {
  constructor({ host, port = 10041, timeoutMs = 2000, retries = 2 }) {
    if (!net.isIPv4(host)) throw new Error('Bitte eine gültige Roboter-IPv4-Adresse konfigurieren.');
    if (!Number.isInteger(port) || port < 1 || port > 65535 || !Number.isInteger(timeoutMs) || timeoutMs < 20 || timeoutMs > 60000 || !Number.isInteger(retries) || retries < 0 || retries > 5) throw new Error('Ungültige HSES-Verbindungseinstellungen.');
    Object.assign(this, { host, port, timeoutMs, retries });
    this.id = 0;
    this.busy = false;
  }

  async transfer(service, name, upload, signal) {
    if (this.busy) throw new Error('Eine HSES-Übertragung läuft bereits.');
    if (signal?.aborted) throw new Error('HSES-Übertragung abgebrochen.');
    this.busy = true;
    const socket = dgram.createSocket('udp4');
    const id = this.id++ & 255;
    let timer;
    try {
      return await new Promise((resolve, reject) => {
        let outgoing = packet(service, id, 0, Buffer.from(name, 'ascii'));
        let attempts = 0;
        let previous = -1;
        let expected = service === 0x15 ? 0 : 1;
        let offset = 0;
        let total = 0;
        const chunks = [];
        const abort = () => reject(new Error('HSES-Übertragung abgebrochen; Controllerzustand bei Upload prüfen.'));
        const send = () => {
          socket.send(outgoing, this.port, this.host, error => { if (error) reject(error); });
        };
        const arm = () => {
          clearTimeout(timer);
          timer = setTimeout(() => {
            if (attempts++ >= this.retries) {
              reject(new Error(`HSES-Zeitüberschreitung bei ${this.host}:${this.port}. Netzwerk/HSES-Freigabe prüfen. Bei Upload ist der Controllerzustand ungewiss.`));
              return;
            }
            send();
            arm();
          }, this.timeoutMs);
        };
        signal?.addEventListener('abort', abort, { once: true });
        this.removeAbort = () => signal?.removeEventListener('abort', abort);
        socket.on('error', reject);
        socket.on('message', (bytes, remote) => {
          if (remote.address !== this.host || remote.port !== this.port) return;
          try {
            const result = response(bytes, service, id);
            if (!result) return;
            const number = result.block & 0x7fffffff;
            if (number === previous) { send(); return; }
            // The published single-packet file-list example uses final block zero.
            if (number !== expected && !(service === 0x32 && previous === -1 && result.block === LAST)) return;
            clearTimeout(timer);
            attempts = 0;
            previous = number;
            if (service === 0x15) {
              if (expected > 0 && outgoing.readUInt32LE(12) & LAST) { resolve(); return; }
              const end = Math.min(offset + MAX_DATA, upload.length);
              const block = (expected + 1) | (end === upload.length ? LAST : 0);
              outgoing = packet(service, id, block, upload.subarray(offset, end), 1);
              offset = end;
              expected++;
            } else {
              total += result.data.length;
              if (total > MAX_FILE) throw new Error('HSES-Datei überschreitet 32 MiB.');
              chunks.push(result.data);
              outgoing = packet(service, id, result.block, Buffer.alloc(0), 1);
              if (result.block & LAST) {
                socket.send(outgoing, this.port, this.host, error => error ? reject(error) : resolve(Buffer.concat(chunks)));
                return;
              }
              expected = number + 1;
            }
            send();
            arm();
          } catch (error) { reject(error); }
        });
        send();
        arm();
      });
    } catch (error) {
      const action = service === 0x15 ? 'Hochladen zum Roboter' : service === 0x16 ? 'Herunterladen vom Roboter' : 'Dateiliste lesen';
      error.message = name + ' – ' + action + ': ' + error.message;
      throw error;
    } finally {
      clearTimeout(timer);
      this.removeAbort?.();
      socket.close();
      this.busy = false;
    }
  }

  async list(extension = 'JBI', signal) {
    if (!['JBI', 'DAT', 'CND', 'PRM', 'SYS', 'LST'].includes(extension)) throw new Error('Nicht unterstützter Dateityp.');
    const bytes = await this.transfer(0x32, `*.${extension}`, undefined, signal);
    return [...new Set(bytes.toString('ascii').split(/[\r\n\0]+/).map(name => name.trim()).filter(Boolean).map(fileName))];
  }

  download(name, signal) { return this.transfer(0x16, fileName(name), undefined, signal); }

  downloadBackup(signal) { return this.transfer(0x16, '/SPDRV/CMOSBK.BIN', undefined, signal); }

  async deleteJob(name, signal) {
    fileName(name); if (!name.endsWith('.JBI')) throw new Error('HSES-Dateilöschung ist auf Jobs (.JBI) begrenzt.');
    if (this.busy || signal?.aborted) throw new Error('HSES beschäftigt oder abgebrochen.');
    this.busy = true; const socket = dgram.createSocket('udp4'), id = this.id++ & 255;
    let timer, abort;
    try { return await new Promise((resolve, reject) => {
      const fail = error => { if (!error.controller) error.uncertain = true; reject(error); };
      abort = () => fail(new Error('Löschauftrag abgebrochen; Controllerzustand ungewiss.'));
      signal?.addEventListener('abort', abort, { once: true }); socket.on('error', fail);
      socket.on('message', (bytes, remote) => {
        if (remote.address !== this.host || remote.port !== this.port) return;
        try { const result = response(bytes, 0x09, id); if (!result) return; if (result.data.length || ![0, LAST].includes(result.block)) throw new Error('Ungültige Löschbestätigung.'); resolve(); }
        catch (error) { error.message = name + ' – Job löschen: ' + error.message; fail(error); }
      });
      socket.send(packet(0x09, id, 0, Buffer.from(name, 'ascii')), this.port, this.host, error => { if (error) fail(error); });
      timer = setTimeout(() => fail(new Error('Löschbestätigung fehlt; Auftrag wird nicht wiederholt.')), this.timeoutMs);
    }); } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort); socket.close(); this.busy = false; }
  }

  upload(name, bytes, signal) {
    fileName(name);
    if (!Buffer.isBuffer(bytes) || bytes.length > MAX_FILE) throw new Error('Ungültige Datei oder größer als 32 MiB.');
    return this.transfer(0x15, name, bytes, signal);
  }
}

module.exports = { HsesClient, fileName, packet, response };
