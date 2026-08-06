'use strict';

const assert = require('node:assert/strict');
const { analyzeJobGraph, buildProjectIndex, classifyLine, serializableIndex } = require('../src/project-index');
const { currentProjectUsages, indexedUsages, referenceSearchCommand } = require('../src/reference-command');
const { RefreshState } = require('../src/refresh-state');
const { unnamedSymbolGroups } = require('../src/unnamed-symbols');

const uri = { fsPath: 'MAIN.JBI' }; const position = { line: 1, character: 11 }; const locations = [{ uri, range: {} }];
assert.deepEqual(referenceSearchCommand(uri, position, locations), {
  title: '1 Verwendung(en)',
  command: 'editor.action.showReferences',
  arguments: [uri, position, locations]
});
const repeatedUsages = [{ key: 'B54', line: 1 }, { key: 'B54', line: 4 }];
assert.deepEqual(indexedUsages({ variableUsages: repeatedUsages, signalUsages: [{ key: 'IN#(1)', line: 2 }] }), [...repeatedUsages, { key: 'IN#(1)', line: 2 }]);
const indexedLocations = [{ path: 'C:\\Jobs\\MAIN.JBI', line: 1 }, { path: 'C:\\Jobs\\OTHER.JBI', line: 2 }];
const currentLocations = [{ path: 'c:/jobs/main.jbi', line: 9 }];
assert.deepEqual(currentProjectUsages(indexedLocations, currentLocations, 'C:/JOBS/MAIN.JBI'), [indexedLocations[1], currentLocations[0]]);

async function testRefreshState() {
  const state = new RefreshState(); let refreshes = 0;
  await state.ensureReady(async () => { refreshes++; });
  await state.ensureReady(async () => { refreshes++; });
  assert.equal(refreshes, 1, 'read-only queries must not refresh an initialized model');
  await state.refresh(async () => { refreshes++; });
  assert.equal(refreshes, 2, 'an explicit invalidation must refresh the model');
  let release;
  const blocked = state.refresh(() => new Promise(resolve => { release = resolve; }));
  const joined = state.ensureReady(async () => { refreshes++; });
  assert.strictEqual(joined, blocked, 'queries must join an in-flight refresh');
  await Promise.resolve();
  release(); await blocked;
}

assert.equal(classifyLine('SET I090 1').variables[0].access, 'write');
assert.equal(classifyLine('IFTHENEXP I090=1').variables[0].access, 'read');
assert.equal(classifyLine('INC I090').variables[0].access, 'readwrite');
assert.equal(classifyLine('DOUT OT#(1) ON').signals[0].access, 'write');
assert.equal(classifyLine('GETREG I001 MREG#(310)').signals[0].access, 'read');
assert.equal(classifyLine('SETREG MREG#(310) I001').signals[0].access, 'write');
assert.equal(classifyLine('MSG "I090 MREG#(310)"').variables.length, 0);
assert.equal(classifyLine("SET I090 1 ' I091").variables.length, 1);
assert.equal(classifyLine('WAIT IN#(I010)=ON').signals.length, 0);

const index = buildProjectIndex([
  { path: 'MAIN.JBI', text: '//NAME MAIN\nSET I090 1\nCALL JOB:SUB\nCALL JOB:MISSING\nDOUT OT#(1) ON\n' },
  { path: 'SUB.JBI', text: '//NAME SUB\nIFTHENEXP I090=1\nJUMP *DONE\n*DONE\nENDIF\n' }
]);
assert.equal(index.jobs.size, 2);
assert.equal(index.variables.get('I90').usages.length, 2);
assert.equal(index.signals.get('OT#(1)').usages[0].access, 'write');
assert.equal(index.missingJobs[0].target, 'MISSING');
assert.deepEqual(index.roots, ['MAIN']);
assert.equal(serializableIndex(index).variables[0].spellings[0], 'I090');

const unnamedIndex = buildProjectIndex([
  { path: 'MAIN.JBI', text: '//NAME MAIN\nSET I001 1\nSET D000 1\nSET P001 P002\nDOUT OT#(1) ON\nSETREG MREG#(2) I001\n' },
  { path: 'SUB.JBI', text: '//NAME SUB\nSET D000 2\nDIN B000 OT#(1)\n' }
]);
const unnamedGroups = unnamedSymbolGroups(unnamedIndex, {
  globalVariables: new Set(['I1']),
  jobVariables: new Map([['MAIN', new Set(['D0'])]]),
  signals: new Set(['MREG#(2)'])
});
assert.deepEqual(unnamedGroups.find(group => group.id === 'variables').entries.map(entry => entry.key), ['B0', 'D0']);
assert.deepEqual(unnamedGroups.find(group => group.id === 'variables').entries.find(entry => entry.key === 'D0').usages.map(usage => usage.job), ['SUB']);
assert.deepEqual(unnamedGroups.find(group => group.id === 'positions').entries.map(entry => entry.key), ['P1', 'P2']);
assert.deepEqual(unnamedGroups.find(group => group.id === 'signals').entries.map(entry => entry.key), ['OT#(1)']);
assert.deepEqual(unnamedGroups.find(group => group.id === 'mreg').entries, []);

const graph = analyzeJobGraph(index, ['MAIN']);
assert.equal(graph.callers.get('SUB')[0].source, 'MAIN');
assert.deepEqual(graph.unreachable, []);
const cyclic = buildProjectIndex([
  { path: 'A.JBI', text: '//NAME A\nCALL JOB:B\n' },
  { path: 'B.JBI', text: '//NAME B\nCALL JOB:A\n' },
  { path: 'ORPHAN.JBI', text: '//NAME ORPHAN\n' }
]);
const cyclicGraph = analyzeJobGraph(cyclic, ['ORPHAN']);
assert.deepEqual(cyclicGraph.cycles[0], ['A', 'B', 'A']);
assert.deepEqual(cyclicGraph.unreachable.sort(), ['A', 'B']);
testRefreshState().then(() => console.log('project-index tests passed')).catch(error => { console.error(error); process.exitCode = 1; });
