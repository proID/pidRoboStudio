'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { inside } = require('./studio-project');
const { resolveSymbols } = require('./symbol-map');

// INFORM numbers count every bit. Logical CIO numbers omit bit digits 8/9.
function logicalSignal(signal) {
  const match = /^(IN|OT|EXIN|EXOUT|MREG)#\((\d+)\)$/.exec(signal);
  if (!match) return undefined;
  const [, type, digits] = match, number = Number(digits);
  if (type === 'MREG') return number <= 999 ? 'M' + String(number).padStart(3, '0') : undefined;
  const blocks = { IN: [0, 4096], OT: [1, 4096], EXIN: [2, 1024], EXOUT: [3, 1024] };
  const [block, limit] = blocks[type];
  if (number < 1 || number > limit) return undefined;
  return '#' + block + String(Math.floor((number - 1) / 8) + 1).padStart(3, '0') + (number - 1) % 8;
}
async function readLadderSymbols(file, root = path.dirname(file)) {
  const signals = {}, warnings = [];
  root = path.resolve(root);
  let directory = path.dirname(path.resolve(file));
  if (!inside(root, directory)) return { signals, warnings };
  while (inside(root, directory)) {
    const symbolFile = path.join(directory, '.inform-symbols.json');
    try {
      const stat = await fs.lstat(symbolFile);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 8 * 1024 * 1024 || !inside(await fs.realpath(root), await fs.realpath(symbolFile))) throw new Error('Ungültige lokale Namensdatei.');
      const data = JSON.parse((await fs.readFile(symbolFile, 'utf8')).replace(/^\uFEFF/, ''));
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Namenszuordnung muss ein JSON-Objekt sein.');
      const resolved = resolveSymbols({ signals: data.signals }, '');
      warnings.push(...resolved.errors);
      for (const [key, entry] of resolved.signals) {
        const address = logicalSignal(key);
        if (address) signals[address] = { title: entry.name, comment: entry.description };
      }
      return { signals, warnings, symbolFile };
    } catch (error) {
      if (error.code !== 'ENOENT') return { signals, warnings: ['.inform-symbols.json: ' + error.message], symbolFile };
    }
    if (directory === root) break;
    const parent = path.dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  return { signals, warnings };
}
function displaySignals(local, symbols) {
  return Object.fromEntries([...new Set([...Object.keys(symbols), ...Object.keys(local)])].map(address => [address, {
    title: local[address]?.title?.trim() || symbols[address]?.title || '',
    comment: local[address]?.comment || symbols[address]?.comment || ''
  }]));
}
module.exports = { logicalSignal, readLadderSymbols, displaySignals };
