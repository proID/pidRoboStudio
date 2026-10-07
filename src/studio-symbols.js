'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { localFiles } = require('./studio-project');
const { decodeNameFile, parseNameFile } = require('./name-file-import');
const { buildProjectIndex } = require('./project-index');
const { symbolCapabilities } = require('./symbol-values');
const { logicalSignal } = require('./ladder-symbols');
const { sequentialIO } = require('./ladder-reference');
const { resolveSymbols, standardVariableSpelling } = require('./symbol-map');
const { parseUserInputGroups, parseUserOutputGroups } = require('./user-input-groups');

// Standard allocation: YRC1000micro operator manual 181257-1CD, table 3-4.
// https://www.motoman.com/getmedia/c33e5eac-0118-452e-833c-3efbf7b73a4d/181257-1CD
// HSES byte ranges; each CIO signal is one bit, addressed as #<byte><bit>.
const IO_CATEGORIES = [
 ['SPECIFIC',4001,4256,'Specific Input'],
 ['SPECIFIC',5001,5512,'Specific Output'],
 ['PSEUDO',8701,8720,'Pseudo Input'],
 ['CONTROL',8001,8512,'Control Status']
];
const VARIABLE_COUNTS = { B: 100, I: 100, D: 100, R: 100, S: 100, P: 128, BP: 128, EX: 128 };
function ioAddresses(key) {
  const logical = logicalSignal(key);
  if (logical) return { sequentialAddress: key, logicalAddress: logical };
  if (/^(IG|OG)#\(\d+\)$/.test(key)) {
    const [, type, digits] = /^(IG|OG)#\((\d+)\)$/.exec(key), number = Number(digits);
    const signal = type === 'OG' ? 'OT' : 'IN';
    const first = logicalSignal(signal + '#(' + ((number - 1) * 8 + 1) + ')');
    const last = logicalSignal(signal + '#(' + (number * 8) + ')');
    return first && last ? { sequentialAddress: key, logicalAddress: first + ' – ' + last } : {};
  }
  if (/^#\d{4,5}$/.test(key)) {
    const address = '#' + key.slice(1).padStart(5, '0');
    return { logicalAddress: address, sequentialAddress: sequentialIO(address) };
  }
  return {};
}
async function readSymbolCatalog(folder) {
  const files = await localFiles(folder), jobs = [], entries = new Map(), warnings = [];
  const put = (key, name = '', description = '', usages) => {
    const old = entries.get(key) || { key, name: '', description: '', usages: [] };
    entries.set(key, { ...old, name: name.trim(), description, usages: usages || old.usages });
  };
  for (const [name, file] of files) {
    if (!/\.JBI$|^(VAR|IO|EXIO|IOM)NAME\.DAT$|^USRGRP(IN|OT|OUT)\.DAT$/i.test(name)) continue;
    const { text } = decodeNameFile(await fs.readFile(file));
    if (/\.JBI$/i.test(name)) jobs.push({ path: file, text });
    else if (/^USRGRP(IN|OT|OUT)\.DAT$/i.test(name)) {
      if (name.toUpperCase() === 'USRGRPOUT.DAT' && files.has('USRGRPOT.DAT')) { warnings.push('USRGRPOUT.DAT ignoriert: USRGRPOT.DAT ist die maßgebliche Ausgangsgruppendatei.'); continue; }
      const parsed = /(?:OT|OUT)\.DAT$/i.test(name) ? parseUserOutputGroups(text) : parseUserInputGroups(text);
      warnings.push(...parsed.warnings.map(w => name + ': ' + w));
      for (const group of parsed.groups) {
        put(group.key, group.name);
        entries.get(group.key).userGroup = group;
      }
    }
    else {
      const parsed = parseNameFile(name, text, { includeEmpty: true });
      warnings.push(...parsed.warnings.map(w => name + ': ' + w));
      for (const entry of parsed.entries) put(entry.canonical, entry.name);
    }
  }
  const index = buildProjectIndex(jobs);
  for (const collection of [index.variables, index.signals]) for (const item of collection.values()) {
    const old = entries.get(item.key);
    put(item.key, old?.name, old?.description, item.usages.map(u => ({ job: u.job, file: path.basename(u.path), line: u.line + 1, access: u.access })));
  }
  let aliases = {};
  try { aliases = JSON.parse(await fs.readFile(path.join(folder, '.inform-symbols.json'), 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') warnings.push('Namenszuordnung: ' + error.message); }
  const resolved = resolveSymbols({ globals: aliases.globals, signals: aliases.signals }, '');
  warnings.push(...resolved.errors);
  for (const collection of [resolved.symbols, resolved.signals]) for (const [key, entry] of collection) put(key, entry.name, entry.description);
  // Names are sparse metadata, not the variable inventory. Fill every address,
  // also between standard allocation and higher addresses found in the project.
  for (const [type, count] of Object.entries(VARIABLE_COUNTS)) {
    let end = count - 1;
    for (const key of entries.keys()) {
      const match = /^(B|I|D|R|S|P|BP|EX)(\d+)$/.exec(key);
      if (match?.[1] === type && Number(match[2]) <= 65535) end = Math.max(end, Number(match[2]));
    }
    for (let index = 0; index <= end; index++) if (!entries.has(type + index)) put(type + index);
  }
  for (let index = 2701; index <= 2956; index++) put('IO[' + index + ']');
  for (const [type, first, last, description] of IO_CATEGORIES) {
    for (let index = first; index <= last; index++) {
      for (let bit = 0; bit < 8; bit++) {
        const key = '#' + index + bit;
        if (!entries.has(key)) put(key, '', description);
        Object.assign(entries.get(key), { type, bit });
      }
    }
  }
  const rows = [...entries.values()].map(entry => ({ ...entry, ...symbolCapabilities(entry.key, entry.userGroup), ...ioAddresses(entry.key), type: entry.type || entry.key.match(/^[A-Z]+/)?.[0], address: entry.key.includes('#') ? entry.key : standardVariableSpelling(entry.key) }));
  rows.sort((a,b) => a.key.localeCompare(b.key, undefined, { numeric: true }));
  return { rows, warnings };
}
module.exports = { readSymbolCatalog, ioAddresses };
