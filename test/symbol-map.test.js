'use strict';

const assert = require('node:assert/strict');
const { canonicalSignal, canonicalVariable, findSignalAt, findSignals, findVariableAt, findVariables, isVariable, jobNameFromText, resolveSymbols, standardVariableSpelling } = require('../src/symbol-map');

assert.equal(isVariable('I090'), true);
assert.equal(isVariable('$B[1]'), true);
assert.equal(isVariable('LPX001'), true);
assert.equal(isVariable('MOVJ'), false);
assert.equal(canonicalVariable('-i090'), 'I90');
assert.equal(standardVariableSpelling('D0'), 'D000');
assert.equal(standardVariableSpelling('D0090'), 'D090');
assert.equal(standardVariableSpelling('P00001'), 'P00001');
assert.equal(jobNameFromText('/JOB\n//NAME HANDLING\n', 'OTHER.JBI'), 'HANDLING');

const variables = findVariables('SET I090 $B[1] "I091" \' P001');
assert.deepEqual(variables.map(item => item.variable), ['I90', '$B[1]']);
assert.equal(findVariableAt('SET LPX001 1', 6).variable, 'LPX1');
assert.equal(canonicalSignal('in#(004)'), 'IN#(4)');
assert.equal(canonicalSignal('IOM#(310)'), 'MREG#(310)');
assert.deepEqual(findSignals('DOUT OT#(1) ON \' IN#(4)').map(item => item.signal), ['OT#(1)']);
assert.equal(findSignalAt('WAIT IN#(004)=ON', 10).signal, 'IN#(4)');

const mapping = {
  globals: { I090: { name: 'teileZaehler', description: 'Teile' }, B001: 'status' },
  signals: { 'IN#(004)': 'autoStart' },
  jobs: { HANDLING: { LI001: 'schleifenIndex', I090: 'lokalerZaehler' } }
};
const resolved = resolveSymbols(mapping, '//NAME HANDLING', 'OTHER.JBI');
assert.equal(resolved.symbols.get('I90').name, 'lokalerZaehler');
assert.equal(resolved.symbols.get('LI1').scope, 'job:HANDLING');
assert.equal(resolved.signals.get('IN#(4)').name, 'autoStart');
assert.equal(resolved.errors.length, 0);

const duplicates = resolveSymbols({ globals: { I001: 'wert', D001: 'wert' } }, '', 'TEST.JBI');
assert.equal(duplicates.errors.length, 1);
console.log('symbol-map tests passed');
