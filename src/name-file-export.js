'use strict';

const path = require('node:path');
const { canonicalSignal, canonicalVariable } = require('./symbol-map');
const { splitColumns, parseNameFile } = require('./name-file-import');

const REQUIRED_FILES = ['VARNAME.DAT', 'IONAME.DAT', 'EXIONAME.DAT', 'TMNAME.DAT', 'IOMNAME.DAT', 'FLNAME.DAT'];
const SUPPORTED_FILES = [...REQUIRED_FILES, 'USRGRPIN.DAT', 'USRGRPOT.DAT', 'USRGRPOUT.DAT'];

function mappingName(value) {
  if (typeof value === 'string') return value;
  return value && typeof value === 'object' && typeof value.name === 'string' ? value.name : '';
}

function mappingLookups(data, { allowEmptyNames = false } = {}) {
  const globals = new Map();
  const signals = new Map();
  for (const [key, value] of Object.entries(data?.globals || {})) {
    const name = mappingName(value);
    if (name || allowEmptyNames) globals.set(canonicalVariable(key), name);
  }
  for (const [key, value] of Object.entries(data?.signals || {})) {
    const name = mappingName(value);
    if (name || allowEmptyNames) signals.set(canonicalSignal(key), name);
  }
  return { globals, signals };
}

function splitDocument(text) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const finalEol = text.endsWith(eol);
  const lines = text.split(/\r?\n/);
  if (finalEol && lines.at(-1) === '') lines.pop();
  return { lines, eol, finalEol };
}

function joinDocument(document) {
  return document.lines.join(document.eol) + (document.finalEol ? document.eol : '');
}

function exportVarname(document, globals) {
  const allowed = new Set(['B', 'I', 'D', 'R', 'S', 'P', 'BP', 'EX']);
  const blanks = new Map();
  const seen = new Set();
  const warnings = [];
  let section = '';
  let changed = 0;
  for (let index = 0; index < document.lines.length; index++) {
    const line = document.lines[index];
    const header = /^\/\/\/([A-Z]+)\s*$/i.exec(line);
    if (header) { section = allowed.has(header[1].toUpperCase()) ? header[1].toUpperCase() : ''; continue; }
    if (!section) continue;
    const entry = /^\s*(\d+)\s+(\d+)\s*,\s*(\d+)\s*,(.*)$/.exec(line);
    if (entry) {
      const key = canonicalVariable(`${section}${entry[1]}`);
      seen.add(key);
      const name = globals.get(key);
      if (name !== undefined && entry[4].trim() !== name) {
        document.lines[index] = `${entry[1]} ${entry[2]},${entry[3]},${name}`;
        changed++;
      }
    } else if (!line.trim()) {
      if (!blanks.has(section)) blanks.set(section, []);
      blanks.get(section).push(index);
    }
  }
  for (const [key, name] of globals) {
    const match = /^(BP|EX|B|I|D|R|S|P)(\d+)$/i.exec(key);
    if (!match || seen.has(key)) continue;
    const available = blanks.get(match[1].toUpperCase()) || [];
    const lineIndex = available.shift();
    if (lineIndex === undefined) { warnings.push(`Kein freier VARNAME-Slot für ${key}.`); continue; }
    document.lines[lineIndex] = `${String(Number.parseInt(match[2], 10)).padStart(4, '0')} 1,0,${name}`;
    changed++;
  }
  return { changed, warnings };
}

function exportGrid(document, signals, headers) {
  let prefix = '';
  let row = 0;
  let changed = 0;
  for (let index = 0; index < document.lines.length; index++) {
    const line = document.lines[index];
    const header = /^\/\/([A-Z]+)\s*$/i.exec(line);
    if (header) { prefix = headers[header[1].toUpperCase()] || ''; row = 0; continue; }
    if (!prefix) continue;
    const columns = splitColumns(line);
    while (columns.length < 4) columns.push('');
    let lineChanged = false;
    for (let column = 0; column < 4; column++) {
      const key = canonicalSignal(`${prefix}#(${row * 4 + column + 1})`);
      const name = signals.get(key);
      const encodedName = /[,"]/.test(name || '') ? `"${name.replace(/"/g, '""')}"` : name;
      if (name !== undefined && columns[column] !== name && columns[column] !== encodedName) {
        columns[column] = encodedName;
        lineChanged = true;
        changed++;
      }
    }
    if (lineChanged) document.lines[index] = columns.join(',');
    row++;
  }
  return { changed, warnings: [] };
}

function exportPositional(document, lookup, options) {
  let active = false;
  let prefix = '';
  let number = 0;
  let changed = 0;
  for (let index = 0; index < document.lines.length; index++) {
    const line = document.lines[index];
    const header = options.header(line);
    if (header) { active = true; prefix = header; number = 0; continue; }
    if (!active || /^\/{1,3}/.test(line)) continue;
    const key = options.key(prefix, number);
    const name = lookup.get(key);
    if (name !== undefined) {
      const updated = options.write(line, name);
      if (updated !== line) { document.lines[index] = updated; changed++; }
    }
    number++;
  }
  return { changed, warnings: [] };
}

function exportNameFile(fileName, text, data, options = {}) {
  const document = splitDocument(text);
  const lookups = mappingLookups(data, options);
  let result;
  switch (path.basename(fileName).toUpperCase()) {
    case 'USRGRPIN.DAT':
    case 'USRGRPOT.DAT':
    case 'USRGRPOUT.DAT': {
      const parsed = parseNameFile(fileName, text, {includeEmpty:true});
      result = {changed:0,warnings:[...parsed.warnings]};
      if (result.warnings.length) break;
      const valid = new Set(parsed.entries.map(entry => entry.canonical));
      let key;
      for (let index = 0; index < document.lines.length; index++) {
        const line = document.lines[index], header = /^\s*\/\/USRGRP(IN|OT|OUT)\s+(\d+)\s*$/i.exec(line);
        if (header) { key = (header[1].toUpperCase() === 'IN' ? 'IGU' : 'OGU')+'#('+Number(header[2])+')'; continue; }
        const name = valid.has(key) ? lookups.signals.get(key) : undefined;
        if (name === undefined || !/^\s*\/\/\/NAME(?:\s+.*)?$/i.test(line)) continue;
        if (/[\r\n\0]/.test(name)) { result.warnings.push(key+': Name muss einzeilig sein.'); continue; }
        const updated = line.replace(/^(\s*\/\/\/NAME)(?:\s+.*)?$/i, (_,prefix) => prefix+(name ? ' '+name : ''));
        if (updated !== line) { document.lines[index] = updated; result.changed++; }
      }
      break;
    }
    case 'VARNAME.DAT': result = exportVarname(document, lookups.globals); break;
    case 'IONAME.DAT': result = exportGrid(document, lookups.signals, { IN: 'IN', OUT: 'OT' }); break;
    case 'EXIONAME.DAT': result = exportGrid(document, lookups.signals, { EXIN: 'EXIN', EXOUT: 'EXOUT' }); break;
    case 'TMNAME.DAT':
      result = exportPositional(document, lookups.globals, {
        header: line => /^\/\/\/(TM|TF)\s*$/i.exec(line)?.[1]?.toUpperCase() || '',
        key: (prefix, number) => canonicalVariable(`${prefix}${number}`),
        write: (line, name) => `${name},${line.includes(',') ? line.slice(line.indexOf(',') + 1) : ''}`
      });
      break;
    case 'IOMNAME.DAT':
      result = exportPositional(document, lookups.signals, {
        header: line => /^\/\/NAME\s*$/i.test(line) ? 'MREG' : '',
        key: (_, number) => canonicalSignal(`MREG#(${number})`),
        write: (_, name) => name
      });
      break;
    case 'FLNAME.DAT':
      result = exportPositional(document, lookups.globals, {
        header: line => /^\/\/FLNAME\s*$/i.test(line) ? 'FL' : '',
        key: (_, number) => canonicalVariable(`FL${number}`),
        write: (_, name) => name
      });
      break;
    default: throw new Error(`Export für ${path.basename(fileName)} wird nicht unterstützt.`);
  }
  return { text: joinDocument(document), ...result };
}

function encodeNameFile(text, encoding) {
  if (encoding === 'utf-8') return Buffer.from(text, 'utf8');
  if (encoding === 'utf-16le') return Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);
  if (encoding === 'utf-16be') {
    const little = Buffer.from(text, 'utf16le');
    for (let index = 0; index + 1 < little.length; index += 2) [little[index], little[index + 1]] = [little[index + 1], little[index]];
    return Buffer.concat([Buffer.from([0xfe, 0xff]), little]);
  }
  if (encoding === 'shift_jis') { const codec = require('./vendor/name-encoding.cjs'); const bytes = codec.encode(text, 'shift_jis'); if (codec.decode(bytes, 'shift_jis') === text) return bytes; }
  throw new Error(`Export-Encoding ${encoding} kann mit den verwendeten Zeichen nicht verlustfrei geschrieben werden.`);
}

module.exports = { REQUIRED_FILES, SUPPORTED_FILES, encodeNameFile, exportNameFile, mappingLookups };
