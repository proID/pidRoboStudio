'use strict';

const assert = require('node:assert/strict');
const { decodeColumn, importParsedFiles, parseNameFile, splitColumns } = require('../src/name-file-import');

assert.deepEqual(splitColumns('A,"B,C",,D'), ['A', '"B,C"', '', 'D']);
assert.equal(decodeColumn('"B,C"'), 'B,C');
assert.equal(decodeColumn('"A""B"'), 'A"B');

const io = parseNameFile('IONAME.DAT', ['/IONAME', '//IN', 'Start,Stop,,Auto', ',,,,', '//OUT', 'Lamp,,,Ready'].join('\n'));
assert.deepEqual(io.entries.map(entry => entry.sourceVariable), ['IN#(1)', 'IN#(2)', 'IN#(4)', 'OT#(1)', 'OT#(4)']);
const quotedIo = parseNameFile('IONAME.DAT', ['/IONAME', '//IN', '"Start, Auto",,,'].join('\n'));
assert.equal(quotedIo.entries[0].name, 'Start, Auto');

const tm = parseNameFile('TMNAME.DAT', ['//TMNAME', '///TM', ',', 'CycleTimer,', '///TF', 'Done,'].join('\n'));
assert.deepEqual(tm.entries.map(entry => entry.sourceVariable), ['TM001', 'TF000']);

const iom = parseNameFile('IOMNAME.DAT', ['/IOMMAME', '//NAME', 'Reserve', 'Torque S', '', 'Force L'].join('\n'));
assert.deepEqual(iom.entries.map(entry => entry.sourceVariable), ['MREG#(1)', 'MREG#(3)']);

const fl = parseNameFile('FLNAME.DAT', ['//FLNAME', '', 'CycleActive', '', 'ErrorActive'].join('\n'));
assert.deepEqual(fl.entries.map(entry => entry.sourceVariable), ['FL001', 'FL003']);

const imported = importParsedFiles({ globals: {}, signals: {}, jobs: {} }, [io, tm, iom, fl], { overwrite: false, preferredSpellings: new Map([['TM1', 'TM001']]) });
assert.equal(imported.data.globals.TM001.name, 'CycleTimer');
assert.equal(imported.data.signals['IN#(1)'].name, 'Start');
assert.equal(imported.data.signals['MREG#(1)'].name, 'Torque S');
assert.equal(imported.data.globals.FL001.name, 'CycleActive');
assert.equal(imported.variableCount, 4);
assert.equal(imported.signalCount, 7);
console.log('Yaskawa name-file tests passed');
