'use strict';

const path = require('node:path');
const { canonicalSignal, canonicalVariable } = require('./symbol-map');
const { decodeVarname, importVarname, parseVarname } = require('./varname-import');
const { parseUserInputGroups, parseUserOutputGroups } = require('./user-input-groups');

function splitColumns(line) {
  const columns = [];
  let value = '';
  let quoted = false;
  for (let index = 0; index < line.length; index++) {
    const ch = line[index];
    if (ch === '"') { quoted = !quoted; value += ch; }
    else if (ch === ',' && !quoted) { columns.push(value.trim()); value = ''; }
    else value += ch;
  }
  columns.push(value.trim());
  return columns;
}

function decodeColumn(value) {
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    return value.slice(1, -1).replace(/""/g, '"');
  }
  return value;
}

function parseGrid(text, headers, { includeEmpty = false } = {}) {
  const entries = [];
  const warnings = [];
  let prefix = '';
  let row = 0;
  for (const [lineIndex, rawLine] of text.split(/\r?\n/).entries()) {
    const line = rawLine.trimEnd();
    const header = /^\/\/([A-Z]+)\s*$/i.exec(line);
    if (header) {
      prefix = headers[header[1].toUpperCase()] || '';
      row = 0;
      continue;
    }
    if (!prefix) continue;
    const columns = splitColumns(line);
    if (columns.length < 4) {
      if (line.trim()) warnings.push(`Zeile ${lineIndex + 1} enthält weniger als vier Signalspalten.`);
      row++;
      continue;
    }
    for (let column = 0; column < 4; column++) {
      const name = decodeColumn(columns[column]).trim();
      if (!name && !includeEmpty) continue;
      const number = row * 4 + column + 1;
      const sourceVariable = `${prefix}#(${number})`;
      entries.push({ kind: 'signal', sourceVariable, canonical: canonicalSignal(sourceVariable), name, line: lineIndex + 1 });
    }
    row++;
  }
  return { entries, warnings };
}

function parseTimerNames(text) {
  const entries = [];
  const warnings = [];
  let prefix = '';
  let number = 0;
  for (const [lineIndex, rawLine] of text.split(/\r?\n/).entries()) {
    const line = rawLine.trimEnd();
    const header = /^\/\/\/(TM|TF)\s*$/i.exec(line);
    if (header) { prefix = header[1].toUpperCase(); number = 0; continue; }
    if (!prefix || /^\/{1,3}/.test(line)) continue;
    const name = splitColumns(line)[0]?.trim() || '';
    if (name) {
      const sourceVariable = `${prefix}${String(number).padStart(3, '0')}`;
      entries.push({ kind: 'variable', sourceVariable, canonical: canonicalVariable(sourceVariable), name, line: lineIndex + 1 });
    }
    number++;
  }
  return { entries, warnings };
}

function parseIomNames(text, { includeEmpty = false } = {}) {
  const entries = [];
  const warnings = [];
  let active = false;
  let number = 0;
  for (const [lineIndex, rawLine] of text.split(/\r?\n/).entries()) {
    const line = rawLine.trimEnd();
    if (/^\/\/NAME\s*$/i.test(line)) { active = true; number = 0; continue; }
    if (!active || /^\/{1,3}/.test(line)) continue;
    const name = line.trim();
    if (includeEmpty || (name && !/^Reserve$/i.test(name))) {
      const sourceVariable = `MREG#(${number})`;
      entries.push({ kind: 'signal', sourceVariable, canonical: canonicalSignal(sourceVariable), name: /^Reserve$/i.test(name) ? '' : name, line: lineIndex + 1 });
    }
    number++;
  }
  return { entries, warnings };
}

function parseFlagNames(text) {
  const entries = [];
  const warnings = [];
  let active = false;
  let number = 0;
  for (const [lineIndex, rawLine] of text.split(/\r?\n/).entries()) {
    const line = rawLine.trimEnd();
    if (/^\/\/FLNAME\s*$/i.test(line)) { active = true; number = 0; continue; }
    if (!active || /^\/{1,3}/.test(line)) continue;
    const name = line.trim();
    if (name) {
      const sourceVariable = `FL${String(number).padStart(3, '0')}`;
      entries.push({ kind: 'variable', sourceVariable, canonical: canonicalVariable(sourceVariable), name, line: lineIndex + 1 });
    }
    number++;
  }
  return { entries, warnings };
}

function parseNameFile(fileName, text, options = {}) {
  switch (path.basename(fileName).toUpperCase()) {
    case 'VARNAME.DAT': {
      const parsed = parseVarname(text, options);
      return { ...parsed, entries: parsed.entries.map(entry => ({ ...entry, kind: 'variable' })), type: 'VARNAME' };
    }
    case 'IONAME.DAT': return { ...parseGrid(text, { IN: 'IN', OUT: 'OT' }, options), type: 'IONAME' };
    case 'EXIONAME.DAT': return { ...parseGrid(text, { EXIN: 'EXIN', EXOUT: 'EXOUT' }, options), type: 'EXIONAME' };
    case 'TMNAME.DAT': return { ...parseTimerNames(text), type: 'TMNAME' };
    case 'IOMNAME.DAT': return { ...parseIomNames(text, options), type: 'IOMNAME' };
    case 'FLNAME.DAT': return { ...parseFlagNames(text), type: 'FLNAME' };
    case 'USRGRPIN.DAT':
    case 'USRGRPOT.DAT':
    case 'USRGRPOUT.DAT': {
      const output = path.basename(fileName).toUpperCase() !== 'USRGRPIN.DAT';
      const parsed = (output ? parseUserOutputGroups : parseUserInputGroups)(text);
      return { type: output ? 'USRGRPOT' : 'USRGRPIN', warnings: parsed.warnings,
        entries: parsed.groups.filter(group => !group.error && (group.name || options.includeEmpty)).map(group => ({kind:'signal',sourceVariable:group.key,canonical:group.key,name:group.name,line:group.line})) };
    }
    default: throw new Error(`Nicht unterstützte Yaskawa-Namensdatei: ${path.basename(fileName)}`);
  }
}

function importSignals(target, entries, options = {}) {
  const overwrite = options.overwrite === true;
  const signals = target && typeof target === 'object' && !Array.isArray(target) ? target : {};
  let imported = 0;
  let overwritten = 0;
  let skipped = 0;
  for (const entry of entries) {
    const key = canonicalSignal(entry.sourceVariable);
    const existingKey = Object.keys(signals).find(item => canonicalSignal(item) === key);
    if (existingKey && !overwrite) {
      if (existingKey !== key) { signals[key] = signals[existingKey]; delete signals[existingKey]; }
      skipped++;
      continue;
    }
    const old = existingKey ? signals[existingKey] : undefined;
    if (existingKey && existingKey !== key) delete signals[existingKey];
    signals[key] = old && typeof old === 'object' ? { ...old, name: entry.name } : { name: entry.name };
    if (existingKey) overwritten++; else imported++;
  }
  return { signals, imported, overwritten, skipped };
}

function importParsedFiles(data, parsedFiles, options = {}) {
  const variableEntries = parsedFiles.flatMap(file => file.entries.filter(entry => entry.kind === 'variable'));
  const signalEntries = parsedFiles.flatMap(file => file.entries.filter(entry => entry.kind === 'signal'));
  const variables = importVarname(data.globals, variableEntries, options);
  const signals = importSignals(data.signals, signalEntries, options);
  data.globals = variables.globals;
  data.signals = signals.signals;
  data.jobs ||= {};
  return {
    data,
    imported: variables.imported + signals.imported,
    overwritten: variables.overwritten + signals.overwritten,
    skipped: variables.skipped + signals.skipped,
    variableCount: variableEntries.length,
    signalCount: signalEntries.length
  };
}

module.exports = { decodeColumn, decodeNameFile: decodeVarname, importParsedFiles, parseNameFile, splitColumns };
