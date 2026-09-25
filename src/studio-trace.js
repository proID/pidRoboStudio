'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { parseWatch } = require('./hses-monitor');
const { maskStringsAndComment } = require('./symbol-map');

class SignalTrace {
  constructor(directory, device, intervalMs = 1000) { Object.assign(this, { directory, device, intervalMs }); this.count = 0; this.previous = undefined; this.edges = []; this.gaps = 0; this.active = false; }
  async start(keys) {
    if (this.active) throw new Error('Aufzeichnung läuft bereits.');
    await fs.mkdir(this.directory, { recursive: true });
    this.file = path.join(this.directory, `trace-${Date.now()}-${crypto.randomBytes(3).toString('hex')}.jsonl`);
    this.header = { format: 'pidRoboStudio-trace', version: 1, device: this.device, intervalMs: this.intervalMs, keys, at: new Date().toISOString() };
    await fs.writeFile(this.file, JSON.stringify(this.header) + '\n', { flag: 'wx' }); this.active = true; return this.file;
  }
  async add(sample) {
    if (!this.active) return;
    const gap = this.previous && Date.parse(sample.at) - Date.parse(this.previous.at) > this.intervalMs * 2.5;
    if (gap || sample.quality === 'unknown') this.gaps++;
    const edges = [];
    if (!gap && sample.quality !== 'unknown') for (const value of sample.values || []) {
      const old = this.previous?.values?.find(item => item.key === value.key);
      if (old?.quality === 'good' && value.quality === 'good' && old.value !== value.value) edges.push({ key: value.key, before: old.value, after: value.value, at: value.at || sample.at });
    }
    const record = { ...sample, gap: !!gap, edges };
    await fs.appendFile(this.file, JSON.stringify(record) + '\n');
    this.edges.push(...edges); if (this.edges.length > 100) this.edges.splice(0, this.edges.length - 100);
    this.previous = sample; this.count++; if (this.count >= 10000) this.active = false;
  }
  stop() { this.active = false; return this.summary(); }
  summary() { return { active: this.active, file: this.file, count: this.count, gaps: this.gaps, edges: this.edges.slice(-20) }; }
}

async function readTrace(file) {
  if ((await fs.stat(file)).size > 64 * 1024 * 1024) throw new Error('Aufzeichnung überschreitet 64 MiB.');
  const lines = (await fs.readFile(file, 'utf8')).trimEnd().split('\n');
  if (lines.length > 10001) throw new Error('Zu viele Samples.');
  const header = JSON.parse(lines.shift());
  if (header.format !== 'pidRoboStudio-trace' || header.version !== 1 || !Array.isArray(header.keys) || header.keys.length > 32) throw new Error('Unbekanntes Traceformat.');
  header.keys.forEach(parseWatch);
  if (!Number.isFinite(header.intervalMs) || header.intervalMs < 1 || header.intervalMs > 60000) throw new Error('Ungültiges Traceintervall.');
  const samples = lines.map(line => JSON.parse(line));
  let previous = 0;
  for (const sample of samples) {
    const at = Date.parse(sample.at);
    if (!Number.isFinite(at) || at < previous || !Array.isArray(sample.values) || sample.values.length > 32 || !['good', 'partial', 'unknown'].includes(sample.quality)) throw new Error('Ungültiger Trace-Datensatz.');
    previous = at;
    for (const value of sample.values) if (!header.keys.includes(value.key) || !['good', 'unknown'].includes(value.quality) || value.quality === 'good' && !['number', 'string', 'boolean'].includes(typeof value.value)) throw new Error('Ungültiger Tracewert.');
  }
  return { header, samples };
}

function waitHelp(job, values) {
  return job.instructions.filter(item => /^(WAIT|CWAIT|TWAIT)\b/.test(item.text)).map(item => {
    const code = maskStringsAndComment(item.text);
    const addresses = [...code.matchAll(/\b(?:IN|OT|MREG)#\(\d+\)|\b[BIDRS]\d+\b/g)].map(match => { try { return parseWatch(match[0]).key; } catch { return undefined; } }).filter(Boolean);
    return { line: item.line, text: item.text, values: addresses.map(key => values.find(value => value.key === key) || { key, quality: 'unknown' }), note: 'Beobachtete Operanden; keine Auswertung der gesamten Wartebedingung.' };
  });
}
module.exports = { SignalTrace, readTrace, waitHelp };
