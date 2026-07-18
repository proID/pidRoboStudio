'use strict';

const assert = require('node:assert/strict');
const { analyze, format, stripComment } = require('../src/language-service');

assert.equal(stripComment('SET S001 "apostrophe \' remains" \' comment'), 'SET S001 "apostrophe \' remains" ');
assert.deepEqual(analyze('SET S001 "This apostrophe \' is inside a long string"').diagnostics, []);

const valid = [
  '/JOB',
  '//NAME TEST',
  'IFTHENEXP I000=1',
  'FOR I001=1 TO 2',
  'SWITCH I001',
  'CASE 1',
  'JUMP *DONE',
  'DEFAULT',
  'NOP',
  'ENDSWITCH',
  'NEXT I001',
  'ELSE',
  'WHILEEXP B000=ON',
  'NOP',
  'ENDWHILE',
  'ENDIF',
  '*DONE',
  'END'
].join('\n');
assert.deepEqual(analyze(valid).diagnostics, []);

const invalid = [
  'IFTHENEXP I000=1',
  'ELSE',
  'ELSEIFEXP I000=2',
  'NEXT I009',
  'JUMP *MISSING',
  '*TOO_LONG_LABEL',
  '*TOO_LONG_LABEL'
].join('\n');
const codes = analyze(invalid).diagnostics.map(item => item.code);
for (const code of ['branch-after-else', 'mismatched-close', 'unknown-label', 'label-length', 'duplicate-label', 'unclosed-block']) assert.ok(codes.includes(code), code);

const messy = [
  '/JOB',
  '//NAME TEST',
  'SWITCH I000',
  'CASE 1',
  'IFTHENEXP I001=1',
  'NOP',
  'ELSE',
  'NOP',
  'ENDIF',
  'DEFAULT',
  'NOP',
  'ENDSWITCH',
  'END'
].join('\n');
const expected = [
  '/JOB',
  '//NAME TEST',
  'SWITCH I000',
  '    CASE 1',
  '        IFTHENEXP I001=1',
  '            NOP',
  '        ELSE',
  '            NOP',
  '        ENDIF',
  '    DEFAULT',
  '        NOP',
  'ENDSWITCH',
  'END'
].join('\n');
assert.equal(format(messy, { insertSpaces: true, tabSize: 4 }), expected);
console.log('language-service tests passed');
