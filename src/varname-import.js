'use strict';

const { TextDecoder } = require('node:util');
const { canonicalVariable, standardVariableSpelling } = require('./symbol-map');

const SECTIONS = new Set(['B', 'I', 'D', 'R', 'S', 'P', 'BP', 'EX']);

function decodeVarname(bytes) {
  const buffer = Buffer.from(bytes);
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) return { text: buffer.subarray(2).toString('utf16le'), encoding: 'utf-16le' };
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    const swapped = Buffer.alloc(buffer.length - 2);
    for (let i = 2; i + 1 < buffer.length; i += 2) { swapped[i - 2] = buffer[i + 1]; swapped[i - 1] = buffer[i]; }
    return { text: swapped.toString('utf16le'), encoding: 'utf-16be' };
  }
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(buffer), encoding: 'utf-8' };
  } catch {
    return { text: new TextDecoder('shift_jis').decode(buffer), encoding: 'shift_jis' };
  }
}

function parseVarname(text, { includeEmpty = false } = {}) {
  const entries = [];
  const warnings = [];
  let section = '';
  for (const [index, rawLine] of text.split(/\r?\n/).entries()) {
    const line = rawLine.trimEnd();
    const header = /^\/\/\/([A-Z]+)\s*$/i.exec(line);
    if (header) {
      section = header[1].toUpperCase();
      if (!SECTIONS.has(section)) section = '';
      continue;
    }
    if (!section || !line.trim()) continue;
    const match = /^\s*(\d+)\s+(\d+)\s*,\s*(\d+)\s*,(.*)$/.exec(line);
    if (!match) {
      if (/^\s*\d/.test(line)) warnings.push(`Zeile ${index + 1} konnte nicht gelesen werden.`);
      continue;
    }
    const name = match[4].trim();
    if (!name && !includeEmpty) continue;
    const sourceVariable = `${section}${match[1]}`;
    entries.push({
      section,
      index: Number.parseInt(match[1], 10),
      sourceVariable,
      canonical: canonicalVariable(sourceVariable),
      name,
      flags: [Number.parseInt(match[2], 10), Number.parseInt(match[3], 10)],
      line: index + 1
    });
  }
  const unique = new Map();
  for (const entry of entries) {
    if (unique.has(entry.canonical)) warnings.push(`Variable ${entry.sourceVariable} ist mehrfach vorhanden; der letzte Name wird verwendet.`);
    unique.set(entry.canonical, entry);
  }
  return { entries: [...unique.values()], warnings };
}

function importVarname(target, entries, options = {}) {
  const overwrite = options.overwrite === true;
  const preferredSpellings = options.preferredSpellings || new Map();
  const globals = target && typeof target === 'object' && !Array.isArray(target) ? target : {};
  let imported = 0;
  let overwritten = 0;
  let skipped = 0;
  for (const entry of entries) {
    const existingKey = Object.keys(globals).find(key => canonicalVariable(key) === entry.canonical);
    if (existingKey && !overwrite) { skipped++; continue; }
    const key = existingKey || preferredSpellings.get(entry.canonical) || standardVariableSpelling(entry.canonical);
    const old = existingKey ? globals[existingKey] : undefined;
    if (existingKey && existingKey !== key) delete globals[existingKey];
    globals[key] = old && typeof old === 'object' ? { ...old, name: entry.name } : { name: entry.name };
    if (existingKey) overwritten++; else imported++;
  }
  return { globals, imported, overwritten, skipped };
}

module.exports = { decodeVarname, importVarname, parseVarname };
