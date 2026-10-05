'use strict';
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');

class YmConnectClient {
  constructor(extensionRoot, { launch = spawn, platform = process.platform, arch = process.arch, timeoutMs = 12000 } = {}) {
    this.executable = path.join(extensionRoot, 'resources', 'native', 'win32-x64', 'pidrobostudio-ymconnect.exe');
    Object.assign(this, { launch, platform, arch, timeoutMs }); this.sequence = 0;
  }
  read(device, group, signal) { return this.request(device, group, signal, 'readAngles'); }
  convert(device, group, pulses, signal) {
    if (!Array.isArray(pulses) || pulses.length !== 8 || pulses.some(v => !Number.isInteger(v) || v < -2147483648 || v > 2147483647)) return Promise.reject(new Error('Ungültige gespeicherte Pulsdaten.'));
    return this.request(device, group, signal, 'convertPulses', pulses);
  }
  async request(device, group, signal, operation, pulses) {
    if (this.platform !== 'win32' || this.arch !== 'x64') throw new Error('YMConnect-Livewinkel benötigen Windows x64.');
    if (!net.isIPv4(device.host) || !Number.isInteger(group) || group < 1 || group > 8) throw new Error('Ungültiges YMConnect-Ziel.');
    if ((device.monitorPort ?? 10040) !== 10040 || (device.port ?? 10041) !== 10041) throw new Error('YMConnect benötigt die Standardports; dieses Gerät verwendet eigene HSES-Ports.');
    if (signal?.aborted) throw new Error('YMConnect abgebrochen.');
    if (this.stopping) { await this.closed; if(signal?.aborted)throw new Error('YMConnect abgebrochen.'); }
    if (this.pending) throw new Error('YMConnect-Abfrage läuft bereits.');
    if (!this.child) this.start();
    const child = this.child, id = ++this.sequence;
    return new Promise((resolve, reject) => {
      const abort = () => { void this.stop(new Error('YMConnect abgebrochen.')); };
      const timer = setTimeout(() => { void this.stop(new Error('YMConnect-Timeout.')); }, this.timeoutMs);
      const finish = (error, value) => { clearTimeout(timer); signal?.removeEventListener('abort', abort); this.pending = undefined; error ? reject(error) : resolve(value); };
      this.pending = { id, group, finish };
      signal?.addEventListener('abort', abort, { once: true });
      child.stdin.write(JSON.stringify({ protocol: 1, id, operation, host: device.host, group, ...(pulses ? { pulses } : {}) }) + '\n', error => { if (error) void this.stop(error); });
    });
  }
  start() {
    const child = this.launch(this.executable, ['--stdio'], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], cwd: path.dirname(this.executable), shell: false });
    this.child = child; let buffer = '', stderr = '';
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      if (this.child !== child || this.stopping) return;
      buffer += chunk;
      if (buffer.length > 16384) { void this.stop(new Error('YMConnect-Antwort zu groß.')); return; }
      let end;
      while ((end = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, end); buffer = buffer.slice(end + 1);
        try {
          const data = JSON.parse(line), pending = this.pending;
          if (!pending || data.protocol !== 1 || data.id !== pending.id || typeof data.ok !== 'boolean') throw new Error('Ungültige YMConnect-Antwortkennung.');
          if (!data.ok) { pending.finish(new Error('YMConnect: ' + String(data.error || 'Abfrage fehlgeschlagen.').slice(0, 1000))); continue; }
          if (data.group !== pending.group || data.unit !== 'degree' || data.sdk !== '1.1.10' || !Array.isArray(data.degrees) || data.degrees.length !== 8 || data.degrees.some(v => typeof v !== 'number' || !Number.isFinite(v)) || typeof data.model !== 'string' || data.model.length > 128 || !Number.isFinite(Date.parse(data.at)) || Math.abs(Date.now() - Date.parse(data.at)) > 5000) throw new Error('Ungültige oder veraltete YMConnect-Winkel.');
          pending.finish(undefined, data);
        } catch (error) { void this.stop(error); return; }
      }
    });
    child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-2000); });
    child.stdin.on('error', error => { void this.stop(error); });
    this.closed = new Promise(resolve => child.once('close', (code) => {
      if (this.child === child) {
        this.child = undefined;
        this.pending?.finish(this.stopError || new Error(`YMConnect-Hilfsprozess beendet (${code}). ${stderr}`));
        this.stopping = false; this.stopError = undefined;
      }
      resolve();
    }));
    child.once('error', error => { this.stopError = new Error(`YMConnect-Hilfsprozess konnte nicht gestartet werden: ${error.message}`); });
  }
  async stop(error = new Error('YMConnect angehalten.')) {
    if (!this.child) return;
    this.stopping = true; this.stopError ||= error;
    this.child.kill();
    await this.closed;
  }
  dispose() { return this.stop(); }
}
module.exports = { YmConnectClient };
