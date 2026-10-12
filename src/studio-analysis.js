'use strict';
const path = require('node:path');
const fs = require('node:fs/promises');
const { decodeVarname } = require('./varname-import');
const { parseNameFile } = require('./name-file-import');
const { maskStringsAndComment, jobNameFromText } = require('./symbol-map');
const { stripComment, commentStart } = require('./language-service');
const { localFiles } = require('./studio-project');
const CATEGORIES = { logic: 'Programmlogik', motion: 'Bewegungsparameter', positions: 'Positionen', frames: 'Tool / Frame', metadata: 'Metadaten', comments: 'Kommentare', names: 'Namen', unknown: 'Ungeklärte Bereiche' };
const normalize = line => line.split(/("(?:""|[^"\r\n])*")/).map((part, i) => i % 2 ? part : part.replace(/[\t ]+/g, ' ')).join('').trim();
const canonicalPosition = name => name.replace(/^(C|P|BC|EC|BP)(\d+)$/, (_, type, number) => type + Number(number));

function parseJob(text, name = '') {
  const result = { name: jobNameFromText(text, name), groups: Object.fromEntries(Object.keys(CATEGORIES).map(key => [key, []])), positions: [], calls: [], unresolved: [], instructions: [], controllerLines: [], tools: [], frames: [] };
  const context = { type: 'UNKNOWN', frame: 'UNKNOWN', tool: null, user: null, configuration: '' };
  let section = '', instructionNumber = -1;
  for (const [index, raw] of text.split(/\r\n|\n|\r/).entries()) {
    const line = raw.trim(); if (!line) continue;
    const add = (category, value = normalize(line)) => result.groups[category].push(value);
    if (/^\/\/[^/]/.test(line)) { section = line.split(' ')[0]; if (!['//POS', '//INST'].includes(section)) add('unknown'); continue; }
    if (/^\/{3,4}(TOOL|USER|POSTYPE|RECTAN|PULSE|RCONF|FRAME|GROUP\d)\b/.test(line)) {
      add('frames'); let match;
      if ((match = /^\/\/\/TOOL\s+(\d+)$/.exec(line))) { context.tool = Number(match[1]); result.tools.push(context.tool); }
      if ((match = /^\/\/\/USER\s+(\d+)$/.exec(line))) context.user = Number(match[1]);
      if ((match = /^\/\/\/POSTYPE\s+(\w+)$/.exec(line))) context.frame = match[1];
      if (/^\/\/\/(RECTAN|PULSE)$/.test(line)) context.type = line.slice(3);
      if (line.startsWith('///RCONF ')) context.configuration = line.slice(9);
      result.frames.push({ line: index + 1, text: line }); continue;
    }
    if (/^\/\/\/(COMM|DATE)\b/.test(line)) { add('metadata'); continue; }
    if (/^\/\/\/NPOS\b/.test(line)) { add('positions'); continue; }
    if (section === '//POS') {
      const match = /^(C|P|BC|EC|BP)(\d+)\s*=\s*(.+)$/.exec(line);
      if (match) {
        const values = match[3].split(',').map(value => value.trim() ? Number(value.trim()) : NaN);
        const id = canonicalPosition(match[1] + match[2]);
        if (values.some(value => !Number.isFinite(value)) || values.length < 6 || result.positions.some(item => item.id === id)) { add('unknown'); continue; }
        result.positions.push({ id, spelling: match[1] + match[2], line: index + 1, ...context, frame: context.frame === 'USER' ? `UF#(${context.user ?? '?'})` : context.frame, values, usages: [] }); add('positions');
      } else add('unknown');
      continue;
    }
    if (line.startsWith('/') || section !== '//INST') { add('unknown'); continue; }
    // Controller line numbers include standalone comments in the program body.
    instructionNumber++;
    result.controllerLines.push({ line: index + 1, controllerLine: instructionNumber });
    if (line.startsWith("'")) { add('comments'); continue; }
    const comment = commentStart(line); if (comment >= 0) add('comments', line.slice(comment));
    const code = normalize(stripComment(line)); const masked = maskStringsAndComment(line);
    if (!code) continue;
    const motion = /^(MOVJ|MOVL|MOVC|MOVS|IMOV)\b/.test(code);
    add(motion ? 'motion' : 'logic', code);
    const targets = [...masked.matchAll(/\b(C|P|BC|EC|BP)(\d+)\b/g)].map(match => canonicalPosition(match[0]));
    result.instructions.push({ line: index + 1, controllerLine: instructionNumber, text: code, motion, targets });
    const call = /\b(CALL|JUMP)\s+JOB:([A-Za-z0-9_$-]+)(?=\s|$)/.exec(masked);
    if (call) result.calls.push({ target: call[2].toUpperCase(), line: index + 1 });
    else if (/\b(CALL|JUMP)\s+(?!\*)/.test(masked)) result.unresolved.push({ line: index + 1, text: code });
  }
  for (const position of result.positions) position.usages = result.instructions.filter(item => item.targets.includes(position.id)).map(item => ({ line: item.line, text: item.text }));
  return result;
}

function semantics(name, bytes) {
  const { text, encoding } = decodeVarname(bytes);
  if (/\.JBI$/i.test(name)) return { ...parseJob(text, name), encoding };
  const groups = Object.fromEntries(Object.keys(CATEGORIES).map(key => [key, []]));
  if (/^(VAR|IO|EXIO|TM|IOM|FL)NAME\.DAT$/i.test(name)) {
    const parsed = parseNameFile(name, text);
    groups.names = parsed.entries.map(item => `${item.canonical}: ${item.name}`).sort();
    // Always preserve the unparsed file representation as evidence, even if names parse.
    groups.unknown = text.split(/\r?\n/).map(normalize);
    return { encoding, groups, warnings: parsed.warnings };
  }
  groups[/^(TOOL|UFRAME)\.CND$/i.test(name) ? 'frames' : 'unknown'] = text.split(/\r?\n/).map(normalize);
  return { encoding, groups };
}

function semanticDiff(name, before, after) {
  if (!before || !after) return { categories: ['Datei hinzugefügt / entfernt'], changes: [], complete: false };
  if (before.equals(after)) return { categories: [], changes: [], complete: true };
  const a = semantics(name, before), b = semantics(name, after), categories = [], changes = [];
  for (const [key, label] of Object.entries(CATEGORIES)) if (JSON.stringify(a.groups[key]) !== JSON.stringify(b.groups[key])) {
    categories.push(label);
    const old = a.groups[key], next = b.groups[key];
    for (let i = 0; i < Math.max(old.length, next.length) && changes.length < 100; i++) if (old[i] !== next[i]) changes.push({ category: label, before: old[i] ?? '', after: next[i] ?? '' });
  }
  const deltas = [];
  for (const p of b.positions || []) {
    const old = a.positions?.find(item => item.id === p.id);
    if (old && (old.type !== p.type || old.frame !== p.frame || old.tool !== p.tool || JSON.stringify(old.values) !== JSON.stringify(p.values))) deltas.push({ id: p.id, before: old, after: p, delta: old.type === p.type && old.frame === p.frame && old.tool === p.tool && old.configuration === p.configuration && old.values.length === p.values.length ? p.values.map((value, i) => value - old.values[i]) : null });
  }
  if (!categories.length) categories.push(a.encoding !== b.encoding ? 'Codierung / Formatierung' : 'Formatierung');
  return { categories, changes, positions: deltas, encoding: [a.encoding, b.encoding], complete: !categories.includes(CATEGORIES.unknown), byteEqual: false };
}

async function inspectProject(root) {
  const files = await localFiles(root); const jobs = [];
  for (const [name, file] of files) if (name.endsWith('.JBI')) { const bytes = await fs.readFile(file); jobs.push({ file, filename: name, ...parseJob(decodeVarname(bytes).text, name) }); }
  const positions = jobs.flatMap(job => job.positions.map(item => ({ ...item, job: job.name, file: job.filename })));
  const definitions = [];
  for (const name of ['TOOL.CND', 'UFRAME.CND']) if (files.has(name)) {
    const lines = decodeVarname(await fs.readFile(files.get(name))).text.split(/\r?\n/);
    const records = []; let record;
    for (const [i, raw] of lines.entries()) {
      const text = raw.trim(), start = /^\/\/(TOOL|UFRAME) (\d+)$/.exec(text);
      if (start) { record = { kind: start[1], id: Number(start[2]), line: i + 1 }; records.push(record); continue; }
      if (!record) continue;
      if (/^\/\/\/NAME(?: |$)/.test(text)) record.name = text.slice(7).trim();
      const coords = record.kind === 'UFRAME' ? /^\/\/\/\/BUSER (.+)$/.exec(text)?.[1] : !record.values && /^[-+\d]/.test(text) ? text : undefined;
      if (coords) { const values = coords.split(',').map(v => v.trim() ? Number(v) : NaN); if (values.length === 6 && values.every(Number.isFinite)) record.values = values; }
      record.jobs = jobs.filter(job => record.kind === 'TOOL' ? job.tools.includes(record.id) : job.positions.some(p => p.frame === `UF#(${record.id})`)).map(job => job.name);
    }
    definitions.push({ name, records, lines: lines.map((text, i) => ({ line: i + 1, text })).filter(item => item.text.trim()) });
  }
  return { jobs, positions, definitions, tools: [...new Set(jobs.flatMap(job => job.tools))] };
}

async function dependencies(root, names) {
  const inspection = await inspectProject(root), byName = new Map(), duplicates = new Set();
  for (const job of inspection.jobs) { const key = job.name.toUpperCase(); if (byName.has(key)) duplicates.add(key); byName.set(key, job); }
  const selected = new Set(names), visited = new Set(), missing = [], unresolved = [];
  const visit = job => {
    if (visited.has(job.name)) return; visited.add(job.name);
    if (duplicates.has(job.name.toUpperCase())) throw new Error(`Mehrdeutiger Jobname: ${job.name}`);
    unresolved.push(...job.unresolved.map(item => ({ job: job.name, ...item })));
    for (const call of job.calls) { const target = byName.get(call.target); if (!target) missing.push({ job: job.name, ...call }); else { selected.add(target.filename); visit(target); } }
  };
  for (const name of names) { const job = inspection.jobs.find(item => item.filename === name); if (job) visit(job); }
  return { names: [...selected], added: [...selected].filter(name => !names.includes(name)), missing, unresolved };
}

function pathPreview(job) {
  // Static occurrence sequence only. No execution, interpolation, FK, or branch assumptions.
  const segments = [], omitted = []; let previous;
  const dynamic = job.instructions.some(item => /^(CALL|JUMP|IF|IFTHEN|IFTHENEXP|ELSE|ENDIF|SWITCH|CASE|FOR|WHILE|WHILEEXP|SET|SETE|GETE|GETARG|ADD|SUB|MUL|DIV|INC|DEC)\b/.test(item.text));
  for (const instruction of job.instructions.filter(item => item.motion)) {
    const p = instruction.targets.length === 1 && job.positions.find(item => item.id === instruction.targets[0]);
    if (/^IMOV\b/.test(instruction.text) || !p || p.type !== 'RECTAN' || !['BASE', 'ROBOT'].includes(p.frame) && !/^UF#\(\d+\)$/.test(p.frame)) { omitted.push({ line: instruction.line, reason: 'Relativbewegung, PULSE, dynamisches Ziel oder unbekannter Frame' }); previous = undefined; continue; }
    const group = `${p.frame} · Tool ${p.tool ?? '?'}`;
    if (!previous || previous.group !== group || dynamic) segments.push({ group, points: [] });
    segments.at(-1).points.push({ id: p.id, line: instruction.line, xyz: p.values.slice(0, 3), orientation: p.values.slice(3, 6), instruction: instruction.text });
    previous = { group };
  }
  return { name: job.name, segments, omitted, dynamic, note: dynamic ? 'Dynamik/Verzweigungen vorhanden: nur gespeicherte Zielpunkte, keine Fahrkurve.' : 'Statische Zielreihenfolge. Verbindungen sind keine MOVJ/MOVC-Interpolation und keine Kollisionsprüfung.' };
}
module.exports = { parseJob, semantics, semanticDiff, inspectProject, dependencies, pathPreview, normalize };
