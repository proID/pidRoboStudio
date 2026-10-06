'use strict';

const { maskStringsAndComment } = require('./symbol-map');

// Confirmed robot-point NPOS fields: C at index 0 and P at index 3.
// Other axis-family counts are retained rather than inferred.
const recordPattern = /^(C|P)(\d+)\s*=\s*(.+)$/;
const canonical = (family, number) => family + Number(number);

function positionData(text) {
  const lines = text.split(/\r\n|\n|\r/);
  const start = lines.findIndex(line => line.trim() === '//POS');
  const end = start < 0 ? -1 : lines.findIndex((line, i) => i > start && /^\/\/[^/]/.test(line.trim()));
  const records = [], context = new Map();
  if (start >= 0 && end >= 0) for (let i = start + 1; i < end; i++) {
    const line = lines[i].trim();
    const header = /^\/\/\/(USER|TOOL|POSTYPE|RECTAN|PULSE|RCONF)(?:\s|$)/.exec(line);
    if (header) {
      context.set(['RECTAN', 'PULSE'].includes(header[1]) ? 'FORMAT' : header[1], line);
      continue;
    }
    const match = recordPattern.exec(line);
    if (match) records.push({ id: canonical(match[1], match[2]), family: match[1], line: lines[i], context: Object.fromEntries(context) });
  }
  return { lines, start, end, records, endContext: Object.fromEntries(context) };
}

function referencedPositions(text) {
  let instructions = false;
  const refs = new Set();
  for (const raw of text.split(/\r\n|\n|\r/)) {
    const line = raw.trim();
    if (/^\/\/[^/]/.test(line)) { instructions = line === '//INST'; continue; }
    if (!instructions || line.startsWith('/') || /^COMM\b/i.test(line)) continue;
    const code = maskStringsAndComment(line);
    // Direct operands only: no job names, strings, comments or indirect P[index].
    for (const match of code.matchAll(/(?<![\w:$*])\b(C|P)(\d+)\b(?![\w])/g)) refs.add(canonical(match[1], match[2]));
  }
  return [...refs];
}

function signature(record) {
  const c = record.context;
  const values = record.line.split('=')[1].split(',').map(value => value.trim() ? Number(value) : NaN);
  if (values.length < 6 || values.some(value => !Number.isFinite(value)) || !c.TOOL || !c.POSTYPE || !c.FORMAT) return undefined;
  if (c.POSTYPE === '///POSTYPE USER' && !c.USER) return undefined;
  if (c.FORMAT === '///RECTAN' && !c.RCONF) return undefined;
  if (c.POSTYPE === '///POSTYPE PULSE' ? c.FORMAT !== '///PULSE' : c.FORMAT !== '///RECTAN') return undefined;
  return JSON.stringify([values, c.TOOL, c.POSTYPE, c.POSTYPE === '///POSTYPE USER' ? c.USER : '', c.FORMAT, c.FORMAT === '///RECTAN' ? c.RCONF : '']);
}

function appendPosition(block, record, context) {
  for (const key of ['USER', 'TOOL', 'POSTYPE', 'FORMAT', 'RCONF']) {
    if (key === 'USER' && record.context.POSTYPE !== '///POSTYPE USER' || key === 'RCONF' && record.context.FORMAT !== '///RECTAN') continue;
    const line = record.context[key];
    if (line && context[key] !== line) { block.push(line); context[key] = line; }
  }
  block.push(record.line);
}

function completePositionHeader(text, sources = [], preferredSources = []) {
  const data = positionData(text), refs = referencedPositions(text);
  if (!/^\/JOB\s*$/m.test(text) || !data.lines.some(line => line.trim() === '//INST')) return { text, unresolved: [], added: [] };
  if (data.start >= 0 && data.end < 0 || data.lines.filter(line => line.trim() === '//POS').length > 1) {
    return { text, unresolved: refs, added: [] };
  }
  const existing = new Set(data.records.map(record => record.id));
  const missing = refs.filter(id => !existing.has(id));
  if (!data.records.length && !missing.length) return { text, unresolved: [], added: [] };
  const candidates = new Map();
  const groups = value => value.split(/\r\n|\n|\r/).map(line => line.trim()).filter(line => /^\/\/\/GROUP\d+\b/.test(line)).sort().join('\n');
  const targetGroups = groups(text);
  for (const source of sources) for (const record of positionData(source).records) {
    // C/BC/EC are local taught points; their numbers do not identify a project point.
    if (record.family !== 'P') continue;
    if (targetGroups && groups(source) !== targetGroups) continue;
    if (!candidates.has(record.id)) candidates.set(record.id, []);
    candidates.get(record.id).push(record);
  }
  // Current controller values are authoritative for missing global P variables;
  // historical job snapshots may legitimately contain different values.
  for (const source of preferredSources) for (const record of positionData(source).records) {
    if (record.family === 'P' && (!targetGroups || groups(source) === targetGroups) && signature(record)) candidates.set(record.id, [record]);
  }
  const additions = [], unresolved = [];
  for (const id of missing) {
    const choices = candidates.get(id) || [];
    const signatures = choices.map(signature);
    if (!choices.length || signatures.some(value => value === undefined) || new Set(signatures).size !== 1) unresolved.push(id);
    else additions.push(choices[0]);
  }
  // An incomplete inferred header is not applied; the user can resolve sources first.
  if (unresolved.length) return { text, unresolved, added: [] };
  const eol = text.match(/\r\n|\n|\r/)?.[0] || '\r\n';
  let block = data.start < 0 ? ['//POS'] : data.lines.slice(data.start, data.end);
  const npos = block.findIndex(line => /^\/\/\/NPOS\b/.test(line.trim()));
  const counts = npos < 0 ? [0, 0, 0, 0, 0, 0] : /^\/\/\/NPOS\s+(\d+),(\d+),(\d+),(\d+),(\d+),(\d+)$/.exec(block[npos].trim())?.slice(1).map(Number);
  if (!counts || block.filter(line => /^\/\/\/NPOS\b/.test(line.trim())).length > 1 || existing.size !== data.records.length) return { text, unresolved: refs, added: [] };
  counts[0] = data.records.filter(record => record.family === 'C').length;
  counts[3] = [...data.records, ...additions].filter(record => record.family === 'P').length;
  if (npos >= 0) block[npos] = '///NPOS ' + counts.join(',');
  else block.splice(1, 0, '///NPOS ' + counts.join(','));
  // Rebuild only the confirmed C/P layout. Unrecognised metadata and other
  // axis families retain their original block; never discard their records.
  const simple = block.every(line => /^(?:\/\/POS|\/\/\/NPOS\b|\/\/\/(?:USER|TOOL|POSTYPE|RECTAN|PULSE|RCONF)\b)/.test(line.trim()) || recordPattern.test(line.trim())) &&
    data.records.every(record => signature(record) !== undefined);
  if (simple) {
    block = ['//POS', '///NPOS ' + counts.join(',')];
    const context = {};
    const records = [...data.records, ...additions].sort((a, b) => a.family.localeCompare(b.family) || Number(a.id.slice(1)) - Number(b.id.slice(1)));
    for (const record of records) appendPosition(block, record, context);
  } else {
    const context = { ...data.endContext };
    for (const record of additions.sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)))) appendPosition(block, record, context);
  }
  const start = data.start < 0 ? data.lines.findIndex(line => /^\/\/[^/]/.test(line.trim()) && !/^\/\/NAME\b/.test(line.trim())) : data.start;
  const end = data.start < 0 ? start : data.end;
  const next = [...data.lines.slice(0, start), ...block, ...data.lines.slice(end)].join(eol);
  return { text: next, unresolved, added: additions.map(record => record.id) };
}

module.exports = { completePositionHeader, positionData, referencedPositions };
