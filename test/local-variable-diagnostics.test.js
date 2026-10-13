'use strict';
const assert = require('node:assert/strict');
const { analyze } = require('../src/language-service');
const { preflight } = require('../src/transfer-preflight');
const { buildProjectIndex } = require('../src/project-index');
const job = (header, body = 'GETARG LP000 IARG#(1)\nSET P100 LP000') => `/JOB\n//NAME M_DROP_MAG\n//INST\n${header ? header + '\n' : ''}NOP\n${body}\nEND\n`;
const errors = text => analyze(text).diagnostics.filter(d => d.code.startsWith('local-variable-'));
const original = job('///LVARS 1,0,0,0,0,0,0,1');
assert.equal(errors(original).length, 2);
for (const d of errors(original)) {
  assert.equal(original.split('\n')[d.line].slice(d.start, d.end), 'LP000');
  assert.match(d.message, /0 Variablen.*LP/);
}
const corrected = job('///LVARS 1,0,0,0,0,1,0,0');
assert.deepEqual(errors(corrected), []);
assert.throws(() => preflight('M_DROP_MAG.JBI', Buffer.from(original), {}), /LP000.*LVARS/);
assert.doesNotThrow(() => preflight('M_DROP_MAG.JBI', Buffer.from(corrected), {}));
const families = ['LB','LI','LD','LR','LS','LP','LBP','LEX'];
families.forEach((family, i) => {
  const counts = families.map((_, j) => i === j ? 1 : 0);
  const header = '///LVARS ' + counts.join(',');
  assert.deepEqual(errors(job(header, `SET ${family}000 ${family}000`)), []);
  assert.equal(errors(job(header, `SET ${family}001 ${family}001`)).length, 2);
  assert.equal(errors(job('///LVARS 0,0,0,0,0,0,0,0', `SET ${family}000 ${family}000`)).length, 2);
  assert.equal(errors(job('', `SET ${family}000 ${family}000`)).length, 2);
});
for (const header of ['///LVARS', '///LVARS 1,2', '///LVARS -1,0,0,0,0,0,0,0', '///LVARS 1.5,0,0,0,0,0,0,0', '///LVARS 1,0,0,0,0,0,0,0,0',
  '///LVARS 0,0,0,0,0,0,0,0\n///LVARS 0,0,0,0,0,1,0,0']) {
  const result = errors(job(header));
  assert.ok(result.length);
  assert.ok(result.every(d => d.code === 'local-variable-header'), header);
}
assert.deepEqual(errors(job('', "' LP000\nCOMM SET LP000 LP001\nMSG \"LP000\"\nCALL JOB:LP000\n*LP000\nJUMP *LP000")), []);
assert.deepEqual(errors(job('', 'NOP').replace('//INST', '//ARGINFO\n///COMMENT\nLP000\n///LVARS bad\n//INST')), []);
assert.deepEqual(errors('SET LP000 LP001\n'), [], 'snippet has no allocation context');
assert.equal(errors(corrected + original).length, 2, 'reservations are isolated per job');
assert.equal(errors(original + corrected).length, 2);
assert.deepEqual(errors(job('///LVARS 0,1,0,0,0,1,0,0', 'SET LP[LI000] P000')), []);
assert.equal(errors(job('///LVARS 0,1,0,0,0,1,0,0', 'SET LP[LI001] P000')).length, 1);
assert.equal(errors(job('///LVARS 0,1,0,0,0,0,0,0', 'SET LP[LI000] P000')).length, 1);
assert.deepEqual(errors(job('///LVARS 0,0,0,0,0,1,0,0', 'SET LP[I099] P000')), []);
assert.equal(errors(job('///LVARS 0,0,0,0,0,1,0,0', 'SET LP[1] P000')).length, 1);
assert.deepEqual(errors(job('', 'SET LPX000 PX000')), [], 'no guessed LPX group mapping');
assert.equal(errors(job('', 'SET LPX[LI000] PX000')).length, 1);
assert.equal(errors(job('///LVARS 0,1,0,0,0,0,0,0', 'SET LI000 EXPRESS 2*LI001')).length, 1);
assert.ok(errors(job('', '///LVARS 0,0,0,0,0,1,0,0\nSET P100 LP000')).every(d => d.code === 'local-variable-header'));
const index = buildProjectIndex([{ path: '/M_DROP_MAG.JBI', text: original }]);
assert.equal(index.jobs.get('M_DROP_MAG').diagnostics.filter(d => d.code === 'local-variable-reservation').length, 2);
console.log('Local variable reservation tests passed');
