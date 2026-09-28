'use strict';
const { parseWatch } = require('./hses-monitor');
const { encode } = require('./hses-robot');
function watchWrite(key, raw, profile) {
  const watch = parseWatch(key);
  if (watch.bit !== undefined) throw new Error(watch.key + ': nur lesbar.');
  if (typeof raw !== 'string' || (watch.kind !== 'S' && !raw.trim())) throw new Error(watch.key + ': Wert fehlt.');
  const value = watch.kind === 'S' ? raw : Number(raw.trim().replace(',', '.'));
  const operation = 'write' + watch.kind, args = { index: watch.index, value };
  const request = encode(operation, args, profile);
  return { key: watch.key, operation, args, payload: request.data.toString('hex') };
}
function writableWatches(keys, profile) {
  return keys.filter(key => { try { watchWrite(key, /^S/i.test(key) ? '' : '0', profile); return true; } catch { return false; } });
}
function prepareWatchWrites(entries, watches, profile) {
  if (!Array.isArray(entries) || !entries.length || entries.length > 32) throw new Error('1 bis 32 Schreibwerte erforderlich.');
  const allowed = new Set(watches.map(key => parseWatch(key).key)), seen = new Set();
  return entries.map(entry => {
    const item = watchWrite(entry.key, entry.value, profile);
    if (!allowed.has(item.key) || seen.has(item.key)) throw new Error(item.key + ': nicht in der Watchliste oder doppelt.');
    seen.add(item.key); return item;
  });
}
module.exports = { watchWrite, writableWatches, prepareWatchWrites };
