'use strict';

const path = require('node:path');
const { isCommentOut } = require('./language-service');
const VARIABLE_SOURCE = String.raw`[-+]?\$?(?:LBP|LPX|LEX|PX|BP|EX|LB|LI|LD|LR|LS|LP|TM|TF|FL|B|I|D|R|S|P)(?:\d+|\[[^\]\r\n]+\])`;
const VARIABLE_EXACT = new RegExp(`^${VARIABLE_SOURCE}$`, 'i');
const VARIABLE_SCAN = new RegExp(`(?<![A-Za-z0-9_$])${VARIABLE_SOURCE}(?![A-Za-z0-9_$])`, 'gi');
const SIGNAL_SOURCE = String.raw`(?:EXIN|EXOUT|IN|OT|IG|OG|IGH|OGH|IGU|OGU|MREG|IOM)#\(\d+\)`;
const SIGNAL_EXACT = new RegExp(`^${SIGNAL_SOURCE}$`, 'i');
const SIGNAL_SCAN = new RegExp(`(?<![A-Za-z0-9_$])${SIGNAL_SOURCE}(?![A-Za-z0-9_$])`, 'gi');

function canonicalVariable(value) {
  const unsigned = value.replace(/^[-+]/, '').toUpperCase();
  const direct = /^(\$?(?:LBP|LPX|LEX|PX|BP|EX|LB|LI|LD|LR|LS|LP|TM|TF|FL|B|I|D|R|S|P))(\d+)$/i.exec(unsigned);
  if (direct) return `${direct[1].toUpperCase()}${Number.parseInt(direct[2], 10)}`;
  return unsigned;
}

function standardVariableSpelling(value) {
  const unsigned = value.replace(/^[-+]/, '').toUpperCase();
  const direct = /^(\$?(?:LBP|LPX|LEX|PX|BP|EX|LB|LI|LD|LR|LS|LP|TM|TF|FL|B|I|D|R|S|P))(\d+)$/.exec(unsigned);
  if (!direct) return unsigned;
  if (direct[1] === 'P' && direct[2].length === 5) return unsigned;
  const number = String(Number.parseInt(direct[2], 10));
  return `${direct[1]}${number.padStart(3, '0')}`;
}

function isVariable(value) {
  return VARIABLE_EXACT.test(value);
}

function canonicalSignal(value) {
  const match = /^(EXIN|EXOUT|IN|OT|IG|OG|IGH|OGH|IGU|OGU|MREG|IOM)#\((\d+)\)$/i.exec(value);
  if (!match) return value.toUpperCase();
  const prefix = match[1].toUpperCase() === 'IOM' ? 'MREG' : match[1].toUpperCase();
  return `${prefix}#(${Number.parseInt(match[2], 10)})`;
}

function isSignal(value) {
  return SIGNAL_EXACT.test(value) || /^#\d{4}[0-7]$/.test(value);
}

function jobNameFromText(text, filePath = '') {
  const header = /^\s*\/{1,3}NAME\s+([^\s]+)/im.exec(text);
  return (header?.[1] || path.basename(filePath, path.extname(filePath)) || '').toUpperCase();
}

function normalizeEntry(variable, value, scope) {
  if (typeof value === 'string') return { variable, name: value, description: '', scope };
  if (!value || typeof value !== 'object' || typeof value.name !== 'string') return null;
  return { variable, name: value.name, description: typeof value.description === 'string' ? value.description : '', scope };
}

function resolveSymbols(data, text, filePath = '') {
  const symbols = new Map();
  const signals = new Map();
  const errors = [];
  const addEntries = (entries, scope) => {
    if (!entries || typeof entries !== 'object' || Array.isArray(entries)) return;
    for (const [rawVariable, value] of Object.entries(entries)) {
      if (!isVariable(rawVariable)) {
        errors.push(`Ungültige Variablenbezeichnung in ${scope}: ${rawVariable}`);
        continue;
      }
      const variable = canonicalVariable(rawVariable);
      const storedVariable = rawVariable.replace(/^[-+]/, '').toUpperCase();
      const entry = normalizeEntry(storedVariable, value, scope);
      if (!entry || !entry.name.trim()) {
        errors.push(`Für ${rawVariable} fehlt ein gültiger Anzeigename.`);
        continue;
      }
      entry.name = entry.name.trim();
      symbols.set(variable, entry);
    }
  };
  addEntries(data?.globals, 'global');
  const jobName = jobNameFromText(text, filePath);
  const jobs = data?.jobs && typeof data.jobs === 'object' ? data.jobs : {};
  const matchingJob = Object.keys(jobs).find(name => name.toUpperCase() === jobName);
  if (matchingJob) addEntries(jobs[matchingJob], `job:${jobName}`);

  if (data?.signals && typeof data.signals === 'object' && !Array.isArray(data.signals)) {
    for (const [rawSignal, value] of Object.entries(data.signals)) {
      if (!isSignal(rawSignal)) { errors.push(`Ungültige Signalbezeichnung: ${rawSignal}`); continue; }
      const storedSignal = canonicalSignal(rawSignal);
      const entry = normalizeEntry(storedSignal, value, 'signal');
      if (!entry || !entry.name.trim()) { errors.push(`Für ${rawSignal} fehlt ein gültiger Anzeigename.`); continue; }
      entry.name = entry.name.trim();
      signals.set(storedSignal, entry);
    }
  }

  const aliases = new Map();
  for (const entry of symbols.values()) {
    const alias = entry.name.toLocaleLowerCase();
    if (aliases.has(alias)) errors.push(`Anzeigename „${entry.name}“ wird für ${aliases.get(alias)} und ${entry.variable} verwendet.`);
    else aliases.set(alias, entry.variable);
  }
  return { symbols, signals, errors, jobName };
}

function maskStringsAndComment(line) {
  if (isCommentOut(line)) return ' '.repeat(line.length);
  let quoted = false;
  let output = '';
  for (let index = 0; index < line.length; index++) {
    const ch = line[index];
    if (ch === '"' && line[index - 1] !== '\\') { quoted = !quoted; output += ' '; continue; }
    if (ch === "'" && !quoted) return output.padEnd(line.length, ' ');
    output += quoted ? ' ' : ch;
  }
  return output;
}

function findVariables(line) {
  const code = maskStringsAndComment(line);
  const shockGroup = /^\s*SHCK(?:SET|RST)\s+(R\d+)(?=\s|$)/i.exec(code);
  const shockGroupStart = shockGroup ? shockGroup[0].length - shockGroup[1].length : -1;
  const results = [];
  VARIABLE_SCAN.lastIndex = 0;
  for (const match of code.matchAll(VARIABLE_SCAN)) {
    if (match.index === shockGroupStart) continue;
    results.push({ text: line.slice(match.index, match.index + match[0].length), variable: canonicalVariable(match[0]), start: match.index, end: match.index + match[0].length });
  }
  return results;
}

function findVariableAt(line, character) {
  return findVariables(line).find(item => character >= item.start && character <= item.end);
}

function findSignals(line) {
  const code = maskStringsAndComment(line);
  const results = [];
  SIGNAL_SCAN.lastIndex = 0;
  for (const match of code.matchAll(SIGNAL_SCAN)) {
    results.push({ text: line.slice(match.index, match.index + match[0].length), signal: canonicalSignal(match[0]), start: match.index, end: match.index + match[0].length });
  }
  return results;
}

function findSignalAt(line, character) {
  return findSignals(line).find(item => character >= item.start && character <= item.end);
}

module.exports = { canonicalSignal, canonicalVariable, findSignalAt, findSignals, findVariableAt, findVariables, isSignal, isVariable, jobNameFromText, maskStringsAndComment, resolveSymbols, standardVariableSpelling };
