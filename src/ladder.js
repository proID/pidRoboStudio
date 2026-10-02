'use strict';

// Lossless CIOPRG model. Only edited networks are serialized; all other bytes,
// including headers, system logic and alarm/message tables, remain untouched.
const crypto = require('node:crypto');
const reference = require('./ladder-reference');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

const CONTACTS = new Set(['STR', 'STR-NOT', 'AND', 'AND-NOT', 'OR', 'OR-NOT']);
const OUTPUTS = new Set(['OUT', 'PLS', 'PLF', 'GOUT', 'MOV', 'BMOV', 'ADD', 'SUB', 'MUL', 'DIV', 'MOD', 'BIN', 'BCD', 'WAND', 'WOR', 'WXOR', 'WNOT', 'SHL', 'SHR', 'ROL', 'ROR', 'CMP']);
const ARITY = Object.fromEntries(Object.entries(reference.instructions).filter(([op]) => !['PART', 'END'].includes(op)).map(([op, spec]) => [op, spec.operands.length]));
const relay = value => /^#\d{4}[0-7]$/.test(value);
const group = value => /^(?:W)?#\d{4}0$/.test(value);
const register = (value, max = 999) => /^M\d{1,3}$/.test(value) && Number(value.slice(1)) <= max;
const constant = (value, max = 65535, min = 0) => /^\d{1,5}$/.test(value) && Number(value) >= min && Number(value) <= max;
const source = value => register(value) || constant(value) || group(value);
const destination = value => register(value, 599) || (group(value) && /^(?:W)?#[0347]/.test(value));
const clone = value => JSON.parse(JSON.stringify(value));
const assert = (condition, message) => { if (!condition) throw new Error(message); };

function checkInstruction({ op, args }) {
  assert(Object.hasOwn(ARITY, op), `${op}: Darstellung dieser Anweisung noch nicht unterstützt.`);
  assert(args.length === ARITY[op], `${op}: ${ARITY[op]} Operanden erforderlich.`);
  if (CONTACTS.has(op) || ['OUT', 'PLS', 'PLF'].includes(op)) {
    assert(relay(args[0]), `${op}: Relais als #12345 angeben (Bit 0–7).`);
    if (['OUT', 'PLS', 'PLF'].includes(op)) assert(/^#[0347]/.test(args[0]), 'Ausgang muss im Bereich 0, 3, 4 oder 7 liegen.');
  } else if (['GSTR', 'GOUT'].includes(op)) {
    assert(/^#\d{4}0$/.test(args[0]), `${op}: Byte-Adresse mit Endziffer 0 erforderlich.`);
    if (op === 'GOUT') assert(destination(args[0]), 'Ungültiger Gruppenausgang.');
  } else if (reference.STATEFUL.has(op)) {
    assert(register(args[0], 559) && (register(args[1]) || constant(args[1])), `${op}: M000–M559 und Sollwert 0–65535 oder M000–M999 erforderlich.`);
  } else if (['ADD', 'SUB', 'MUL', 'DIV', 'MOD'].includes(op)) {
    assert(args.slice(0, 2).every(a => register(a) || constant(a)) && register(args[2], op === 'MUL' ? 598 : 599), `${op}: Zwei Zahlen/Register und Zielregister erforderlich.`);
  } else if (op === 'BMOV') {
    assert((register(args[0]) || /^#\d{4}0$/.test(args[0])) && constant(args[1], 999, 1) && destination(args[2]) && !args[2].startsWith('W'), 'BMOV: Quelle, Byteanzahl 1–999 und Ziel erforderlich.');
    for (const [index, max] of [[0, 999], [2, 599]]) if (register(args[index])) assert(Number(args[index].slice(1)) + Math.ceil(Number(args[1]) / 2) - 1 <= max, 'BMOV überschreitet den Registerbereich.');
  } else if (['SHL', 'SHR', 'ROL', 'ROR'].includes(op)) {
    assert(source(args[0]) && constant(args[1], 16) && destination(args[2]), `${op}: Quelle, Anzahl 0–16 und Ziel erforderlich.`);
  } else if (op === 'CMP') {
    assert(args.every(source), 'CMP: Zwei gültige Quellen erforderlich.');
  } else if (args.length) {
    assert(args.slice(0, -1).every(source) && destination(args.at(-1)), `${op}: Ungültige Quelle oder ungültiges Ziel.`);
    if (['BIN', 'BCD'].includes(op)) assert(!constant(args[0]), `${op}: Quelle muss ein Register oder eine Byte-/Word-Adresse sein.`);
    if (op === 'BCD' && register(args[0])) assert(register(args[0], 599), 'BCD: Quellregister maximal M599.');
  }
}

function instructions(raw) {
  return raw.split(/\r\n|\n|\r/).filter(line => line.trim()).map((line, index) => {
    const match = /^\s*([A-Z][A-Z-]*)(?:[ \t]+(.*?))?\s*$/.exec(line);
    assert(match, `Unbekannte Listenzeile: ${line}`);
    const instruction = { op: match[1], args: match[2] ? match[2].split(',').map(s => s.trim()) : [], index };
    checkInstruction(instruction); return instruction;
  });
}

function topology(items) {
  assert(items.length <= 400, 'Netzwerk mit mehr als 400 Anweisungen: nur Listenansicht.');
  if (items.some(i => i.op === 'GSTR' || i.op === 'GOUT')) assert(items.length === 2 && items[0].op === 'GSTR' && items[1].op === 'GOUT', 'GSTR und GOUT bilden ein eigenes Byte-Netzwerk.');
  const stack = [];
  let current, output;
  const need = () => assert(current, 'Logik beginnt ohne STR.');
  const join = (kind, left, right) => ({ kind, children: [left, right] });
  for (const item of items) {
    assert(!output, 'Anweisungen hinter einem Ausgang.');
    const { op, args, index } = item;
    const node = { kind: 'contact', op, args, index };
    if (op === 'STR' || op === 'STR-NOT' || op === 'GSTR') {
      if (current) stack.push(current);
      current = op === 'GSTR' ? { ...node, kind: 'group' } : node;
    } else if (['AND', 'AND-NOT', 'OR', 'OR-NOT'].includes(op)) {
      need(); current = join(op.startsWith('AND') ? 'series' : 'parallel', current, node);
    } else if (op === 'AND-STR' || op === 'OR-STR') {
      need(); assert(stack.length, `${op}: Kein gespeicherter Logikzweig.`);
      current = join(op === 'AND-STR' ? 'series' : 'parallel', stack.pop(), current);
    } else if (reference.STATEFUL.has(op)) {
      need(); const inputs = op === 'CNT' ? [stack.pop(), current] : [current];
      assert(inputs.every(Boolean), 'CNT benötigt Zähl- und Rücksetzeingang.');
      current = { kind: 'function', op, args, index, children: inputs };
    } else if (OUTPUTS.has(op)) {
      need(); assert(!stack.length, 'Nicht verbundene Logikzweige vor dem Ausgang.');
      assert((current.kind === 'group') === (op === 'GOUT'), 'GSTR und GOUT müssen ein Paar bilden.');
      output = { kind: op === 'OUT' ? 'coil' : 'output', op, args, index };
    }
  }
  assert(output, 'Netzwerk hat keinen vollständigen Ausgang.');
  const hasState = node => node.kind === 'function' || node.children?.some(hasState);
  const checkDrawing = node => {
    // A stack-combined stateful right operand is evaluated independently of the
    // left operand. A simple series drawing would falsely gate its C/R or timer.
    assert(node.kind !== 'series' || !hasState(node.children[1]), 'Unabhängiger Zeit-/Zählzweig mit AND-STR: nur Listenansicht.');
    node.children?.forEach(checkDrawing);
  };
  checkDrawing(current);
  return { input: current, output };
}

function analyzeNetwork(network) {
  const fingerprint = hash(Buffer.from(network.raw.trim().replace(/[ \t]+/g, ' ').replace(/\r\n|\r/g, '\n'), 'latin1'));
  const result = { ...network, fingerprint };
  result.instructions = [];
  try { result.instructions = instructions(network.raw); result.graph = topology(result.instructions); }
  catch (error) { result.error = error.message; }
  return result;
}

function parse(bytes) {
  assert(bytes.length <= 4 * 1024 * 1024, 'CIOPRG.LST ist größer als 4 MiB.');
  const text = Buffer.from(bytes).toString('latin1');
  assert(!text.includes('\0'), 'Dieses Listenformat wird nicht unterstützt (binär oder UTF-16).');
  const lines = text.match(/[^\r\n]*(?:\r\n|\n|\r|$)/g).filter(Boolean);
  const parts = [], diagnostics = [], markers = [];
  let section = 0, ended = false, pending = '', start = 0, endLine = -1;
  function flush() {
    if (!pending) return;
    parts.push(analyzeNetwork({ kind: 'network', id: crypto.randomUUID(), part: section, line: start + 1, raw: pending })); pending = '';
  }
  lines.forEach((raw, i) => {
    const line = raw.trim(), marker = /^PART\s+([12])$/.exec(line);
    if (!ended && marker) { flush(); section = Number(marker[1]); markers.push(section); parts.push({ kind: 'raw', raw }); return; }
    if (!ended && line === 'END') { flush(); ended = true; endLine = i; parts.push({ kind: 'end', raw }); return; }
    if (!section || ended) { parts.push({ kind: 'raw', raw }); return; }
    if (!pending && !line) { parts.push({ kind: 'raw', raw }); return; }
    if (!pending) start = i;
    pending += raw;
    if (OUTPUTS.has(line.split(/\s/)[0])) flush();
  }); flush();
  if (!/^\/(?:CIOPRG|COIPRG)\s+\S+/.test(text)) diagnostics.push('CIOPRG-Kopf fehlt.');
  if (markers.join(',') !== '1,2') diagnostics.push('PART 1 und PART 2 müssen jeweils einmal in dieser Reihenfolge vorkommen.');
  if (endLine < 0) diagnostics.push('END fehlt.');
  return { parts, eol: text.match(/\r\n|\n|\r/)?.[0] || '\r\n', diagnostics };
}

function serialize(model) { return Buffer.from(model.parts.map(part => part.raw).join(''), 'latin1'); }
function networks(model) { return model.parts.filter(part => part.kind === 'network'); }

function validateMetadata(value) {
  assert(value && value.version === 1 && /^[a-f0-9]{64}$/.test(value.sourceHash) && Array.isArray(value.networks) && value.networks.length <= 20000 && value.signals && typeof value.signals === 'object' && !Array.isArray(value.signals), 'Ungültige Ladder-Kommentardatei (Version 1 erforderlich).');
  const ids = new Set();
  assert(value.unassigned === undefined || (Array.isArray(value.unassigned) && value.unassigned.length <= 20000), 'Ungültige nicht zugeordnete Kommentare.');
  for (const entry of [...value.networks, ...(value.unassigned || [])]) {
    assert(entry && typeof entry.id === 'string' && /^[\w-]{1,80}$/.test(entry.id) && !ids.has(entry.id) && [1, 2].includes(entry.part) && /^[a-f0-9]{64}$/.test(entry.fingerprint) && Number.isInteger(entry.occurrence) && entry.occurrence >= 0, 'Ungültige Netzwerkzuordnung in Kommentardatei.');
    ids.add(entry.id); checkNotes(entry);
  }
  assert(Object.keys(value.signals).length <= 20000, 'Zu viele Signalnamen.');
  for (const [address, notes] of Object.entries(value.signals)) { assert(relay(address) || register(address) || group(address), 'Ungültige Signaladresse.'); checkNotes(notes); }
  return value;
}
function checkNotes(value) {
  assert(value && typeof value.title === 'string' && value.title.length <= 200 && typeof value.comment === 'string' && value.comment.length <= 10000, 'Titel maximal 200, Kommentar maximal 10000 Zeichen.');
}
function attachMetadata(model, metadata) {
  model.signals = {}; model.orphans = [];
  if (!metadata) return model;
  validateMetadata(metadata);
  model.signals = clone(metadata.signals);
  const sameFile = metadata.sourceHash === hash(serialize(model)), counts = new Map(), total = new Map();
  for (const n of networks(model)) { const key = `${n.part}:${n.fingerprint}`; total.set(key, (total.get(key) || 0) + 1); }
  const matched = new Set();
  for (const n of networks(model)) {
    const key = `${n.part}:${n.fingerprint}`, occurrence = counts.get(key) || 0; counts.set(key, occurrence + 1);
    const candidates = metadata.networks.filter(m => m.part === n.part && m.fingerprint === n.fingerprint);
    const saved = candidates.find(m => m.occurrence === occurrence);
    // After an external edit, repeated identical networks cannot be assigned safely.
    if (saved && (sameFile || (total.get(key) === 1 && candidates.length === 1))) { Object.assign(n, { id: saved.id, title: saved.title, comment: saved.comment }); matched.add(saved.id); }
  }
  model.orphans = [...metadata.networks.filter(n => !matched.has(n.id)), ...(metadata.unassigned || [])];
  return model;
}
function metadataFor(model) {
  const counts = new Map();
  const entries = networks(model).map(n => {
    const key = `${n.part}:${n.fingerprint}`, occurrence = counts.get(key) || 0; counts.set(key, occurrence + 1);
    return { id: n.id, part: n.part, fingerprint: n.fingerprint, occurrence, title: n.title || '', comment: n.comment || '' };
  });
  const ids = new Set(entries.map(n => n.id));
  return { version: 1, sourceHash: hash(serialize(model)), networks: entries, unassigned: (model.orphans || []).filter(n => !ids.has(n.id)), signals: model.signals || {} };
}

function compileExpression(node, output = []) {
  if (node.kind === 'contact') output.push(`${node.op.endsWith('-NOT') ? 'STR-NOT' : 'STR'} ${node.args[0]}`);
  else if (node.kind === 'group') output.push(`GSTR ${node.args[0]}`);
  else if (node.kind === 'series' || node.kind === 'parallel') {
    compileExpression(node.children[0], output);
    const right = node.children[1], op = node.kind === 'series' ? 'AND' : 'OR';
    if (right.kind === 'contact') output.push(`${op}${right.op.endsWith('-NOT') ? '-NOT' : ''} ${right.args[0]}`);
    else { compileExpression(right, output); output.push(`${op}-STR`); }
  } else if (node.kind === 'function') { node.children.forEach(child => compileExpression(child, output)); output.push(`${node.op} ${node.args.join(',')}`); }
  else throw new Error('Unbekannter Logikbaustein.');
  return output;
}
function transform(node, index, change) {
  if (node.index === index) return change(node);
  if (!node.children) return node;
  const children = node.children.map(child => transform(child, index, change)).filter(Boolean);
  if (['series', 'parallel'].includes(node.kind) && children.length === 1) return children[0];
  assert(children.length === node.children.length, 'Dieser Bausteineingang kann nicht gelöscht werden.');
  return { ...node, children };
}

function applyOperation(original, operation) {
  const model = clone(original), n = networks(model).find(n => n.id === operation.networkId);
  if (operation.type === 'signal') {
    assert(relay(operation.address) || register(operation.address) || group(operation.address), 'Ungültige Signaladresse.');
    checkNotes(operation); model.signals[operation.address] = { title: operation.title, comment: operation.comment }; return model;
  }
  if (operation.type === 'new') {
    assert(!model.diagnostics.length, model.diagnostics.join(' '));
    const raw = `${operation.group ? 'GSTR' : 'STR'} ${operation.input}\n${operation.group ? 'GOUT' : 'OUT'} ${operation.output}`.replace(/\n/g, model.eol) + model.eol;
    const added = analyzeNetwork({ kind: 'network', id: crypto.randomUUID(), part: 2, line: 0, raw });
    assert(!added.error, added.error);
    const position = n?.part === 2 ? model.parts.indexOf(n) + 1 : model.parts.findIndex(p => p.kind === 'end');
    assert(position >= 0, 'Kein Anwenderbereich vorhanden.'); model.parts.splice(position, 0, added); return model;
  }
  assert(n, 'Netzwerk ist nicht mehr vorhanden.');
  if (operation.type === 'notes') { checkNotes(operation); Object.assign(n, { title: operation.title, comment: operation.comment }); return model; }
  assert(n.part === 2 && !model.diagnostics.length, 'Systemlogik oder ungültige Programmstruktur: Bearbeitung gesperrt.');
  assert(!n.error, 'Dieses Netzwerk kann nur gelesen und kommentiert werden.');
  if (operation.type === 'deleteNetwork') { model.parts.splice(model.parts.indexOf(n), 1); return model; }
  if (operation.type === 'move') {
    assert([-1, 1].includes(operation.direction), 'Ungültige Verschiebung.');
    const list = networks(model).filter(item => item.part === 2), target = list[list.indexOf(n) + operation.direction];
    assert(target, 'Netzwerk ist bereits am Rand des Anwenderbereichs.');
    const a = model.parts.indexOf(n), b = model.parts.indexOf(target); [model.parts[a], model.parts[b]] = [model.parts[b], model.parts[a]]; return model;
  }
  if (operation.type === 'function') {
    assert(n.graph.input.kind !== 'group' && reference.STATEFUL.has(operation.op), 'Zeit-/Zählbaustein benötigt ein Kontaktnetzwerk.');
    const args = String(operation.value).trim().toUpperCase().split(',').map(s => s.trim());
    checkInstruction({ op: operation.op, args });
    const children = [n.graph.input];
    if (operation.op === 'CNT') { assert(relay(operation.reset), 'Rücksetzeingang als Relaisadresse angeben.'); children.push({ kind: 'contact', op: 'STR', args: [operation.reset] }); }
    const expression = { kind: 'function', op: operation.op, args, children };
    n.raw = [...compileExpression(expression), `${n.graph.output.op} ${n.graph.output.args.join(',')}`].join(model.eol) + model.eol;
    const updated = analyzeNetwork(n); assert(!updated.error, updated.error); Object.assign(n, updated); return model;
  }
  if (operation.type === 'output') {
    assert(OUTPUTS.has(operation.op) && operation.op !== 'GOUT' && n.graph.input.kind !== 'group', 'Ungültiger Ausgangsbaustein.');
    const args = String(operation.value).trim().toUpperCase().split(',').map(s => s.trim()); checkInstruction({ op: operation.op, args });
    n.raw = [...compileExpression(n.graph.input), `${operation.op} ${args.join(',')}`].join(model.eol) + model.eol;
    const updated = analyzeNetwork(n); assert(!updated.error, updated.error); Object.assign(n, updated); return model;
  }
  const item = n.instructions[operation.index];
  assert(item, 'Baustein nicht gefunden.');
  if (operation.type === 'operands' || operation.type === 'toggle') {
    const lines = n.raw.match(/[^\r\n]*(?:\r\n|\n|\r|$)/g).filter(Boolean);
    let index = -1;
    n.raw = lines.map(raw => {
      if (!raw.trim() || ++index !== operation.index) return raw;
      let op = item.op;
      if (operation.type === 'toggle') { assert(CONTACTS.has(op), 'Nur Kontakte können negiert werden.'); op = op.endsWith('-NOT') ? op.slice(0, -4) : op + '-NOT'; }
      const args = operation.type === 'operands' ? String(operation.value).trim().split(',').map(s => s.trim().toUpperCase()) : item.args;
      checkInstruction({ op, args });
      return raw.replace(/^(\s*)[A-Z][A-Z-]*(?:[^\r\n]*)/, (_, indent) => `${indent}${op} ${args.join(',')}`);
    }).join('');
  } else if (operation.type === 'insertContact' || operation.type === 'deleteContact') {
    assert(CONTACTS.has(item.op), 'Einen Kontakt im Netzwerk auswählen.');
    if (operation.type === 'insertContact') assert(relay(operation.address) && ['series', 'parallel'].includes(operation.connection), 'Kontaktadresse oder Verbindung ungültig.');
    const expression = transform(n.graph.input, operation.index, node => operation.type === 'deleteContact' ? null : { kind: operation.connection, children: [node, { kind: 'contact', op: operation.negated ? 'STR-NOT' : 'STR', args: [operation.address] }] });
    assert(expression, 'Der letzte Kontakt eines Netzwerks kann nicht gelöscht werden.');
    n.raw = [...compileExpression(expression), `${n.graph.output.op} ${n.graph.output.args.join(',')}`].join(model.eol) + model.eol;
  } else throw new Error('Unbekannte Ladder-Aktion.');
  const updated = analyzeNetwork(n); assert(!updated.error, updated.error); Object.assign(n, updated);
  return model;
}

function diagnostics(model) {
  const result = model.diagnostics.map(message => ({ severity: 'error', message }));
  const outputs = new Map(), timers = new Map(), registerWrites = [];
  const stats = programStatistics(model);
  if (stats.steps > reference.MANUAL.steps) result.push({ severity: 'warning', message: `${stats.steps} bekannte Programmschritte: über der Referenzkapazität von 1500 Schritten für YRC1000micro (181275-1CD, 1.2). Kapazität des konkreten Controllers prüfen.` });
  if (stats.twoStepInstructions > 560) result.push({ severity: 'warning', message: `${stats.twoStepInstructions} Zeit-/Zähl- und Rechenbausteine: Referenzgrenze 560 (181275-1CD, 12.2). Controllerprüfung erforderlich.` });
  for (const n of networks(model)) {
    if (n.error) result.push({ severity: 'warning', networkId: n.id, message: n.error + ' Original bleibt erhalten; grafische Bearbeitung gesperrt.' });
    for (const item of n.instructions) {
      if (reference.STATEFUL.has(item.op)) {
        const key = 'M' + Number(item.args[0].slice(1));
        if (timers.has(key)) result.push({ severity: 'error', networkId: n.id, message: `${key}: Zeit-/Zählregister mehrfach verwendet.` });
        timers.set(key, n.id);
      }
      if (['DIV', 'MOD'].includes(item.op) && /^0+$/.test(item.args[1])) result.push({ severity: 'warning', networkId: n.id, message: `${item.op}: Konstanter Divisor 0 setzt Error (#51402); das Ziel bleibt unverändert.` });
      if (!OUTPUTS.has(item.op) || item.op === 'CMP') continue;
      const target = item.args.at(-1);
      if (register(target)) {
        const count = item.op === 'BMOV' ? Math.ceil(Number(item.args[1]) / 2) : item.op === 'MUL' ? 2 : 1;
        for (let i = 0; i < count; i++) registerWrites.push({ key: 'M' + (Number(target.slice(1)) + i), id: n.id, op: item.op });
        continue;
      }
      const bitOutput = ['OUT', 'PLS', 'PLF'].includes(item.op);
      const count = bitOutput ? 1 : item.op === 'BMOV' ? Number(item.args[1]) : target.startsWith('W') ? 2 : 1;
      const base = Number(target.replace(/^W?#/, ''));
      const addresses = bitOutput ? [target] : Array.from({ length: count * 8 }, (_, i) => '#' + String(base + Math.floor(i / 8) * 10 + i % 8).padStart(5, '0'));
      for (const address of addresses) {
        if (outputs.has(address)) result.push({ severity: 'error', networkId: n.id, message: `${address}: Ausgang mehrfach beschrieben (einschließlich Gruppen).` });
        outputs.set(address, n.id);
      }
    }
  }
  for (const write of registerWrites) if (timers.has(write.key)) result.push({ severity: 'error', networkId: write.id, message: `${write.key}: Schreibziel überschneidet sich mit einem Zeit-/Zählregister.` });
  const seenRegisters = new Map();
  for (const write of registerWrites) {
    const previous = seenRegisters.get(write.key);
    if (previous && (previous.op === 'BMOV' || write.op === 'BMOV')) result.push({ severity: 'error', networkId: write.id, message: `${write.key}: BMOV-Ziel wird mehrfach beschrieben (12.2.33).` });
    if (!previous || write.op === 'BMOV') seenRegisters.set(write.key, write);
  }
  return result;
}

function programStatistics(model) {
  const result = { steps: 0, twoStepInstructions: 0, unknownInstructions: 0, systemSteps: 0, userSteps: 0 };
  let part = 0, ended = false;
  for (const line of serialize(model).toString('latin1').split(/\r\n|\n|\r/)) {
    const text = line.trim(), marker = /^PART\s+([12])$/.exec(text);
    if (ended) break;
    if (marker) { part = Number(marker[1]); result.steps++; continue; }
    if (!part || !text) continue;
    if (text === 'END') { result.steps++; ended = true; continue; }
    const spec = reference.instructions[text.split(/\s/)[0]];
    if (!spec) { result.unknownInstructions++; continue; }
    result.steps += spec.steps; result[part === 1 ? 'systemSteps' : 'userSteps'] += spec.steps;
    if (spec.steps === 2) result.twoStepInstructions++;
  }
  return result;
}

module.exports = { ARITY, CONTACTS, OUTPUTS, hash, parse, serialize, networks, topology, instructions, compileExpression, checkInstruction, attachMetadata, metadataFor, validateMetadata, applyOperation, diagnostics, programStatistics };
