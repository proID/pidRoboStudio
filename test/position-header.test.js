'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { completePositionHeader, positionData, referencedPositions } = require('../src/position-header');
const { positionHeaderOnSave } = require('../src/position-header-save');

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

test('repairs C/P counts without removing unreferenced records', () => {
  const original = job([...pulse, 'C00000=1,2,3,4,5,6', ...rect, record], ['NOP']);
  assert.ok(completePositionHeader(original).text.includes('///NPOS 1,0,0,1,0,0'));
});

test('creates POS before ARGINFO and retains other NPOS family counts', () => {
  const original = job().replace('//POS\r\n///NPOS 0,0,0,0,0,0\r\n', '//ARGINFO\r\n///ARGTYPE B,,,,,,,\r\n');
  const result = completePositionHeader(original, [job([...rect, record])]);
  assert.ok(result.text.indexOf('//POS') < result.text.indexOf('//ARGINFO'));
  const counts = job([...rect, record]).replace('///NPOS 0,0,0,0,0,0', '///NPOS 0,2,3,0,4,5');
  assert.ok(completePositionHeader(counts).text.includes('///NPOS 0,2,3,1,4,5'));
});

test('malformed counts and duplicate positions are not rewritten', () => {
  for (const original of [job([...rect, record, record]), job([...rect, record]).replace('///NPOS 0,0,0,0,0,0', '///NPOS invalid')]) {
    const result = completePositionHeader(original);
    assert.equal(result.text, original);
    assert.deepEqual(result.unresolved, ['P30']);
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

test('save uses live source text and only sources in the current device folder', async () => {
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
  assert.ok((await positionHeaderOnSave(vscode, document, job(), scope)).includes(record));
  assert.deepEqual(warnings, []);
  vscode.workspace.getConfiguration = () => ({ get: () => false });
  assert.equal(await positionHeaderOnSave(vscode, document, job(), scope), job());
});
