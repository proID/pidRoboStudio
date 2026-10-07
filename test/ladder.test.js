'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const l = require('../src/ladder');
const reference = require('../src/ladder-reference');
const { dimensions, drawNetwork } = require('../frontend/ladder-drawing');
const { LadderDocument, sidecarPath, isLadderDirty } = require('../src/ladder-document');
const { LadderTransfer } = require('../src/ladder-transfer');
const { StudioService } = require('../src/studio-service');
const header = '/CIOPRG YBS\r\n//NAME STANDARD\r\n//ATTR SC\r\n//CIOAP GENERAL\r\n//$M\r\n0,0,0\r\n//KEY 0\r\nPART 1\r\nSTR #80011\r\nOUT #70025\r\nPART 2\r\n';
const footer = 'END\r\n//ALARM1\r\nAlarm \x82\xa0\r\n\r\n//MESSAGE1\r\nVendor notes\r\n';
const sample = body => Buffer.from(header + body.replace(/\n/g, '\r\n') + '\r\n' + footer, 'latin1');
const model = body => l.attachMetadata(l.parse(sample(body)));
const user = m => l.networks(m).filter(n => n.part === 2);
const edit = (m, type, extra = {}) => l.applyOperation(m, { type, networkId: user(m)[0].id, ...extra });

test('CIOPRG roundtrip retains every byte, legacy text, EOL and trailing empty lines', () => {
  for (const bytes of [sample('STR #20010\nOUT #70000'), Buffer.from(sample('STR #20010\nOUT #70000').toString('latin1').replace(/\r\n/g, '\n'), 'latin1')]) {
    assert.deepEqual(l.serialize(l.parse(bytes)), bytes);
  }
});
test('parse nested branches and preserve precedence through graphical insertion and deletion', () => {
  const m = model('STR #20010\nAND #20011\nSTR-NOT #20012\nAND #20013\nOR-STR\nOUT #70000');
  const n = user(m)[0]; assert.equal(n.graph.input.kind, 'parallel');
  assert.equal(n.graph.input.children[0].kind, 'series');
  assert.equal(n.graph.input.children[1].children[0].op, 'STR-NOT');
  const added = edit(m, 'insertContact', { index: 0, connection: 'parallel', address: '#20014' });
  assert.match(user(added)[0].raw, /^STR #20010\r\nOR #20014\r\nAND #20011/);
  const removed = edit(added, 'deleteContact', { index: 1 });
  const interpret = (items, values) => {
    let acc; const stack = [];
    for (const i of items) {
      const value = i.op.endsWith('-NOT') ? !values[i.args[0]] : values[i.args[0]];
      if (i.op.startsWith('STR')) { if (acc !== undefined) stack.push(acc); acc = value; }
      else if (i.op === 'AND-STR') acc = stack.pop() && acc;
      else if (i.op === 'OR-STR') acc = stack.pop() || acc;
      else if (i.op.startsWith('AND')) acc = acc && value;
      else if (i.op.startsWith('OR')) acc = acc || value;
      else if (i.op === 'OUT') return acc;
    }
  };
  for (let bits = 0; bits < 16; bits++) {
    const v = Object.fromEntries(Array.from({ length: 4 }, (_, i) => ['#2001' + i, !!(bits & (1 << i))]));
    assert.equal(interpret(user(removed)[0].instructions, v), (v['#20010'] && v['#20011']) || (!v['#20012'] && v['#20013']));
  }
  assert.throws(() => edit(model('STR #20010\nOUT #70000'), 'deleteContact', { index: 0 }), /letzte Kontakt/);
});
test('timer, counter, arithmetic and group transfer have distinct graph semantics', () => {
  const m = model('STR #20010\nSTR #20011\nCNT M010,3\nOR #20012\nOUT #70000\nSTR #20013\nTMR M011,100\nOUT #70001\nGSTR #15030\nGOUT #05030\nSTR #20014\nMOV M499,#40240\nSTR #20015\nBMOV M010,5,M100');
  const ns = user(m); assert.equal(ns.length, 5); assert.ok(ns.every(n => !n.error));
  assert.equal(ns[0].graph.input.children[0].op, 'CNT');
  assert.deepEqual(ns[0].graph.input.children[0].children.map(n => n.args[0]), ['#20010', '#20011']);
  assert.equal(ns[1].graph.input.op, 'TMR'); assert.equal(ns[2].graph.input.kind, 'group');
  assert.equal(ns[3].graph.output.op, 'MOV'); assert.equal(ns[4].graph.output.op, 'BMOV');
});

test('consecutive parallel paths share bus width without changing source or crossing series/function boundaries', () => {
  for (const count of [2, 3, 8]) {
    const body = Array.from({ length: count }, (_, i) => `${i ? 'OR' : 'STR'} #7021${i}`).concat('OUT #70220').join('\n');
    const m = model(body), n = user(m)[0], before = JSON.stringify(n.graph);
    assert.deepEqual(dimensions(n.graph.input), { w: 220, h: 132 * count }, 'more OR paths add rows, not nested bus columns');
    assert.equal(JSON.stringify(n.graph), before);
    assert.deepEqual(l.serialize(m), sample(body));
    const edited = edit(m, 'operands', { index: count - 1, value: '#70310' });
    assert.equal(user(edited)[0].instructions[count - 1].args[0], '#70310');
    assert.deepEqual(user(edited)[0].instructions.slice(0, -2), n.instructions.slice(0, -2), 'editing the last branch retains preceding instruction identities');
  }
  const stacked = user(model('STR #70210\nOR #70211\nSTR #70212\nOR #70213\nOR-STR\nOUT #70220'))[0];
  assert.deepEqual(dimensions(stacked.graph.input), { w: 220, h: 528 }, 'both sides of OR-STR join the same buses');
  const mixed = user(model('STR #70210\nSTR #70211\nOR #70212\nAND-STR\nOR #70213\nOUT #70220'))[0];
  assert.deepEqual(dimensions(mixed.graph.input), { w: 440, h: 396 }, 'AND keeps the inner parallel group scoped to its series path');
  const timer = user(model('STR #70210\nOR #70211\nTMR M010,1\nOR #70212\nOUT #70220'))[0];
  assert.deepEqual(dimensions(timer.graph.input), { w: 464, h: 396 }, 'timer input branches remain before the timer');
});

test('network entrance paths connect to the left rail while branches after a contact stay gated', () => {
  // Record actual SVG output without a browser so wiring regressions are covered.
  function render(body) {
    const m = model(body), n = user(m)[0], selections = [], original = global.document;
    const create = tag => ({ tag, attrs: {}, children: [], setAttribute(key, value) { this.attrs[key] = value; }, append(...children) { this.children.push(...children); } });
    const canvas = { scrollLeft: 0, contains: () => false, replaceChildren() {}, append(drawing) { this.drawing = drawing; } };
    try {
      global.document = { activeElement: null, createElementNS: (_, tag) => create(tag) };
      drawNetwork(n, canvas, 1, { zoom: 1, signals: {}, selectedId: n.id, select: (_, index) => selections.push(index) });
    } finally {
      if (original === undefined) delete global.document; else global.document = original;
    }
    assert.deepEqual(l.serialize(m), sample(body));
    return { nodes: canvas.drawing.children, selections };
  }
  const starts = nodes => nodes.filter(n => n.tag === 'line' && n.attrs.class === 'wire' && n.attrs.x1 === 25 && n.attrs.y1 === n.attrs.y2);
  const example = render('STR-NOT #70310\nOR #70311\nAND-NOT #70312\nSTR #70313\nAND #70312\nOR-STR\nOUT #70400');
  assert.deepEqual(starts(example.nodes).map(n => [n.attrs.x2, n.attrs.y1]), [[38, 82], [38, 214], [38, 346]], 'all three paths start directly at the rail');
  const contacts = example.nodes.filter(n => n.tag === 'g' && [0, 1, 3].includes(n.attrs['data-index']));
  assert.equal(new Set(contacts.map(n => n.children[0].attrs.x)).size, 1, 'first contacts align regardless of grouping depth');
  for (const contact of contacts) contact.onclick();
  assert.deepEqual(example.selections, [0, 1, 3], 'selection retains the original instruction indices');
  assert.ok(!example.nodes.some(n => n.tag === 'line' && n.attrs.class === 'wire' && n.attrs.x1 === n.attrs.x2 && n.attrs.x1 < 124), 'no extra entrance bus before the contacts');

  const gated = render('STR #70310\nSTR #70311\nOR #70312\nAND-STR\nOUT #70400');
  assert.deepEqual(starts(gated.nodes).map(n => n.attrs.y1), [82], 'the lower path must not bypass its preceding contact');
  assert.ok(gated.nodes.some(n => n.tag === 'line' && n.attrs.x1 === 234 && n.attrs.x2 === 234 && n.attrs.y1 === 82 && n.attrs.y2 === 214));
  const counter = render('STR #70310\nOR #70311\nSTR #70312\nCNT M010,3\nOUT #70400');
  assert.deepEqual(starts(counter.nodes).map(n => n.attrs.y1), [82, 214, 346], 'count branches and the independent reset input share the real power rail');
  assert.equal(counter.nodes.filter(n => n.tag === 'line' && n.attrs.class === 'rail' && n.attrs.x1 === 25).length, 1, 'only one left power rail');
});

test('manual instruction families preserve source bytes and distinguish timed logic from terminal blocks', () => {
  const examples = [
    'STR #70010\nMLTMR M010,100\nOUT #70100',
    'STR #70010\nTMR M011,M100\nOUT #70101',
    'STR #70010\nSTR #70011\nCNT M012,3\nOUT #70102',
    'GSTR #20010\nGOUT #00010',
    ...['PLS', 'PLF'].map(op => `STR #70010\n${op} #70103`),
    ...['ADD', 'SUB', 'MUL', 'DIV', 'MOD'].map(op => `STR #70010\n${op} M000,M001,M100`),
    ...['BIN', 'BCD', 'MOV', 'WNOT'].map(op => `STR #70010\n${op} M000,M100`),
    ...['WAND', 'WOR', 'WXOR'].map(op => `STR #70010\n${op} W#20010,255,M100`),
    ...['SHL', 'SHR', 'ROL', 'ROR'].map(op => `STR #70010\n${op} M000,1,M100`),
    'STR #70010\nBMOV M100,5,M150', 'STR #70010\nCMP M100,0', 'STR #70010\nWNOT 255,M100'
  ];
  for (const body of examples) {
    const m = model(body), n = user(m)[0];
    assert.equal(n.error, undefined, body); assert.deepEqual(l.serialize(m), sample(body));
    assert.ok(n.instructions.every(item => reference.instructions[item.op]?.operands.length === item.args.length));
    if (['PLS', 'PLF', 'CMP', 'MOV'].includes(n.graph.output.op)) assert.equal(n.graph.output.kind, 'output');
  }
});

test('MLTMR uses milliseconds, editable timer registers remain exclusive, and undo snapshots retain it', async t => {
  const f = await fixture(t), id = user(f.doc.model)[0].id;
  const change = f.doc.edit({ type: 'function', networkId: id, op: 'MLTMR', value: 'M012,100' }, 0);
  assert.equal(user(f.doc.model)[0].graph.input.op, 'MLTMR');
  assert.equal(reference.instructions.MLTMR.timeBaseMs, 1); assert.equal(reference.instructions.TMR.timeBaseMs, 100);
  f.doc.restore(change.before); assert.doesNotMatch(user(f.doc.model)[0].raw, /MLTMR/);
  f.doc.restore(change.after); await f.doc.save(); await f.doc.revert();
  assert.match(user(f.doc.model)[0].raw, /MLTMR M012,100/);
  for (const body of ['STR #70010\nMLTMR M560,1\nOUT #70100', 'STR #70010\nMLTMR M001,65536\nOUT #70100']) assert.ok(user(model(body))[0].error);
  const overlap = model('STR #70010\nMLTMR M010,100\nOUT #70100\nSTR #70011\nTMR M010,1\nOUT #70101');
  assert.ok(l.diagnostics(overlap).some(d => d.severity === 'error' && /mehrfach/.test(d.message)));
});

test('block presentation assigns source, preset and destination roles from chapter 12', () => {
  assert.deepEqual(reference.blockRows({ op: 'TMR', args: ['M010', '100'] }), { above: [{ label: 'S', value: '100' }], below: [{ label: 'D', value: 'M010' }] });
  assert.deepEqual(reference.blockRows({ op: 'ADD', args: ['M000', '1', 'M100'] }), { above: [{ label: 'S1', value: 'M000' }, { label: 'S2', value: '1' }], below: [{ label: 'D', value: 'M100' }] });
  assert.deepEqual(reference.blockRows({ op: 'CMP', args: ['M000', 'M100'] }).below, [{ label: 'S2', value: 'M100' }], 'CMP has no destination register');
  assert.equal(reference.instructions.CNT.page, 134); assert.equal(reference.instructions.MLTMR.page, 157);
  const n = user(model('STR #70010\nOR #70011\nSTR #70012\nCNT M010,3\nOUT #70100'))[0];
  assert.equal(dimensions(n.graph.input).h, 3 * 132, 'counter reserves separate rows for the parallel count circuit and reset');
});

test('cross references include word bits, odd BMOV bytes, MUL high word and arithmetic flags', () => {
  const uses = (op, args, access) => reference.accesses({ op, args }).filter(use => use.access === access).map(use => use.address);
  assert.deepEqual(uses('BMOV', ['M10', '5', 'M100'], 'read'), ['M010', 'M011', 'M012']);
  assert.deepEqual(uses('BMOV', ['#20010', '3', '#30010'], 'write'), Array.from({ length: 24 }, (_, i) => '#' + (30010 + Math.floor(i / 8) * 10 + i % 8)));
  assert.ok(uses('MOV', ['W#20010', 'M100'], 'read').includes('#20027'));
  assert.deepEqual(uses('MUL', ['M000', 'M001', 'M100'], 'write'), ['M100', 'M101', '#51400', '#51401', '#51402']);
  assert.deepEqual(uses('CMP', ['M100', 'M101'], 'write'), ['#51400', '#51401', '#51402']);
  assert.equal(reference.accesses({ op: 'CMP', args: ['M100', 'M101'] }).find(use => use.address === 'M101').access, 'read');
  assert.ok(!uses('WNOT', ['255', 'M100'], 'read').length);
});

test('resource accounting uses instruction steps and excludes alarm text and file headers', () => {
  const m = model('STR #70010\nMLTMR M010,100\nOUT #70100\nSTR #70011\nADD M000,1,M100');
  assert.deepEqual(l.programStatistics(m), { steps: 12, twoStepInstructions: 2, unknownInstructions: 0, systemSteps: 2, userSteps: 7 });
  const unknown = model('STR #70010\nFUTURE M000\nOUT #70100');
  assert.equal(l.programStatistics(unknown).unknownInstructions, 1);
  const large = model(Array.from({ length: 751 }, (_, i) => `STR #70010\nOUT #${30010 + Math.floor(i / 8) * 10 + i % 8}`).join('\n'));
  assert.ok(l.diagnostics(large).some(d => d.severity === 'warning' && /1500/.test(d.message)));
});

test('manual address hints keep controller parameters separate from unknown live state', () => {
  assert.match(reference.addressInfo('M10').detail, /S4C835 Bit 10/);
  assert.match(reference.addressInfo('M559').detail, /S4C869 Bit 15/);
  assert.equal(reference.addressInfo('M600').writable, false);
  assert.match(reference.addressInfo('#70010').detail, /0 löschen, 1 halten/);
  assert.match(reference.addressInfo('#10010').detail, /S2C235/);
  assert.match(reference.addressInfo('#51400').category, /Carry/);
  assert.equal(reference.addressInfo('#40044').name, 'EXTERNAL START');
  assert.equal(reference.addressInfo('#40044').page, 43);
  assert.match(reference.instructionHelp({ op: 'CNT' }), /S2C488/);
  assert.match(reference.addressInfo('#99990').category, /Außerhalb/);
});

test('block writes respect destination boundaries and protect overlaps without banning repeated arithmetic destinations', () => {
  assert.throws(() => l.checkInstruction({ op: 'MUL', args: ['1', '2', 'M599'] }), /Zielregister/);
  assert.throws(() => l.checkInstruction({ op: 'BMOV', args: ['M999', '3', 'M100'] }), /Registerbereich/);
  const overlap = model('STR #70010\nBMOV M100,5,M150\nSTR #70011\nMOV 2,M152');
  assert.ok(l.diagnostics(overlap).some(d => /M152.*BMOV/.test(d.message)));
  const repeated = model('STR #70010\nMOV 1,M150\nSTR #70011\nADD M150,1,M150');
  assert.ok(!l.diagnostics(repeated).some(d => d.severity === 'error'));
  assert.ok(l.diagnostics(model('STR #70010\nDIV M000,0,M150')).some(d => /Divisor 0/.test(d.message)));
});
test('operand editing changes only the chosen instruction bytes', () => {
  const m = model('  STR  #20010\n\tAND-NOT #20011\nOUT #70000');
  const edited = edit(m, 'operands', { index: 1, value: '#20012' });
  assert.deepEqual(l.serialize(edited), Buffer.from(l.serialize(m).toString('latin1').replace('#20011', '#20012'), 'latin1'));
  assert.match(user(edit(edited, 'toggle', { index: 1 }))[0].raw, /AND #20012/);
});
test('system logic and unsupported networks cannot be edited, but accept separate notes', () => {
  const m = model('STR #20010\nFUTURE M020\nOUT #70000'), system = l.networks(m)[0];
  assert.ok(user(m)[0].error);
  for (const type of ['deleteNetwork', 'move', 'toggle', 'operands']) assert.throws(() => l.applyOperation(m, { type, networkId: system.id, index: 0, value: '#20010', direction: 1 }), /Systemlogik/);
  assert.throws(() => edit(m, 'operands', { index: 0, value: '#20011' }), /nur gelesen/);
  const commented = edit(m, 'notes', { title: 'Später', comment: 'Original bewahren' });
  assert.deepEqual(l.serialize(commented), l.serialize(m));
});
test('invalid structures and malformed operands are rejected', () => {
  for (const source of ['STR #20018\nOUT #70000', 'STR #20010\nAND-STR\nOUT #70000', 'STR #20010\nSTR #20011\nOUT #70000', 'GSTR #20010\nOUT #70000', 'STR #20010\nTMR M560,10\nOUT #70000', 'STR #20010\nMOV 4,#20010', 'STR #20010\nBMOV M999,4,M001']) assert.ok(user(model(source))[0].error, source);
  for (const text of ['/CIOPRG YBS\nPART 2\nEND\n', '/CIOPRG YBS\nPART 1\nPART 2\n', 'PART 1\nPART 2\nEND\n']) assert.ok(l.parse(Buffer.from(text)).diagnostics.length);
});
test('output overlap across system/user/groups and timer reuse produce diagnostics', () => {
  const m = model('GSTR #20020\nGOUT #70020\nSTR #20010\nTMR M001,10\nOUT #70000\nSTR #20011\nTMR M001,20\nOUT #70001');
  assert.ok(l.diagnostics(m).some(d => /#70025.*mehrfach/.test(d.message)));
  assert.ok(l.diagnostics(m).some(d => /M1.*mehrfach/.test(d.message)));
});
test('network IDs retain notes through insertion, moves, edits and reload', () => {
  let m = model('STR #20010\nOUT #70000\nSTR #20011\nOUT #70001');
  const id = user(m)[0].id;
  m = edit(m, 'notes', { title: 'Freigabe', comment: 'Förderband\n日本語' });
  m = edit(m, 'new', { input: '#20012', output: '#70002' });
  m = l.applyOperation(m, { type: 'move', networkId: id, direction: 1 });
  m = l.applyOperation(m, { type: 'operands', networkId: id, index: 0, value: '#20013' });
  const reloaded = l.attachMetadata(l.parse(l.serialize(m)), l.metadataFor(m));
  assert.equal(user(reloaded)[1].id, id); assert.equal(user(reloaded)[1].title, 'Freigabe');
  assert.equal(reloaded.orphans.length, 0); assert.equal(user(reloaded)[1].comment, 'Förderband\n日本語');
});
test('external changes retain only unambiguous notes and expose orphans without reassignment', () => {
  let m = model('STR #20010\nOUT #70000\nSTR #20011\nOUT #70001');
  m = edit(m, 'notes', { title: 'Important', comment: 'Do not lose' });
  const metadata = l.metadataFor(m);
  const external = l.serialize(m).toString('latin1').replace('#20010', '#20012');
  const reloaded = l.attachMetadata(l.parse(Buffer.from(external, 'latin1')), metadata);
  assert.equal(user(reloaded)[0].title, undefined); assert.equal(reloaded.orphans[0].title, 'Important');
  assert.ok(l.metadataFor(reloaded).unassigned.some(n => n.title === 'Important'));
  const reopened = l.attachMetadata(l.parse(l.serialize(reloaded)), l.metadataFor(reloaded));
  assert.equal(user(reopened)[0].title, ''); assert.equal(reopened.orphans[0].title, 'Important');
  assert.throws(() => l.validateMetadata({ ...metadata, version: 2 }));
  assert.throws(() => l.validateMetadata({ ...metadata, signals: { '../bad': { title: '', comment: '' } } }));
});
test('repeated identical networks do not silently inherit notes after external changes', () => {
  const m = model('STR #20010\nOUT #70000\nSTR #20010\nOUT #70000');
  const noted = edit(m, 'notes', { title: 'First duplicate', comment: '' });
  const bytes = Buffer.concat([l.serialize(noted), Buffer.from('external\r\n')]);
  const reopened = l.attachMetadata(l.parse(bytes), l.metadataFor(noted));
  assert.ok(user(reopened).every(n => !n.title)); assert.ok(reopened.orphans.some(n => n.title));
});

async function fixture(t, body = 'STR #20010\nOUT #70000') {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'pid-ladder-')); const file = path.join(root, 'CIOPRG.LST');
  await fs.writeFile(file, sample(body)); const doc = await LadderDocument.open({ fsPath: file });
  t.after(async () => { doc.dispose(); await fs.rm(root, { recursive: true, force: true }); });
  return { doc, file, root, commentFile: sidecarPath(file) };
}

async function transferFixture(t) {
  const f = await fixture(t), remote = new Map([['CIOPRG.LST', f.doc.original]]), calls = [], prompts = [], diffs = [];
  let accepted = true, started = 0, onConfirm;
  const device = { id: 'r1', host: '127.0.0.1', port: 10041, readOnly: false };
  let target = { key: 'r1', connected: true, label: 'Robot 1', device, files: {
    service: () => new StudioService({ device, root: f.root, storage: path.join(f.root, '.transfers'), dirty: file => isLadderDirty(file) }),
    run: async (_, fn) => fn({ list: async () => [...remote.keys()], download: async name => { calls.push('read'); if (!remote.get(name)) throw new Error('Timeout'); return remote.get(name); }, upload: async (name, bytes) => { calls.push('write'); remote.set(name, bytes); } }, new AbortController().signal)
  } };
  const transfer = new LadderTransfer({ document: f.doc, target: () => target, dirty: () => false,
    confirm: async (...args) => { prompts.push(args); await onConfirm?.(); return accepted; }, showDiff: async (...args) => diffs.push(args) });
  t.after(() => transfer.dispose());
  return { ...f, transfer, remote, calls, prompts, diffs, device, online: { start() { started++; } }, started: () => started,
    accept: value => accepted = value, onConfirm: fn => onConfirm = fn, setTarget: value => target = value, getTarget: () => target };
}

test('Ladder Online compares once per start, permits a confirmed mismatch and retains its warning', async t => {
  const f = await transferFixture(t);
  await f.transfer.perform(() => f.transfer.startOnline(f.online));
  assert.equal(f.started(), 1); assert.equal(f.calls.length, 1); assert.equal(f.prompts.length, 0);
  assert.equal(f.transfer.view().comparison.status, 'equal');
  f.remote.set('CIOPRG.LST', sample('STR #20011\nOUT #70000'));
  await f.transfer.perform(() => f.transfer.startOnline(f.online));
  assert.equal(f.started(), 2); assert.equal(f.calls.length, 2); assert.equal(f.transfer.view().comparison.status, 'changed');
  assert.equal(f.prompts.at(-1)[2], 'Trotzdem online');
  f.accept(false); await f.transfer.perform(() => f.transfer.startOnline(f.online));
  assert.equal(f.started(), 2); assert.equal(f.calls.length, 3); assert.ok(!f.calls.includes('write'));
});

test('Ladder Online refuses a failed comparison, unsaved source, external edits and stale robot approval', async t => {
  const f = await transferFixture(t);
  f.remote.set('CIOPRG.LST', undefined);
  await assert.rejects(f.transfer.perform(() => f.transfer.startOnline(f.online)));
  assert.equal(f.transfer.view().comparison.status, 'error'); assert.equal(f.started(), 0);
  f.doc.edit({ type: 'notes', networkId: user(f.doc.model)[0].id, title: 'Dirty', comment: '' }, f.doc.revision);
  await assert.rejects(f.transfer.perform(() => f.transfer.startOnline(f.online)), /speichern/);
  await f.doc.save(); f.remote.set('CIOPRG.LST', sample('STR #20011\nOUT #70000'));
  f.onConfirm(() => f.setTarget({ ...f.getTarget(), key: 'r2' }));
  await assert.rejects(f.transfer.perform(() => f.transfer.startOnline(f.online)), /zuordnung/i);
  assert.equal(f.started(), 0); assert.equal(f.transfer.view().comparison, undefined);
  await fs.writeFile(f.file, sample('STR #20012\nOUT #70000'));
  await assert.rejects(f.transfer.perform(() => f.transfer.startOnline(f.online)), /außerhalb/);
});

test('Ladder sends only its opened LST with backup, confirmation, preflight and readback', async t => {
  const f = await transferFixture(t), before = sample('STR #20011\nOUT #70000');
  f.remote.set('CIOPRG.LST', before); f.accept(false);
  await f.transfer.perform(() => f.transfer.upload()); assert.ok(!f.calls.includes('write'));
  assert.deepEqual(await fs.readFile(f.diffs[0][0]), before);
  f.accept(true); await f.transfer.perform(() => f.transfer.upload());
  assert.deepEqual(f.remote.get('CIOPRG.LST'), f.doc.original); assert.equal(f.calls.filter(c => c === 'write').length, 1);
  assert.equal(f.calls.at(-1), 'read'); assert.equal(f.transfer.view().comparison.status, 'equal');
  f.device.readOnly = true;
  await assert.rejects(f.transfer.perform(() => f.transfer.upload()), /schreibgeschützt/);
});

test('Ladder rejects a changed controller snapshot after send approval without writing', async t => {
  const f = await transferFixture(t); f.remote.set('CIOPRG.LST', sample('STR #20011\nOUT #70000'));
  f.onConfirm(() => f.remote.set('CIOPRG.LST', sample('STR #20012\nOUT #70000')));
  await assert.rejects(f.transfer.perform(() => f.transfer.upload()), /Roboterstand/);
  assert.ok(!f.calls.includes('write')); assert.equal(f.transfer.view().comparison, undefined);
});

test('Ladder loading verifies the snapshot, backs up source and preserves comments on read-only devices', async t => {
  const f = await transferFixture(t), original = f.doc.original;
  f.doc.edit({ type: 'notes', networkId: user(f.doc.model)[0].id, title: 'Local comment', comment: 'Keep' }, f.doc.revision);
  await f.doc.save(); const comments = await fs.readFile(f.commentFile);
  const next = sample('STR #20011\nOUT #70000'); f.remote.set('CIOPRG.LST', next); f.device.readOnly = true;
  await f.transfer.perform(() => f.transfer.download());
  assert.deepEqual(await fs.readFile(f.file), next); assert.deepEqual(await fs.readFile(f.commentFile), comments);
  assert.ok(!f.doc.dirty); assert.equal(f.transfer.view().comparison.status, 'equal');
  const history = await new StudioService({ device: f.device, storage: path.join(f.root, '.transfers') }).history();
  const saved = history.find(report => report.kind === 'download').files[0];
  assert.deepEqual(await fs.readFile(saved.backup), original);
});

test('Ladder loading rejects invalid programs, cancellation and changed controller snapshots', async t => {
  const f = await transferFixture(t), original = f.doc.original;
  f.remote.set('CIOPRG.LST', Buffer.from('broken'));
  await assert.rejects(f.transfer.perform(() => f.transfer.download()), /Ladder-Prüfung/);
  f.remote.set('CIOPRG.LST', sample('STR #20011\nOUT #70000')); f.accept(false);
  await f.transfer.perform(() => f.transfer.download()); assert.deepEqual(await fs.readFile(f.file), original);
  f.accept(true); f.onConfirm(() => f.remote.set('CIOPRG.LST', sample('STR #20012\nOUT #70000')));
  await assert.rejects(f.transfer.perform(() => f.transfer.download()), /Online-Stand/);
  assert.deepEqual(await fs.readFile(f.file), original);
});

test('Ladder editor routes Online through comparison, binds transfer requests and rejects untrusted sends', async t => {
  const f = await transferFixture(t), messages = [], subscriptions = []; let receive, dispose;
  const disposable = { dispose() {} };
  const vscode = { EventEmitter: class { event = () => disposable; dispose() {} },
    Uri: { file: file => ({ fsPath: file }), joinPath: (_, name) => ({ toString: () => name }) },
    workspace: { textDocuments: [], isTrusted: true },
    commands: { registerCommand: () => disposable, executeCommand: async () => {} },
    window: { registerCustomEditorProvider: () => disposable, showWarningMessage: async (_, __, action) => action } };
  const provider = require('../src/ladder-editor').registerLadderEditor({ subscriptions, extensionUri: {} }, vscode, { target: () => f.getTarget() });
  const panel = { webview: { asWebviewUri: u => u, cspSource: 'test', postMessage: m => messages.push(m), onDidReceiveMessage: fn => { receive = fn; return disposable; } }, onDidDispose(fn) { dispose = fn; } };
  await provider.resolveCustomEditor(f.doc, panel); t.after(() => dispose());
  f.remote.set('CIOPRG.LST', sample('STR #20011\nOUT #70000'));
  await receive({ action: 'onlineStart', requestId: 20 });
  assert.equal(messages.at(-1).requestId, 20); assert.ok(messages.at(-1).state.online.enabled);
  assert.equal(messages.at(-1).state.transfer.comparison.status, 'changed');
  await receive({ action: 'ladderDownload', requestId: 21 });
  assert.equal(messages.at(-1).requestId, 21); assert.ok(!messages.at(-1).state.online.enabled);
  assert.deepEqual(f.doc.original, f.remote.get('CIOPRG.LST'));
  vscode.workspace.isTrusted = false;
  await receive({ action: 'ladderUpload', requestId: 22 });
  assert.equal(messages.at(-1).requestId, 22); assert.match(messages.at(-1).message, /vertrauenswürdigen/);
  assert.ok(!f.calls.includes('write'));
});
test('comment-only save preserves source bytes and mtime, writes JSON, backup and reloads', async t => {
  const f = await fixture(t), before = await fs.stat(f.file), bytes = await fs.readFile(f.file);
  f.doc.edit({ type: 'notes', networkId: user(f.doc.model)[0].id, title: 'Freigabe', comment: 'Separat gespeichert' }, 0);
  assert.ok(isLadderDirty(f.file)); const backup = await f.doc.save();
  assert.equal((await fs.stat(f.file)).mtimeMs, before.mtimeMs); assert.deepEqual(await fs.readFile(f.file), bytes);
  assert.deepEqual(await fs.readFile(path.join(backup, 'source.bin')), bytes);
  assert.ok(!f.doc.dirty); assert.ok(!isLadderDirty(f.file));
  await f.doc.revert(); assert.equal(user(f.doc.model)[0].title, 'Freigabe');
  const { localFiles } = require('../src/studio-project'); assert.deepEqual([...(await localFiles(f.root)).keys()], ['CIOPRG.LST']);
});
test('logic save preserves header, system and trailer and updates note fingerprint', async t => {
  const f = await fixture(t);
  f.doc.edit({ type: 'operands', networkId: user(f.doc.model)[0].id, index: 0, value: '#20011' }, 0);
  await f.doc.save(); assert.deepEqual(await fs.readFile(f.file), sample('STR #20011\nOUT #70000'));
  const meta = JSON.parse(await fs.readFile(f.commentFile)); assert.equal(meta.sourceHash, l.hash(await fs.readFile(f.file)));
});

test('edits during an in-flight save remain dirty and are persisted by the next save', async t => {
  const f = await fixture(t), id = user(f.doc.model)[0].id;
  f.doc.edit({ type: 'notes', networkId: id, title: 'Before save', comment: '' }, f.doc.revision);
  const saving = f.doc.save();
  try {
    assert.equal(f.doc.saving, true);
    f.doc.edit({ type: 'notes', networkId: id, title: 'Typed during save', comment: 'Keep this input' }, f.doc.revision);
    f.doc.edit({ type: 'operands', networkId: id, index: 0, value: '#20011' }, f.doc.revision);
  } finally { await saving; }
  assert.deepEqual(await fs.readFile(f.file), sample('STR #20010\nOUT #70000'));
  const saved = JSON.parse(await fs.readFile(f.commentFile));
  assert.equal(saved.networks.find(n => n.id === id).title, 'Before save');
  assert.equal(user(f.doc.model)[0].title, 'Typed during save');
  assert.ok(f.doc.dirty); assert.ok(isLadderDirty(f.file));
  await f.doc.save();
  assert.deepEqual(await fs.readFile(f.file), sample('STR #20011\nOUT #70000'));
  assert.ok(!f.doc.dirty); assert.ok(!isLadderDirty(f.file));
  await f.doc.revert();
  assert.equal(user(f.doc.model)[0].title, 'Typed during save');
  assert.equal(user(f.doc.model)[0].comment, 'Keep this input');
});
test('external source/sidecar changes and dirty text editors block saves without losing content', async t => {
  for (const target of ['source', 'comments', 'dirty']) {
    const f = await fixture(t); f.doc.edit({ type: 'toggle', networkId: user(f.doc.model)[0].id, index: 0 }, 0);
    if (target === 'source') await fs.appendFile(f.file, 'External');
    if (target === 'comments') await fs.writeFile(f.commentFile, '{}');
    const before = await fs.readFile(f.file);
    await assert.rejects(f.doc.save({ dirty: () => target === 'dirty' }), /geändert|ungespeichert/);
    assert.deepEqual(await fs.readFile(f.file), before); assert.ok(f.doc.dirty);
    if (target === 'comments') assert.equal(await fs.readFile(f.commentFile, 'utf8'), '{}');
  }
});
test('save cancellation and validation failures leave both files untouched', async t => {
  const f = await fixture(t); const original = await fs.readFile(f.file);
  f.doc.edit({ type: 'operands', networkId: user(f.doc.model)[0].id, index: 1, value: '#70025' }, 0);
  await assert.rejects(f.doc.save(), /mehrfach/); assert.deepEqual(await fs.readFile(f.file), original);
  await f.doc.revert(); await assert.rejects(f.doc.save({ cancelled: () => true }), /abgebrochen/);
  await assert.rejects(fs.stat(f.commentFile), { code: 'ENOENT' });
});
test('undo/redo snapshots, stale view rejection and hot-exit backup keep unsaved edits', async t => {
  const f = await fixture(t);
  const change = f.doc.edit({ type: 'notes', networkId: user(f.doc.model)[0].id, title: 'Unsaved', comment: 'Keep' }, 0);
  assert.throws(() => f.doc.edit({ type: 'deleteNetwork' }, 0), /aktuell/);
  f.doc.restore(change.before); assert.ok(!f.doc.dirty);
  f.doc.restore(change.after); assert.ok(f.doc.dirty);
  const backup = path.join(f.root, 'recovery.json'); await f.doc.backup(backup);
  const restored = await LadderDocument.open({ fsPath: f.file }, backup); t.after(() => restored.dispose());
  assert.ok(restored.dirty); assert.equal(user(restored.model)[0].title, 'Unsaved');
  await restored.save(); assert.ok(!restored.dirty);
});
test('malformed or unsupported sidecars fail visibly instead of being overwritten', async t => {
  const f = await fixture(t); await fs.writeFile(f.commentFile, '{broken');
  await assert.rejects(LadderDocument.open({ fsPath: f.file }));
  assert.equal(await fs.readFile(f.commentFile, 'utf8'), '{broken');
});
test('transfer preflight rejects malformed ladder files and flags controller validation limits', () => {
  const { preflight } = require('../src/transfer-preflight');
  assert.throws(() => preflight('CIOPRG.LST', Buffer.from('broken')), /Ladder-Prüfung/);
  assert.match(preflight('CIOPRG.LST', sample('STR #20010\nOUT #70000')).summary, /ersetzt keine/);
});
test('inserts timer/counter blocks, replaces outputs and creates group networks', () => {
  let m = model('STR #20010\nOUT #70000');
  m = edit(m, 'function', { op: 'TMR', value: 'M010,25' }); assert.equal(user(m)[0].graph.input.op, 'TMR');
  m = edit(m, 'function', { op: 'CNT', value: 'M011,10', reset: '#20011' }); assert.equal(user(m)[0].graph.input.children[1].args[0], '#20011');
  m = edit(m, 'output', { op: 'MOV', value: '12,M100' }); assert.equal(user(m)[0].graph.output.op, 'MOV');
  m = edit(m, 'new', { group: true, input: '#15030', output: '#05030' }); assert.equal(user(m)[1].graph.output.op, 'GOUT');
  assert.deepEqual(l.diagnostics(m), []);
  assert.ok(user(model('GSTR #15030\nAND #20010\nOUT #70000'))[0].error);
  assert.match(user(model('STR #20010\nSTR #20011\nTMR M020,10\nAND-STR\nOUT #70000'))[0].error, /nur Listenansicht/);
});
test('custom editor delegates dirty history to the host and refuses untrusted edits', async t => {
  const f = await fixture(t), subscriptions = [], events = [], messages = [], commands = new Map();
  let receive;
  const disposable = { dispose() {} };
  const vscode = {
    EventEmitter: class { event = () => disposable; fire(event) { events.push(event); } dispose() {} },
    Uri: { joinPath: (_, name) => ({ toString: () => name }) },
    workspace: { textDocuments: [], isTrusted: true },
    commands: { registerCommand(name, fn) { commands.set(name, fn); return disposable; }, async executeCommand() {} },
    window: { registerCustomEditorProvider: () => disposable }
  };
  const provider = require('../src/ladder-editor').registerLadderEditor({ subscriptions, extensionUri: {} }, vscode);
  const panel = { webview: { asWebviewUri: u => u, cspSource: 'test', postMessage: message => messages.push(message), onDidReceiveMessage: fn => { receive = fn; return disposable; } }, onDidDispose() {} };
  await provider.resolveCustomEditor(f.doc, panel);
  const op = { type: 'notes', networkId: user(f.doc.model)[0].id, title: 'Native history', comment: '' };
  await receive({ action: 'edit', operation: op, revision: 0, requestId: 7 });
  assert.equal(events.length, 1); assert.equal(messages.at(-1).requestId, 7); assert.ok(f.doc.dirty);
  events[0].undo(); assert.ok(!f.doc.dirty); events[0].redo(); assert.ok(f.doc.dirty);
  await provider.saveCustomDocument(f.doc, { isCancellationRequested: false }); assert.ok(!f.doc.dirty);
  vscode.workspace.isTrusted = false;
  await receive({ action: 'edit', operation: op, revision: f.doc.revision, requestId: 8 });
  assert.match(messages.at(-1).message, /vertrauenswürdigen/); assert.equal(events.length, 1);
  assert.equal(messages.at(-1).requestId, 8); assert.ok(commands.has('inform.ladder.open'));
});
test('byte/word/block destinations overlap coils and timer registers are exclusive', () => {
  for (const sink of ['MOV 12,#70020', 'MOV 12,W#70010', 'BMOV #20010,2,#70010']) {
    const m = model('STR #20010\n' + sink); assert.ok(l.diagnostics(m).some(d => /#70025/.test(d.message)), sink);
  }
  const m = model('STR #20010\nTMR M101,10\nOUT #70000\nSTR #20011\nBMOV M010,4,M100');
  assert.ok(l.diagnostics(m).some(d => /M101.*Zeit-/.test(d.message)));
});
test('failed second-file commit rolls back source and retains original comments and backup', async t => {
  const f = await fixture(t); await f.doc.save(); const original = await fs.readFile(f.file), comments = await fs.readFile(f.commentFile);
  f.doc.edit({ type: 'toggle', networkId: user(f.doc.model)[0].id, index: 0 }, 0);
  const rename = fs.rename;
  t.mock.method(fs, 'rename', async (from, to) => { if (to === f.commentFile) throw new Error('Injected sidecar failure'); return rename(from, to); });
  await assert.rejects(f.doc.save(), /Injected/);
  assert.deepEqual(await fs.readFile(f.file), original); assert.deepEqual(await fs.readFile(f.commentFile), comments); assert.ok(f.doc.dirty);
});
test('Save As writes an independent pair and refuses occupied sidecars', async t => {
  const f = await fixture(t), destination = path.join(f.root, 'COPY.LST'), original = await fs.readFile(f.file);
  f.doc.edit({ type: 'notes', networkId: user(f.doc.model)[0].id, title: 'Copy', comment: 'Pair' }, 0);
  await f.doc.saveAs(destination); assert.deepEqual(await fs.readFile(destination), original);
  assert.ok(JSON.parse(await fs.readFile(sidecarPath(destination))).networks.some(n => n.title === 'Copy'));
  assert.deepEqual(await fs.readFile(f.file), original); assert.ok(f.doc.dirty);
  await assert.rejects(f.doc.saveAs(destination), /existiert/);
  const occupied = path.join(f.root, 'OCCUPIED.LST'); await fs.writeFile(sidecarPath(occupied), 'owned');
  await assert.rejects(f.doc.saveAs(occupied), /existiert/); await assert.rejects(fs.stat(occupied), { code: 'ENOENT' });
});


test('sequential I/O numbers follow eight-bit channels, with separate GP and specific blocks', () => {
  for (const [address, expected] of [['#00010', 'IN#0001'], ['#00017', 'IN#0008'], ['#00020', 'IN#0009'], ['#05127', 'IN#4096'], ['#10011', 'OUT#0002'], ['#15127', 'OUT#4096'], ['#40044', 'SIN#029'], ['#42567', 'SIN#2048'], ['#50010', 'SOUT#001'], ['#55127', 'SOUT#4096']]) {
    assert.equal(reference.sequentialIO(address), expected);
    assert.equal(reference.addressInfo(address).jobAddress, expected);
  }
  for (const address of ['#00000', '#00018', '#05130', '#42570', 'W#10010', '#20010', '#27010', '#30010', '#37010', '#70010', 'M010']) assert.equal(reference.sequentialIO(address), undefined, address);
  assert.equal(reference.signalName('#40040'), 'TEACH MODE SELECT');
  assert.equal(reference.signalName('#40041'), 'PLAY MODE SELECT');
  assert.equal(reference.signalName('#40056'), 'PROHIBIT PP OPERATION');
  assert.equal(reference.signalName('#40051'), '1 CYCLE SELECT');
  assert.equal(reference.signalName('#50054'), 'PLAY MODE SET');
  assert.equal(reference.signalName('#40044'), 'EXTERNAL START');
  assert.equal(reference.signalName('#10011'), 'OUT#0002');
  assert.equal(reference.signalName('#51400'), 'Carry · Übertrag');
  assert.equal(reference.signalName('#40044', { '#40044': { title: 'Anlagenstart' } }), 'Anlagenstart');
  assert.equal(reference.signalName('#40044', { '#40044': { title: '  ', comment: 'Keep fallback' } }), 'EXTERNAL START');
  assert.equal(reference.signalName('#70010'), '');
});

test('drawing shows manual names, sequential numbers, custom overrides and full operand tooltips without changing source', () => {
  const original = global.document;
  const create = tag => ({ tag, attrs: {}, children: [], setAttribute(key, value) { this.attrs[key] = value; }, append(...children) { this.children.push(...children); } });
  const render = (body, signals = {}) => {
    const m = model(body), n = user(m)[0];
    const canvas = { scrollLeft: 0, contains: () => false, replaceChildren() {}, append(drawing) { this.drawing = drawing; } };
    drawNetwork(n, canvas, 1, { zoom: 1, signals, select() {} });
    assert.deepEqual(l.serialize(m), sample(body));
    return canvas.drawing.children;
  };
  try {
    global.document = { activeElement: null, createElementNS: (_, tag) => create(tag) };
    const nodes = render('STR #10011\nOUT #40044');
    const labels = nodes.filter(n => n.tag === 'text').map(n => n.textContent);
    assert.ok(labels.includes('#10011')); assert.ok(labels.includes('OUT#0002'));
    assert.ok(labels.includes('#40044')); assert.ok(labels.includes('SIN#029')); assert.ok(labels.includes('EXTERNAL START'));
    const gp = render('STR #20014\nOUT #00014');
    const gpNumber = gp.find(n => n.tag === 'text' && n.textContent === 'IN#0005');
    const gpLogical = gp.find(n => n.tag === 'text' && n.textContent === '#00014');
    assert.ok(gpNumber.attrs.y < gpLogical.attrs.y, 'sequential number is above the logical address');
    assert.equal(gp.filter(n => n.tag === 'text' && n.textContent === 'IN#0005').length, 1, 'number is not repeated as a name below the coil');
    const namedGP = render('STR #20014\nOUT #00014', { '#00014': { title: 'Freigabe Band' } });
    assert.ok(namedGP.find(n => n.tag === 'text' && n.textContent === 'Freigabe Band').attrs.y > gpLogical.attrs.y, 'signal name is below the coil');
    assert.ok(namedGP.find(n => n.tag === 'text' && n.textContent === 'IN#0005').attrs.y < gpLogical.attrs.y);
    const custom = render('STR #10011\nOUT #40044', { '#40044': { title: 'Anlagenstart', comment: 'Vom Bedienpult' } });
    assert.ok(custom.some(n => n.tag === 'text' && n.textContent === 'Anlagenstart'));
    const title = custom.find(n => n.tag === 'g' && n.attrs['data-index'] === 1).children.find(n => n.tag === 'title').textContent;
    assert.match(title, /Anlagenstart/); assert.match(title, /Handbuch: EXTERNAL START/); assert.match(title, /Vom Bedienpult/);
    const pulse = render('STR #10011\nPLS #40044');
    assert.match(pulse.find(n => n.tag === 'g' && n.attrs['data-index'] === 1).children.find(n => n.tag === 'title').textContent, /EXTERNAL START/);
  } finally {
    if (original === undefined) delete global.document; else global.document = original;
  }
});


test('INFORM names map sequential GP/external signals and registers without assigning group names to bits', () => {
  const { logicalSignal } = require('../src/ladder-symbols');
  for (let n = 1; n <= 4096; n++) {
    assert.equal(reference.sequentialIO(logicalSignal('IN#(' + n + ')')), 'IN#' + String(n).padStart(4, '0'));
    assert.equal(reference.sequentialIO(logicalSignal('OT#(' + n + ')')), 'OUT#' + String(n).padStart(4, '0'));
  }
  assert.equal(logicalSignal('IN#(17)'), '#00030');
  assert.equal(logicalSignal('EXIN#(17)'), '#20030');
  assert.equal(logicalSignal('EXOUT#(1024)'), '#31287');
  assert.equal(logicalSignal('MREG#(10)'), 'M010');
  for (const key of ['IN#(0)', 'IN#(4097)', 'EXIN#(1025)', 'MREG#(1000)', 'IG#(1)', 'OG#(1)', 'IGU#(1)']) assert.equal(logicalSignal(key), undefined, key);
});

test('Ladder reads scoped INFORM names, preserves source/metadata and refreshes aliases without becoming dirty', async t => {
  const f = await fixture(t), folder = path.join(f.root, 'robot'), nested = path.join(folder, 'LST');
  await fs.mkdir(nested, { recursive: true });
  const file = path.join(nested, 'CIOPRG.LST'), symbols = path.join(folder, '.inform-symbols.json');
  const bytes = sample('STR #00030\nOUT #10014'); await fs.writeFile(file, bytes);
  const data = { signals: { 'in#(0017)': { name: 'Start Band', description: 'Vom Bedienpult' }, 'OT#(5)': 'Band läuft', 'EXIN#(1)': 'Sensor', 'MREG#(10)': 'Wartezeit', 'IG#(1)': 'Byte group' } };
  await fs.writeFile(symbols, '\uFEFF' + JSON.stringify(data));
  const doc = await LadderDocument.open({ fsPath: file }, undefined, folder); t.after(() => doc.dispose());
  assert.equal(doc.view().displaySignals['#00030'].title, 'Start Band');
  assert.equal(doc.view().displaySignals['#10014'].title, 'Band läuft');
  assert.equal(doc.view().displaySignals['#20010'].title, 'Sensor');
  assert.equal(doc.view().displaySignals.M010.title, 'Wartezeit');
  assert.equal(doc.view().displaySignals['#00010'], undefined, 'group names do not label a single relay');
  assert.equal(doc.view().displaySignals['#00030'].comment, 'Vom Bedienpult');
  assert.deepEqual(doc.model.signals, {}); assert.ok(!doc.dirty);
  const before = await fs.readFile(symbols);
  doc.edit({ type: 'signal', address: '#00030', title: 'Eigener Name', comment: '' }, doc.revision);
  assert.equal(doc.view().displaySignals['#00030'].title, 'Eigener Name');
  await doc.save();
  assert.deepEqual(await fs.readFile(file), bytes); assert.deepEqual(await fs.readFile(symbols), before);
  const metadata = JSON.parse(await fs.readFile(sidecarPath(file), 'utf8'));
  assert.deepEqual(Object.keys(metadata.signals), ['#00030'], 'imported names are never persisted as local overrides');
  data.signals['OT#(5)'] = 'Neuer Ausgangsname'; await fs.writeFile(symbols, JSON.stringify(data)); await doc.reloadSymbols();
  assert.equal(doc.view().displaySignals['#10014'].title, 'Neuer Ausgangsname'); assert.ok(!doc.dirty);
  await fs.writeFile(symbols, '{broken'); await doc.reloadSymbols();
  assert.equal(doc.view().displaySignals['#10014'], undefined); assert.match(doc.view().diagnostics.at(-1).message, /inform-symbols/); assert.ok(doc.view().structureValid); assert.ok(!doc.dirty);
  await fs.unlink(symbols); await fs.writeFile(path.join(f.root, '.inform-symbols.json'), JSON.stringify(data)); await doc.reloadSymbols();
  assert.equal(doc.view().symbolFile, undefined, 'a robot never borrows names from above its data root');
});

test('Ladder host resolves the workspace name file and republishes changed and deleted symbols', async t => {
  const f = await fixture(t), messages = [], callbacks = {}; let receive;
  const disposable = { dispose() {} };
  const vscode = {
    EventEmitter: class { event = () => disposable; dispose() {} },
    Uri: { joinPath: (_, name) => ({ toString: () => name }) },
    workspace: { textDocuments: [], isTrusted: true, getWorkspaceFolder: () => ({ uri: { fsPath: f.root } }), createFileSystemWatcher: () => ({ ...disposable, onDidCreate(fn) { callbacks.create = fn; return disposable; }, onDidChange(fn) { callbacks.change = fn; return disposable; }, onDidDelete(fn) { callbacks.delete = fn; return disposable; } }) },
    commands: { registerCommand: () => disposable }, window: { registerCustomEditorProvider: () => disposable }
  };
  const provider = require('../src/ladder-editor').registerLadderEditor({ subscriptions: [], extensionUri: {} }, vscode);
  const nested = path.join(f.root, 'LST'); await fs.mkdir(nested); const file = path.join(nested, 'CIOPRG.LST'); await fs.writeFile(file, sample('STR #00030\nOUT #10014'));
  const uri = { scheme: 'file', fsPath: file, toString: () => file }, symbols = path.join(f.root, '.inform-symbols.json');
  const doc = await provider.openCustomDocument(uri, {}); t.after(() => doc.dispose());
  const panel = { webview: { asWebviewUri: u => u, cspSource: 'test', postMessage: m => messages.push(m), onDidReceiveMessage: fn => { receive = fn; return disposable; } }, onDidDispose() {} };
  await provider.resolveCustomEditor(doc, panel); await receive({ action: 'ready' });
  await fs.writeFile(symbols, JSON.stringify({ signals: { 'IN#(17)': 'Start Band' } })); await callbacks.create();
  assert.equal(messages.at(-1).state.displaySignals['#00030'].title, 'Start Band');
  await fs.writeFile(symbols, JSON.stringify({ signals: { 'IN#(17)': 'Start Anlage' } })); await callbacks.change();
  assert.equal(messages.at(-1).state.displaySignals['#00030'].title, 'Start Anlage');
  await fs.unlink(symbols); await callbacks.delete(); assert.equal(messages.at(-1).state.displaySignals['#00030'], undefined);
  assert.ok(!doc.dirty);
});
