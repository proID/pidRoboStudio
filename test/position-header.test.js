'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { completePositionHeader, positionData, referencedPositions } = require('../src/position-header');
const { generatePositionHeader } = require('../src/position-header-command');
const { onlinePositionSource } = require('../src/position-header-online');

const rect = ['///USER 2', '///TOOL 1', '///POSTYPE USER', '///RECTAN', '///RCONF 0,0,0,0,0,0,0,0'];
const pulse = ['///TOOL 2', '///POSTYPE PULSE', '///PULSE'];
const record = 'P00030=400.000,0.000,280.000,180.0000,0.0000,-90.0000';
function job(points = [], body = ['MOVL P030 V=50.0'], eol = '\r\n') {
  return ['/JOB', '//NAME TEST', '//POS', '///NPOS 0,0,0,0,0,0', ...points, '//INST', '///ATTR SC,RW', '///GROUP1 RB1', 'NOP', ...body, 'END', ''].join(eol);
}

test('creates a missing header with source tool, user frame, configuration and exact values', () => {
  const original = job().replace('//POS\r\n///NPOS 0,0,0,0,0,0\r\n', '');
  const result = completePositionHeader(original, [job([...rect, record])]);
  assert.deepEqual(result.added, ['P30']);
  assert.ok(result.text.includes(['//POS', '///NPOS 0,0,0,1,0,0', ...rect, record, '//INST'].join('\r\n')));
  assert.equal(result.text.slice(result.text.indexOf('//INST')), original.slice(original.indexOf('//INST')));
  assert.equal(completePositionHeader(result.text).text, result.text);
});

test('preserves mixed contexts, unused points, ARGINFO, instructions, EOL and final newline', () => {
  const original = job([...pulse, 'P00000=1,2,3,4,5,6', ...rect, record], ['MOVJ P000 VJ=10', 'MOVL P031 V=50'], '\n')
    .replace('//INST', '//ARGINFO\n///ARGTYPE B,,,,,,,\n///COMMENT\nMode\n\n//INST');
  const source = job([...rect, '///TOOL 2', 'P00031=1.000,2.000,3.000,4.0000,5.0000,6.0000']);
  const result = completePositionHeader(original, [source]);
  assert.ok(result.text.includes('///NPOS 0,0,0,3,0,0\n'));
  assert.ok(result.text.includes([...pulse, 'P00000=1,2,3,4,5,6', ...rect, record].join('\n')));
  assert.equal(result.text.slice(result.text.indexOf('//ARGINFO')), original.slice(original.indexOf('//ARGINFO')));
  assert.equal(result.text.includes('\r'), false);
  assert.equal(completePositionHeader(result.text).text, result.text);
  assert.equal(positionData(result.text).records.at(-1).context.TOOL, '///TOOL 2');
});

test('complete headers stay byte-identical even with stale counts or unreferenced records', () => {
  const original = job([...pulse, 'C00000=1,2,3,4,5,6', ...rect, record], ['NOP']);
  assert.equal(completePositionHeader(original).text, original);
});

test('creates POS before ARGINFO and retains other NPOS family counts', () => {
  const original = job().replace('//POS\r\n///NPOS 0,0,0,0,0,0\r\n', '//ARGINFO\r\n///ARGTYPE B,,,,,,,\r\n');
  const result = completePositionHeader(original, [job([...rect, record])]);
  assert.ok(result.text.indexOf('//POS') < result.text.indexOf('//ARGINFO'));
  const counts = job([...rect, record], ['MOVL P031 V=50']).replace('///NPOS 0,0,0,0,0,0', '///NPOS 0,2,3,1,4,5');
  assert.ok(completePositionHeader(counts, [job([...rect, record.replace('P00030', 'P00031')])]).text.includes('///NPOS 0,2,3,2,4,5'));
});

test('malformed counts and duplicate positions are not rewritten', () => {
  for (const original of [job([...rect, record, record]), job([...rect, record]).replace('///NPOS 0,0,0,0,0,0', '///NPOS invalid')]) {
    const result = completePositionHeader(original);
    assert.equal(result.text, original);
    assert.deepEqual(result.unresolved, []);
  }
});

test('ignores comments, disabled commands, strings, job names and indirect positions', () => {
  assert.deepEqual(referencedPositions(job([], ["' P050", 'MSG "P051"', 'COMM MOVJ P052 VJ=10', 'CALL JOB:P053', 'MOVJ P[I000] VJ=10', 'SET LP001 P030', 'SETE P031 (1) 0'])), ['P30', 'P31']);
});

test('does not borrow taught C points or invent missing P values', () => {
  for (const body of ['MOVJ C00000 VJ=10', 'MOVL P030 V=50', 'MOVL P099 V=50']) {
    const original = job([], [body]);
    const result = completePositionHeader(original, [job([...pulse, 'C00000=1,2,3,4,5,6'])]);
    assert.equal(result.text, original);
    assert.equal(result.unresolved.length, 1);
  }
});

test('does not import a point from a different control group', () => {
  const original = job();
  const result = completePositionHeader(original, [job([...rect, record]).replace('///GROUP1 RB1', '///GROUP1 RB2')]);
  assert.equal(result.text, original);
  assert.deepEqual(result.unresolved, ['P30']);
});

test('conflicting coordinates/tool/frame/configuration block inference, matching copies do not', () => {
  const source = job([...rect, record]);
  for (const replacement of [['400.000', '401.000'], ['///TOOL 1', '///TOOL 2'], ['///USER 2', '///USER 3'], ['///RCONF 0', '///RCONF 1']]) {
    const original = job();
    const result = completePositionHeader(original, [source, source.replace(...replacement)]);
    assert.deepEqual(result.unresolved, ['P30']);
    assert.equal(result.text, original);
  }
  assert.deepEqual(completePositionHeader(job(), [source, source]).added, ['P30']);
});

test('rejects incomplete source context and preserves existing local values over project values', () => {
  const original = job();
  assert.equal(completePositionHeader(original, [job([record])]).text, original);
  const local = job([...rect, record]);
  const result = completePositionHeader(local, [job([...rect, record.replace('400.000', '999.000')])]);
  assert.ok(result.text.includes(record));
  assert.deepEqual(result.added, []);
});

test('explicit generation uses live source text and only sources in the current device folder', async () => {
  const path = require('node:path');
  const root = path.resolve('test-robot');
  const uri = file => ({ scheme: 'file', fsPath: file, toString: () => file });
  const target = uri(path.join(root, 'MAIN.JBI')), source = uri(path.join(root, 'SOURCE.JBI'));
  const warnings = [];
  const document = { uri: target, languageId: 'yaskawa-inform' };
  const vscode = { workspace: {
    textDocuments: [{ uri: source, getText: () => job([...rect, record]) }],
    getConfiguration: () => ({ get: (_, fallback) => fallback }),
    getWorkspaceFolder: () => undefined,
    fs: { readFile: () => { throw new Error('must use live source'); } }
  }, window: { showWarningMessage: message => warnings.push(message) } };
  const scope = { sourceFolder: () => ({ uri: uri(root) }), findJobFiles: async () => [target, source, uri(path.resolve('other-robot', 'OTHER.JBI'))] };
  assert.ok((await generatePositionHeader(vscode, document, job(), scope)).includes(record));
  assert.deepEqual(warnings, []);
  vscode.workspace.getConfiguration = () => ({ get: () => false });
  assert.ok((await generatePositionHeader(vscode, document, job(), scope)).includes(record));
});

test('online P040 reproduces screenshot units, tool, user and configuration', () => {
  const sample = { quality: 'good', value: { type: 18, tool: 1, user: 1, figure: 0, extended: 0, axes: [400000, 296000, 140000, 1800000, 0, -900000, 0, 0] } };
  const source = onlinePositionSource('P40', sample);
  assert.ok(source.includes('P00040=400.000,296.000,140.000,180.0000,0.0000,-90.0000'));
  assert.ok(source.includes('///USER 1\r\n///TOOL 1\r\n///POSTYPE USER\r\n///RECTAN'));
  assert.ok(source.includes('///RCONF ' + Array(24).fill(0).join(',')));
  const original = job([], ['MOVL P040 V=50']);
  const historic = job([...rect, record.replace('P00030', 'P00040')]);
  const result = completePositionHeader(original, [historic], [source]);
  assert.deepEqual(result.unresolved, []);
  assert.deepEqual(result.added, ['P40']);
  assert.ok(result.text.includes('296.000,140.000'));
  const existing = job([...rect, record.replace('P00030', 'P00040')], ['MOVL P040 V=50']);
  assert.ok(completePositionHeader(existing, [], [source]).text.includes(record.replace('P00030', 'P00040')));
});

test('unsupported online metadata, unknown samples and nonzero extra axes are not exported', () => {
  const value = { type: 18, tool: 1, user: 1, figure: 0, extended: 0, axes: [1, 2, 3, 4, 5, 6, 0, 0] };
  for (const patch of [{ type: 20 }, { figure: 64 }, { extended: 1 }, { tool: undefined }, { user: 0 }, { axes: [1, 2, 3, 4, 5, 6, 7, 0] }]) {
    assert.equal(onlinePositionSource('P40', { quality: 'good', value: { ...value, ...patch } }), undefined);
  }
  assert.equal(onlinePositionSource('P40', { quality: 'unknown', value }), undefined);
  assert.equal(onlinePositionSource('BP40', { quality: 'good', value }), undefined);
  for (const [figure, expected] of [[1, '0,0,1'], [2, '0,1,0'], [4, '1,0,0'], [8, '0,0,0,1'], [16, '0,0,0,0,1'], [32, '0,0,0,0,0,1']]) {
    assert.ok(onlinePositionSource('P40', { quality: 'good', value: { ...value, figure } }).includes('///RCONF ' + expected + ',0'));
  }
  const source = onlinePositionSource('P0', { quality: 'good', value: { ...value, type: 0, axes: [1, -2, 3, 4, 5, 6, 0, 0] } });
  assert.ok(source.includes('///POSTYPE PULSE\r\n///PULSE\r\nP00000=1,-2,3,4,5,6'));
});

test('explicit generation resolves online-only points without a JBI point record', async () => {
  const path = require('node:path'), root = path.resolve('online-robot');
  const uri = { scheme: 'file', fsPath: path.join(root, 'MAIN.JBI'), toString: () => 'main' };
  const warnings = [];
  const vscode = { workspace: { textDocuments: [], getConfiguration: () => ({ get: (_, fallback) => fallback }) }, window: { showWarningMessage: message => warnings.push(message) } };
  const scope = { sourceFolder: () => ({ uri: { fsPath: root } }), findJobFiles: async () => [] };
  const text = job([], ['MOVL P040 V=50']);
  const values = { P40: { quality: 'good', value: { type: 18, tool: 1, user: 1, figure: 0, extended: 0, axes: [400000, 296000, 140000, 1800000, 0, -900000, 0, 0] } } };
  const output = await generatePositionHeader(vscode, { uri, languageId: 'yaskawa-inform' }, text, scope, values);
  assert.ok(output.includes('P00040=400.000,296.000,140.000'));
  assert.deepEqual(warnings, []);
  let requested;
  const provided = await generatePositionHeader(vscode, { uri, languageId: 'yaskawa-inform' }, text, scope, async keys => { requested = keys; return values; });
  assert.deepEqual(requested, ['P40']);
  assert.equal(provided, output);
  const otherGroup = text.replace('///GROUP1 RB1', '///GROUP1 RB2');
  assert.equal(await generatePositionHeader(vscode, { uri, languageId: 'yaskawa-inform' }, otherGroup, scope, values), otherGroup);
});

test('complete repeated ten-point header is never reordered, compacted or repaired', () => {
  const ids = [40, 31, 32, 33, 34, 41, 43, 44, 45, 42];
  const context = ['///TOOL 1', '///POSTYPE TOOL', '///RECTAN', '///RCONF ' + Array(24).fill(0).join(',')];
  const records = ids.flatMap((id, i) => [...context, `P${String(id).padStart(5, '0')}=${400 + i}.000,296.000,140.000,180.0000,0.0000,-90.0000`]);
  const original = job(records, ids.map(id => `SETE P${id}(1) D100`)).replace('//INST', '//ARGINFO\r\n///ARGTYPE B,,,,,,,\r\n///COMMENT\r\nLine\r\n \r\n//INST');
  const result = completePositionHeader(original);
  assert.equal(result.text, original);
  assert.deepEqual(result.added, []);
  for (const header of context) assert.equal(result.text.split(header).length - 1, 10, header);
  assert.deepEqual(positionData(result.text).records.map(record => record.line).sort(), positionData(original).records.map(record => record.line).sort());
  assert.equal(result.text.slice(result.text.indexOf('//ARGINFO')), original.slice(original.indexOf('//ARGINFO')));
  assert.equal(completePositionHeader(result.text).text, result.text);
});

test('only a missing point is appended, preserving existing order, repeated context and values', () => {
  const original = job([...rect, record.replace('P00030', 'P00040'), ...rect, record], ['SET P040 P030', 'MOVL P031 V=50']);
  const source = job([...rect, record.replace('P00030', 'P00031')]);
  const result = completePositionHeader(original, [source]);
  assert.deepEqual(result.added, ['P31']);
  assert.deepEqual(positionData(result.text).records.map(record => record.id), ['P40', 'P30', 'P31']);
  const preserved = original.slice(0, original.indexOf('//INST')).replace('///NPOS 0,0,0,0,0,0', '///NPOS 0,0,0,3,0,0');
  assert.ok(result.text.startsWith(preserved));
  assert.equal(result.text.slice(result.text.indexOf('//INST')), original.slice(original.indexOf('//INST')));
  assert.equal(completePositionHeader(result.text).text, result.text);
});

test('complete job generation does not read positions, inspect other files or show warnings', async () => {
  const text = job([...rect, record]);
  const fail = () => { throw new Error('complete header must not perform reads'); };
  const vscode = { workspace: { getConfiguration: () => ({ get: (_, fallback) => fallback }) }, window: { showWarningMessage: fail } };
  assert.equal(await generatePositionHeader(vscode, { uri: { scheme: 'file' }, languageId: 'yaskawa-inform' }, text, { sourceFolder: fail }, fail), text);
});

test('new points share a context and are sorted; tool and frame changes are emitted only when needed', () => {
  const source = job([...pulse, 'P00000=1,2,3,4,5,6', ...rect, 'P00031=1,2,3,4,5,6', 'P00032=2,3,4,5,6,7', '///TOOL 2', 'P00040=3,4,5,6,7,8']);
  const result = completePositionHeader(job([], ['MOVL P040 V=50', 'SET P032 P031', 'MOVJ P000 VJ=10']), [source]);
  assert.deepEqual(positionData(result.text).records.map(record => record.id), ['P0','P31','P32','P40']);
  assert.equal(result.text.split('///POSTYPE USER').length - 1, 1);
  assert.equal(result.text.split('///RECTAN').length - 1, 1);
  assert.equal(result.text.split('///RCONF').length - 1, 1);
  assert.ok(result.text.includes('P00032=2,3,4,5,6,7\r\n///TOOL 2\r\nP00040='));
  assert.equal(completePositionHeader(result.text).text, result.text);
});

test('unrecognised position metadata is preserved and trailing context is respected for additions', () => {
  const original = job([...rect, record, '///FRAME BASE', '///TOOL 7']);
  const result = completePositionHeader(original.replace('MOVL P030', 'MOVL P031'), [job([...rect, record.replace('P00030', 'P00031')])]);
  assert.ok(result.text.includes(record + '\r\n///FRAME BASE\r\n///TOOL 7\r\n///TOOL 1\r\nP00031='));
});
