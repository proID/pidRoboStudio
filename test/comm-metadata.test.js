'use strict';

const assert = require('node:assert/strict');
const { commMetadata, localDate, updatedCommLine } = require('../src/comm-metadata');

const date = new Date(2026, 7, 21, 12, 0, 0);
const saved = '/JOB\r\n///NAME TEST\r\n///COMM v1.0.0 02.04.2026 LJ\r\nNOP\r\n';
const changed = saved.replace('NOP', 'SET B000 1');
assert.equal(localDate(date), '21.08.2026');
assert.deepEqual(commMetadata(saved), {
  line: 2,
  text: '///COMM v1.0.0 02.04.2026 LJ',
  prefix: '///COMM ',
  major: '1',
  minor: '0',
  patch: '0',
  dateSpacing: ' ',
  suffix: ' LJ',
  version: '1.0.0'
});
assert.deepEqual(updatedCommLine(changed, saved, date), {
  line: 2,
  text: '///COMM v1.0.1 21.08.2026 LJ',
  incremented: true,
  manuallyChanged: false
});

const manual = changed.replace('v1.0.0', 'v2.3.0');
assert.deepEqual(updatedCommLine(manual, saved, date), {
  line: 2,
  text: '///COMM v2.3.0 21.08.2026 LJ',
  incremented: false,
  manuallyChanged: true
});

const newFile = '///COMM V0.9.7\t01.01.2020 AB CD\nNOP\n';
assert.deepEqual(updatedCommLine(newFile, undefined, date), {
  line: 0,
  text: '///COMM v0.9.7\t21.08.2026 AB CD',
  incremented: false,
  manuallyChanged: false
});
assert.equal(updatedCommLine('//COMM v1.0.0 02.04.2026 LJ\n', saved, date), undefined);
assert.equal(updatedCommLine('///COMM invalid\n', saved, date), undefined);
assert.equal(updatedCommLine('', saved, date), undefined);

const huge = '///COMM v1.2.999999999999999999999 01.01.2020 LJ\n';
assert.equal(updatedCommLine(huge, huge, date).text, '///COMM v1.2.1000000000000000000000 21.08.2026 LJ');
console.log('COMM metadata tests passed');
