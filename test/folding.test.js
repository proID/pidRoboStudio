'use strict';

const assert = require('node:assert/strict');
const { computeFoldingRanges, firstToken } = require('../src/folding');

assert.equal(firstToken("  IFTHENEXP I001=1 ' comment"), 'IFTHENEXP');
assert.equal(firstToken("  ' IFTHENEXP I001=1"), '');

const source = [
  'IFTHENEXP I001=1',
  '  FOR I002=1 TO 3',
  '    WHILEEXP B001=ON',
  '      NOP',
  '    ENDWHILE',
  '  NEXT I002',
  'ELSE',
  '  SWITCH I003',
  '  CASE 1',
  '    NOP',
  '  DEFAULT',
  '    NOP',
  '  ENDSWITCH',
  'ENDIF'
];

assert.deepEqual(computeFoldingRanges(source), [
  { start: 0, end: 12 },
  { start: 1, end: 4 },
  { start: 2, end: 3 },
  { start: 6, end: 12 },
  { start: 7, end: 11 },
  { start: 8, end: 9 },
  { start: 10, end: 11 }
]);

const branches = [
  'IFTHENEXP I000=0',
  '  NOP',
  'ELSEIFEXP I000=1',
  '  NOP',
  'ELSEIF I000=2',
  '  NOP',
  'ELSE',
  '  NOP',
  'ENDIF',
  'SWITCH I001',
  'CASE 1',
  '  NOP',
  'CASE 2',
  '  NOP',
  'DEFAULT',
  '  NOP',
  'ENDSWITCH'
];
assert.deepEqual(computeFoldingRanges(branches), [
  { start: 0, end: 7 },
  { start: 2, end: 3 },
  { start: 4, end: 5 },
  { start: 6, end: 7 },
  { start: 9, end: 15 },
  { start: 10, end: 11 },
  { start: 12, end: 13 },
  { start: 14, end: 15 }
]);
assert.deepEqual(computeFoldingRanges(['IFTHENEXP B000=ON', 'COMM ENDIF', 'COMM FOR I000=1 TO 2', 'NOP', 'ENDIF']), [{ start: 0, end: 3 }]);
console.log('folding tests passed');
