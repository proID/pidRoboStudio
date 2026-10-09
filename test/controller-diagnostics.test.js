'use strict';

const assert = require('node:assert/strict');
const { analyzeController, profileFor } = require('../src/controller-diagnostics');

assert.equal(profileFor('yrc1000').label, 'YRC1000');
assert.deepEqual(analyzeController('SETTM TM059 TSTART\nGETREG I001 MREG#(999)\nSETREG MREG#(599) I001\n', { profile: 'yrc1000micro', languageLevel: 'standard' }).diagnostics, []);

const invalid = [
  'SETTM TM060 2147483648',
  'SETTM I001 TSTART',
  'SETREG MREG#(600) D001',
  'GETREG D001 MREG#(1000)',
  'MOVJ P128 VJ=0 PL=9 ACC=19 DEC=101 TL#(64)',
  'MOVJ LP001 VJ=50',
  'MOVJ P001 VJ=50 SPDL=0 ENWAIT NSRCH +MOVJ'
].join('\n');
const codes = analyzeController(invalid, { profile: 'yrc1000micro', languageLevel: 'standard' }).diagnostics.map(item => item.code);
for (const code of ['controller-timer-range', 'controller-settm-value-range', 'controller-settm-target-type', 'controller-mreg-range', 'controller-setreg-source-type', 'controller-getreg-target-type', 'controller-tool-range', 'controller-position-range', 'controller-variable-language-level', 'controller-motion-vj-range', 'controller-motion-pl-range', 'controller-motion-acc-range', 'controller-motion-dec-range', 'controller-option-required']) assert.ok(codes.includes(code), code);

const subset = analyzeController('SETTM TM000 TSTART\nIFTHENEXP I000=1\nENDIF', { profile: 'yrc1000micro', languageLevel: 'subset' });
assert.equal(subset.diagnostics.filter(item => item.code === 'controller-language-level').length, 1);
assert.ok(subset.diagnostics.every(item => item.message.includes('[YRC1000micro/SUBSET]')));
assert.deepEqual(analyzeController('MSG "TM999 MREG#(9999)" \' TL#(99)').diagnostics, []);
assert.deepEqual(analyzeController('MOVJ LP001 VJ=50 SPDL=0', { languageLevel: 'expanded', installedOptions: ['servo-float'] }).diagnostics, []);

console.log('controller diagnostics tests passed');
