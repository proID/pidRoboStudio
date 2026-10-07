'use strict';

const assert = require('node:assert/strict');
const { analyze, format, formatControllerVariables, stripComment } = require('../src/language-service');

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
  'END',
  ''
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
  'CASE 1',
  '\t IFTHENEXP I001=1',
  '\t\t NOP',
  '\t ELSE',
  '\t\t NOP',
  '\t ENDIF',
  'DEFAULT',
  '\t NOP',
  'ENDSWITCH',
  'END'
].join('\r\n') + '\r\n';
assert.equal(format(messy, { insertSpaces: true, tabSize: 4 }), expected);
assert.equal(formatControllerVariables('SET B90 I2 D90'), 'SET B090 I002 D090');
assert.equal(formatControllerVariables('SET B0001 D0090 D1000'), 'SET B001 D090 D1000');
assert.equal(formatControllerVariables('CALL JOB:B90 ARG B90'), 'CALL JOB:B90 ARG B090');
assert.equal(formatControllerVariables('MSG "B90" \' B90'), 'MSG "B90" \' B90');
assert.equal(formatControllerVariables('SET R[D72] P00001'), 'SET R[D072] P001');
assert.equal(formatControllerVariables('P00001=0.000,0.000,0.000'), 'P00001=0.000,0.000,0.000');
assert.equal(format("' \nEND"), "' \r\nEND\r\n");
console.log('language-service tests passed');

// Empty physical lines in the instruction section are invalid; a final EOL is not a line.
for (const eol of ['\n','\r\n']) {
  const source=['/JOB','//NAME TEST','//POS','','//INST','///ATTR SC,RW','NOP','',' \t','END',''].join(eol);
  const blanks=analyze(source).diagnostics.filter(d=>d.code==='empty-instruction-line');
  assert.deepEqual(blanks.map(d=>d.line),[7,8]);
  assert.ok(blanks.every(d=>d.severity==='error'&&/Leerzeile/.test(d.message)));
  for(const ending of ['END'+eol,'END'+eol+eol])assert.deepEqual(analyze('/JOB'+eol+'//NAME TEST'+eol+'//INST'+eol+'NOP'+eol+"'"+eol+ending).diagnostics,[]);
}

// END requires a blank following line, including the empty editor line at EOF.
for (const eol of ['\n', '\r\n']) {
  const prefix = ['/JOB', '//NAME TEST', '//INST', 'NOP'].join(eol) + eol;
  for (const ending of ['END', 'END' + eol + 'NOP', 'END' + eol + "' comment"]) {
    const diagnostics = analyze(prefix + ending).diagnostics;
    assert.deepEqual(diagnostics.map(item => item.code), ['missing-end-blank-line']);
    assert.equal(diagnostics[0].severity, 'error');
    assert.equal(diagnostics[0].line, 4);
    assert.equal(diagnostics[0].start, 0);
    assert.equal(diagnostics[0].end, 3);
  }
  for (const ending of ['END' + eol, 'END' + eol + eol, 'END' + eol + ' \t', " END ' done" + eol]) {
    assert.deepEqual(analyze(prefix + ending).diagnostics, []);
  }
  assert.deepEqual(analyze(prefix + "' END").diagnostics, []);
  assert.deepEqual(analyze(prefix + 'MSG "END"').diagnostics, []);
  assert.deepEqual(analyze(format(prefix + 'END')).diagnostics, []);
  const secondJob = prefix + 'END' + eol + eol + prefix + 'END';
  assert.deepEqual(analyze(secondJob).diagnostics.map(item => item.code), ['missing-end-blank-line']);
}
