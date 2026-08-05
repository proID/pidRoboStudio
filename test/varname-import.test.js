'use strict';

const assert = require('node:assert/strict');
const { decodeVarname, importVarname, parseVarname } = require('../src/varname-import');

const sample = [
  '//VARNAME',
  '///SHARE 2000,2000,2000,2000,2000,10000,10000,10000',
  '///B',
  '0090 1,0,STEP_INIT',
  '0091 1,0,Name, with comma',
  '0092 1,0,',
  '///I',
  '0000 1,0,PML-StateInt',
  '///D',
  '0090 1,0,MachineState'
].join('\r\n');
const decoded = decodeVarname(Buffer.from(sample, 'utf8'));
assert.equal(decoded.encoding, 'utf-8');
const parsed = parseVarname(decoded.text);
assert.equal(parsed.entries.length, 4);
assert.equal(parsed.entries[1].name, 'Name, with comma');
assert.equal(parsed.entries[2].canonical, 'I0');

const standard = importVarname({}, parsed.entries);
assert.equal(standard.globals.B090.name, 'STEP_INIT');
assert.equal(standard.globals.I000.name, 'PML-StateInt');
assert.equal(standard.globals.D090.name, 'MachineState');

const preferred = new Map([['B90', 'B090'], ['I0', 'I000']]);
const first = importVarname({ D0090: { name: 'manual', description: 'keep me' } }, parsed.entries, { preferredSpellings: preferred });
assert.equal(first.globals.B090.name, 'STEP_INIT');
assert.equal(first.globals.I000.name, 'PML-StateInt');
assert.equal(first.globals.D0090.name, 'manual');
assert.equal(first.skipped, 1);
const overwrite = importVarname(first.globals, parsed.entries, { overwrite: true, preferredSpellings: preferred });
assert.equal(overwrite.globals.D0090.name, 'MachineState');
assert.equal(overwrite.globals.D0090.description, 'keep me');
console.log('VARNAME import tests passed');
