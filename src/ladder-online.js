'use strict';
const { HsesMonitor } = require('./hses-monitor');
const { pollInterval } = require('./studio-polling');
const { addressInfo } = require('./ladder-reference');
function operandAddress(address) {
  if (/^M\d{1,3}$/.test(address)) return { address, kind: 'MREG', index: Number(address.slice(1)) };
  if (!/^W?#\d{4}[0-7]$/.test(address)) return undefined;
  const info = addressInfo(address);
  if (!info || info.category.startsWith('Außerhalb')) return undefined;
  const logical = Number(address.replace(/^W?#/, ''));
  const index = Math.floor(logical / 10), bit = logical % 10;
  if (address.startsWith('W') && (bit !== 0 || addressInfo('#' + String((index + 1) * 10).padStart(5, '0'))?.category.startsWith('Außerhalb'))) return undefined;
  return { address, kind: 'IO', index, bit, word: address.startsWith('W') };
}
async function readOperands(monitor, addresses, signal) {
  const items = addresses.map(operandAddress).filter(Boolean), reads = new Map(), values = {};
  for (const item of items) for (const index of item.word ? [item.index, item.index + 1] : [item.index]) reads.set(item.kind + ':' + index, { kind: item.kind, index });
  if (reads.size > 128) throw new Error('Zu viele sichtbare Live-Adressen. Ansicht eingrenzen.');
  const raw = new Map();
  for (const [key, item] of reads) {
    signal?.throwIfAborted();
    try { raw.set(key, { value: await monitor.watch(item, signal) }); }
    catch (error) { if (signal?.aborted || !error.controller) throw error; raw.set(key, { error: error.message }); }
  }
  for (const item of items) {
    const low = raw.get(item.kind + ':' + item.index), high = item.word ? raw.get('IO:' + (item.index + 1)) : undefined;
    if (low.error || high?.error) values[item.address] = { quality: 'unknown', error: low.error || high.error };
    else values[item.address] = item.kind === 'MREG' ? { quality: 'good', value: low.value } : { quality: 'good', bit: !!(low.value & (1 << item.bit)), byte: low.value, ...(item.word ? { word: low.value | high.value << 8 } : {}) };
  }
  return values;
}
class LadderOnline {
  constructor({ document, target = () => undefined, publish = () => {}, interval = () => 1000, monitorFactory = d => new HsesMonitor(d), now = Date.now, autoStart = true }) {
    Object.assign(this, { document, target, publish, interval, monitorFactory, now });
    this.enabled = false; this.visible = true; this.ids = []; this.generation = 0; this.values = {}; this.status = 'offline';
    if (autoStart) { this.timer = setInterval(() => this.tick().catch(() => {}), 250); this.timer.unref(); }
  }
  view() {
    const target = this.target();
    const fresh = this.validUntil > this.now();
    return { enabled: this.enabled, available: !!target?.connected, target: target?.label || 'Ladder-Datei keinem verbundenen Roboter zugeordnet', status: this.enabled && this.status === 'live' && !fresh ? 'stale' : this.status, error: this.error, values: fresh ? this.values : {}, sampledAt: this.sampledAt, validUntil: this.validUntil, intervalMs: pollInterval(this.interval(), 1000) };
  }
  invalidate(status, error = '') { this.generation++; this.abort?.abort(); this.values = {}; this.validUntil = 0; this.status = status; this.error = error; }
  setNetworks(ids) {
    if (!Array.isArray(ids) || ids.length > 16 || ids.some(id => typeof id !== 'string')) throw new Error('Ungültige sichtbare Ladder-Netzwerke.');
    const known = new Set(this.document.view().networks.filter(n => n.graph).map(n => n.id));
    if (ids.some(id => !known.has(id))) throw new Error('Ansicht ist nicht mehr aktuell.');
    ids = [...new Set(ids)];
    if (JSON.stringify(ids) !== JSON.stringify(this.ids)) { this.ids = ids; this.invalidate(this.enabled ? 'waiting' : 'offline'); this.next = 0; }
  }
  start() {
    const target = this.target();
    if (!target?.connected) throw new Error('Zuerst den zugehörigen Roboter in Studio verbinden.');
    if (this.document.dirty) throw new Error('Vor Online die lokalen Änderungen speichern.');
    this.key = target.key; this.onlineRevision = this.document.revision; this.enabled = true; this.invalidate('waiting'); this.next = 0; this.publish();
  }
  stop(reason = '') { this.enabled = false; this.invalidate('offline', reason); this.publish(); }
  setVisible(visible) { if (this.visible !== visible) { this.visible = visible; this.invalidate(visible && this.enabled ? 'waiting' : this.enabled ? 'paused' : 'offline'); this.next = 0; this.publish(); } }
  async tick() {
    const target = this.target();
    const availability = JSON.stringify([target?.key, target?.connected, target?.label]);
    if (this.availability !== availability) { this.availability = availability; this.publish(); }
    if (this.enabled && (this.document.dirty || this.document.revision !== this.onlineRevision)) { this.stop('Lokales Ladder-Programm geändert. Online erneut starten.'); return; }
    if (!this.enabled || !this.visible || this.busy || (this.next || 0) > this.now()) return;
    if (!target || target.key !== this.key) { this.stop('Roboterzuordnung geändert. Online erneut starten.'); return; }
    if (!target.connected) { if (this.status !== 'paused') { this.invalidate('paused', 'Verbindung unterbrochen.'); this.publish(); } return; }
    if (target.busy || !this.ids.length) return;
    const generation = this.generation, revision = this.document.revision;
    const addresses = [...new Set(this.document.view().networks.filter(n => this.ids.includes(n.id)).flatMap(n => n.instructions.flatMap(i => i.args)).filter(a => /^(M\d|W?#)/.test(a)))];
    this.busy = true; this.abort = new AbortController();
    const controller = this.abort, interval = pollInterval(this.interval(), 1000);
    this.next = this.now() + interval;
    const current = () => this.enabled && this.visible && generation === this.generation && revision === this.document.revision && this.target()?.key === this.key && this.target()?.connected;
    try {
      const values = await target.run(signal => readOperands(this.monitorFactory(target.device), addresses, AbortSignal.any([signal, controller.signal])));
      if (!current()) return;
      this.values = values; this.sampledAt = this.now(); this.validUntil = this.now() + Math.max(5000, interval * 3); this.status = 'live'; this.error = ''; this.publish();
    } catch (error) {
      if (!current()) return;
      this.values = {}; this.validUntil = 0; this.status = 'error'; this.error = error.message; this.next = this.now() + Math.max(5000, interval); this.publish();
    } finally { this.busy = false; if (this.abort === controller) this.abort = undefined; }
  }
  dispose() { clearInterval(this.timer); this.enabled = false; this.invalidate('offline'); }
}
module.exports = { LadderOnline, operandAddress, readOperands };
