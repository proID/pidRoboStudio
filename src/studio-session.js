'use strict';

const net = require('node:net');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');
const { HsesClient } = require('./hses-client');

async function endpointLock(host, port) {
  const lockPort = 49152 + crypto.createHash('sha256').update(`${host}:${port}`).digest().readUInt16LE(0) % 16384;
  const server = net.createServer(socket => socket.destroy());
  await new Promise((resolve, reject) => {
    server.once('error', () => reject(new Error('Dieses Roboterziel wird bereits in einem anderen Fenster verwendet oder sein lokaler Sperrport ist belegt.')));
    server.listen({ host: '127.0.0.1', port: lockPort, exclusive: true }, resolve);
  });
  return () => new Promise(resolve => server.close(resolve));
}

class RobotSession extends EventEmitter {
  constructor(device, createClient = options => new HsesClient(options), lock = endpointLock) {
    super(); this.device = Object.freeze({ ...device }); this.client = createClient(device); this.lock = lock;
    this.state = 'offline'; this.lastSeen = null; this.error = ''; this.busy = false; this.operation = ''; this.connected = false;
  }
  snapshot() { return { state: this.state === 'online' && Date.now() - Date.parse(this.lastSeen) > 45000 ? 'unknown' : this.state, connected: this.connected, lastSeen: this.lastSeen, error: this.error, busy: this.busy, background: !!this.background, operation: this.operation }; }
  emitState() { this.emit('change', this.snapshot()); }
  async run(label, operation, { background = false } = {}) {
    if (this.busy) throw new Error('Eine Aktion für dieses Gerät läuft bereits.');
    this.busy = true; this.background = background; this.operation = label; this.error = ''; this.emitState();
    const controller = new AbortController(); this.abort = controller;
    let unlock;
    try {
      unlock = await this.lock(this.device.host, this.device.port || 10041);
      if (controller.signal.aborted) throw new Error('Aktion abgebrochen.');
      const result = await operation(this.client, controller.signal);
      if (this.connected && !controller.signal.aborted) {
        if (result?.quality === 'unknown') { this.state = 'unknown'; this.error = Object.values(result.errors || {}).join(' · '); }
        else { this.lastSeen = new Date().toISOString(); this.state = 'online'; }
      }
      return result;
    } catch (error) {
      this.error = error.message;
      // Cancelling an operation says nothing about reachability; a controller
      // rejection is still a response from the connected endpoint.
      if (!this.connected) this.state = 'offline';
      else if (!controller.signal.aborted) {
        if (error.controller) { this.lastSeen = new Date().toISOString(); this.state = 'online'; }
        else this.state = 'unknown';
      }
      throw error;
    } finally {
      if (unlock) await unlock();
      this.busy = false; this.background = false; this.operation = ''; this.abort = undefined; this.emitState();
      for (const resolve of this.idleWaiters || []) resolve(); this.idleWaiters = [];
    }
  }
  async connect({ background = false } = {}) {
    this.connected = true;
    if (!background) { this.state = 'checking'; this.emitState(); }
    try {
      await this.run('Verbindung prüfen', (client, signal) => client.list('JBI', signal), { background });
      if (this.connected) { this.lastSeen = new Date().toISOString(); this.state = 'online'; this.emitState(); }
    } catch (error) { if (!this.connected) this.state = 'offline'; else if (this.state === 'checking') this.state = 'unknown'; this.emitState(); throw error; }
  }
  async poll() { if (this.connected && !this.busy) await this.connect({ background: true }); }
  async waitForIdle() {
    if (!this.busy) return;
    await new Promise(resolve => { (this.idleWaiters ||= []).push(resolve); });
  }
  disconnect() { this.connected = false; this.abort?.abort(); this.state = 'offline'; this.emitState(); }
  cancel() { this.abort?.abort(); }
  dispose() { this.disconnect(); this.removeAllListeners(); }
}

module.exports = { RobotSession, endpointLock };
