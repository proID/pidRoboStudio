'use strict';

const assert = require('node:assert/strict');
const { analyze, format } = require('../src/language-service');
const { analyzeController } = require('../src/controller-diagnostics');
const { preflight } = require('../src/transfer-preflight');
const { buildProjectIndex } = require('../src/project-index');
const { buildDocumentationProject } = require('../src/documentation-project');
const { completionEntries } = require('../src/inform-catalog');
const { rules } = require('../src/inform-syntax');
const comparisons = require('./fixtures/inform-syntax-comparison.json');
const options = { profile: 'yrc1000micro', languageLevel: 'expanded', installedOptions: [
  'servo-float', 'axis-endless', 'conditional-nwait', 'search-in-motion', 'coordinated-control'
] };
function job(body) { return format(`/JOB\n//NAME CHECK\n//INST\n///ATTR SC,RW\n///LVARS 1000,1000,1000,1000,1000,1000,1000,1000\nNOP\n${body}\nEND\n`); }
const errors = (text, opts = options) => [...analyze(text, opts).diagnostics, ...analyzeController(text, opts).diagnostics].filter(d => d.severity === 'error');
let checked = 0;
for (const test of comparisons.cases) {
  const text = job(test.body), opts = { ...options, ...test.options };
  const actual = errors(text, opts);
  if (test.expected === 'valid') {
    assert.deepEqual(actual, [], `${test.id}: ${test.body}`);
    assert.doesNotThrow(() => preflight('CHECK.JBI', Buffer.from(text), opts), test.id);
  } else {
    assert.ok(actual.length > 0, `${test.id} must report an error: ${test.body}`);
    assert.throws(() => preflight('CHECK.JBI', Buffer.from(text), opts), undefined, test.id);
  }
  checked++;
}

// Independent manual examples and boundary forms: exercise every operand grammar,
// including alternatives not present in the original failure-oriented comparison.
const valid = [
  'EI', 'DI', 'EI LEVEL= 1', 'DI LEVEL=1', 'EI LEVEL=0', 'DI LEVEL=255',
  'EI LEVEL=B001', 'DI LEVEL=LB001', 'SHCKSET SSL#(1)', 'SHCKRST',
  'SHCKSET R1 SSL#(7) AXIS1=1 AXIS8=500', 'SHCKSET ST3 SSL#(2) AXIS2= 100', 'SHCKRST R1', 'SHCKRST ST3',
  'DOUT OT#(4096) INVERT', 'DOUT OGH#(2) 15', 'DOUT OGU#(1) LD000',
  'DIN LB000 SOUT#(1)', 'DIN D000 IGU#(1)', 'PULSE OT#(1)', 'PULSE OG#(1) 255 T=LI000',
  'ANTOUT AT#(1) ON ANT=-0.100', 'ANTOUT AG#(1) LB000 ANTDIS=LI000',
  'TIMER T = 65.535', 'MSG "Bereit"', 'INPUT I000', 'PRINT', 'PRINT "n=%d" I000',
  'PAUSE IF I000>=2', 'ABORT IF(IN#(1)=ON AND IN#(2)=ON)', 'RET LS000', 'RET IF B000=1',
  'SETUALM 8000 "Freigabe fehlt" 0 SMODE=2', 'SETUALM I000 B000',
  'SETTM TM000 -2147483648', 'SETTM TM001 TM000', 'SETTM TM000 LD000',
  'INC LB000', 'DEC D000', 'AND B000 255', 'OR LB000 B000', 'NOT B000 0', 'XOR B000 LB000',
  'SQRT LR000 R000', 'SIN R000 45', 'COS R000 90', 'ATAN R000 1.0',
  'ADD I000 1', 'ADD LP000 P000', 'SUB BP000 LBP000', 'MUL P000 (3) 2', 'DIV D000 I000',
  'CLEAR B003 10', 'CLEAR I000 ALL', 'CLEAR STACK', 'CLEAR $ERRNO', 'CLEAR $D000',
  'SET D000 ( D001 + D002 ) * 2', 'SET R000 -1.2E-03', 'SET B000 255', 'SET I000 -32768',
  'SET D000 EXPRESS ( D001 - 1 ) * 50 + 400', 'SET D000 EXPRESS TM000', 'SET I000 TM000',
  'SET S000 "it\'s valid"', 'SET P000 LP000', 'SET OG#(1) B001+B002',
  'SET FL0000 LOGICEXP(IN#(1)=ON AND I000>3)', 'SET OT#(1) LOGICEXP IN#(2)=OFF',
  'SETE P000 (LB000) LD000', 'SETE P000 TL#(1)', 'GETE LD000 LP000 (255)',
  'CNVRT PX000 PX001 UF#(1) TL#(1)', 'CNVRT P000 P001 RF',
  'MFRAME UF#(1) PX000 PX001 PX002', 'MFRAME P001 P000 BP000 UUF#(1)',
  'GETS B000 $B002', 'GETS PX000 $PX000', 'GETS S000 $RV', 'GETS D000 $ERRNO',
  'MULMAT P000 P001 P002', 'INVMAT LP000 P001', 'GETPOS PX000 STEP#(I000)',
  'VAL B000 "111" RADIX=2', 'VAL2STR LS000 R000', 'ASC B000 "ABC"', 'CHR$ S000 65',
  'MID$ S000 "123ABC456" 4 3', 'MID$ S000 S001 I000', 'LEN LD000 S000',
  'CAT$ S000 S001 "xyz"', 'STRSTR B000 S000 "DEF"', 'STRSTR LB000 LS000 S000 B001',
  'GETARG LP000 IARG#(1)', 'GETNAME S000 IN#(1)', 'GETNAME LS000 P[I000]',
  'SETFILE WEV#(1) (5) 3500', 'GETFILE D000 PDF#(1) (B000)',
  'SETREG MREG#(B000) LOW LI000', 'SETREG MREG#(1) HIGH -1', 'GETREG LI000 MREG#(I000) HIGH',
  'GETPRM D000 KIND=4 PRMNO=800 GRPNO=1', 'GETPRM LD000 KIND=4 PRMNO=800 MAX',
  'SETPRM KIND=5 PRMNO=67 D000',
  'FOR I000=1 TO 10 STEP -1\nNEXT I000', 'FOR LI000=I001 TO I002\nNEXT LI000',
  'FOR I003 START= 0 TO 24\nNEXT I003',
  'FOR I1=1 TO 2\nNEXT I001',
  'SWITCH I000 CASE 1\nCASE 2\nDEFAULT\nENDSWITCH',
  'MSHIFT PX010 BF PX000 PX001', 'SFTON P010 UF#(1)', 'SFTON BP000', 'SFTON EX000',
  'SFTOF', 'SFTOF ST', 'WVOF RB1', 'TOOLON UNIT1', 'TOOLOF UNIT2',
  'WVON WEV#(1) DIR=1', 'WVON AMP=5.0 FREQ=3.0 ANGL=40.0 DIR=0',
  'DIALOG B000 DIALSB B001 B002 S000 B003 B004 S001',
  'DIALOG B000 DIALSB B001 B002 S000 B003 B004 S001 DIALSB B005 B006 S002',
  'CALL JOB:CHECK (1, "a,b", LP000) UF#(1) IF B000=1', 'CALL JET#(1) ENTRY=2',
  'CALL JOB:CHECK ARGFP001 UF#(1)', 'CALL JOB:CHECK ARGFLP000 ARGFD000 UF#(D001)',
  'CALL JOB:FC_MODULO ARGFB032 ARGF2',
  'CALL JOB:CHECK ARGF-2 ARGF1.5 ARGF"a,b c" ARGFLP000 UF#(1) IF B000=1',
  'CALL JOB:CHECK ARGF1 ARGF2 ARGF3 ARGF4 ARGF5 ARGF6 ARGF7 ARGF8',
  'CALL B000', 'JUMP LABEL:S000 LBLST=1 LBLDF=0', 'JUMP QUE',
  'JUMP *DONE IFEXPRESS IN#(1)=ON AND IN#(2)=OFF\n*DONE',
  'MOVJ C00000 VJ=10', 'MOVJ P000 VJ=I000 CHK', 'MOVL P001 V=50 ENWAIT DIS=1.0',
  'MOVC P001 V=50 COORD=1 FPT', 'MOVS P001 V=50 PL=1', 'IMOV P001 V=50 RF',
  'IMOV EX001 VJ=20', 'SPEED VJ=25 V=100 VR=30', 'REFP 1', 'REFP 1 RB1 P000',
  'MOVL C00000 V=50 TRAP *DONE\n*DONE', 'MOVL P001 V=50 UNTIL IN#(1)=B000 ACC=50',
  'WAIT FOR(IN#(1)=ON AND IN#(2)=ON) T=I000', 'WAIT FOREXPRESS I000=1 OR S000="yes"',
  'IFTHENEXP S000="JUMP *MISSING"\nELSE\nNOP\nENDIF', 'WHILEEXP R[D[I000]]=-1.2E-03\nENDWHILE',
  'MOVL P033 V=250.0 PL=0 UNTIL LOGICEXP IGU#(9)>0',
  'MOVJ P001 VJ=20 UNTIL LOGICEXP(IGU#(9)>0 AND IN#(1)=ON)',
  'IMOV P001 V=50 RF UNTIL LOGICEXP IGU#(9)>D000 ACC=50',
  'MOVL P001 V=50 UNTIL LOGICEXP (IGU#(9) > 0) OREXP IN#(1)=ON DEC=50',
  'NOP', 'ADVINIT', 'ADVSTOP', 'CLS', 'CWAIT'
];
const covered = new Set();
assert.equal(format('SHCKSET R1 SSL#(1)\nSHCKRST R1\n'), 'SHCKSET R1 SSL#(1)\r\nSHCKRST R1\r\n');
assert.deepEqual(require('../src/symbol-map').findVariables('SHCKSET R1 SSL#(1)'), []);
assert.deepEqual(require('../src/symbol-map').findVariables('SHCKRST R1'), []);
assert.equal(require('../src/symbol-map').findVariables('SET R1 1')[0].variable, 'R1');
for (const body of valid) {
  const text = job(body);
  assert.deepEqual(errors(text), [], body);
  assert.doesNotThrow(() => preflight('CHECK.JBI', Buffer.from(text), options), body);
  for (const line of text.split(/\r?\n/)) covered.add(line.trim().split(/\s/)[0]);
  checked++;
}
for (const command of Object.keys(rules)) assert.ok(covered.has(command), `Missing independent positive example: ${command}`);

const invalid = [
  'MOVL P033 V=250 PL=0 UNTIL LOGICEXP',
  'MOVL P033 V=250 PL=0 UNTIL LOGICEXP IGU#(9)>',
  'MOVL P033 V=250 PL=0 UNTIL LOGICEXP IGU#(9)>B000',
  'MOVL P033 V=250 PL=0 UNTIL LOGICEXP IGU#(9)>0 AND',
  'MOVL P033 V=250 PL=0 UNTIL LOGICEXP IGU#(9)>0 ACC=19',
  'MOVL P033 V=250 PL=0 UNTIL LOGICEXP IGU#(9)>0 CR=1',
  'MOVL P033 V=250 PL=0 UNTIL LOGICEXP IGU#(9)>0 UNTIL IN#(1)=ON',
  'MOVS P033 V=250 PL=0 UNTIL LOGICEXP IGU#(9)>0',
  'EI LEVEL 1', 'DI LEVEL=', 'EI LEVEL=256', 'DI LEVEL=-1', 'EI LEVEL=1.5',
  'EI LEVEL=I001', 'DI LEVEL=ON', 'EI LEVEL=1 LEVEL=2', 'DI EXTRA',
  'SHCKSET', 'SHCKSET SSL#(0)', 'SHCKSET SSL#(8)', 'SHCKSET SSL(1)',
  'SHCKSET SSL#(1) AXIS1=0', 'SHCKSET SSL#(1) AXIS8=501', 'SHCKSET SSL#(1) AXIS9=100',
  'SHCKSET SSL#(1) AXIS1=50 AXIS1=60', 'SHCKRST SSL#(1)', 'SHCKRST R0', 'SHCKRST R1 R2',
  'SET B000 256', 'SET I000 32768', 'SET D000 1.5', 'SET S000 I000', 'SET P000 BP000',
  'SET D000 (D001+)2', 'SET D000 BANANE', 'SET D000 D001 D002',
  'DOUT OT#(0) ON', 'DOUT OT#(1) 2', 'DOUT OG#(1) 256', 'DIN D000 IN#(1)',
  'PULSE OT#(1) T=0', 'PULSE OG#(1)', 'GETS B000 $I000', 'GETARG B000 IARG#(1)',
  'GETPRM D000 KIND=4 PRMNO=800', 'SETE BP000 TL#(1)',
  'CALL JOB:TEST (1,,2)', 'CALL JOB:TEST (1,2,3,4,5,6,7,8,9)',
  'DIALOG B000 DIALSB B001 B002 S000', 'DIALOG B000 DIALSB 1 2 "x" 3 4 "OK"',
  'SETUALM 8009 "COLLISION RECOVERY FAILED"', 'SETUALM 7999 0', 'SETUALM 8000 0 SMODE=3',
  'CALL JOB:CHECK ARGF1 ARGF2 ARGF3 ARGF4 ARGF5 ARGF6 ARGF7 ARGF8 ARGF9',
  'CALL JOB:CHECK ARGFBANANE', 'CALL JOB:CHECK ARGF2 3', 'CALL JOB:CHECK ARGF1.2.3',
  'CALL JOB:CHECK ARGF', 'SET D000 EXPRESS', 'SET D000 EXPRESS D001 +',
  'FOR I000=1 TO 2 STEP\nNEXT I000', 'FOR I000=1 TO 2 3\nNEXT I000',
  'WAIT B000>1', 'WAIT IG#(1)>2', 'WAIT IN#(1)=I000', 'WAIT IGU#(1)=B000',
  'IFTHENEXP S000=2\nENDIF', 'IFTHENEXP I000=1.5\nENDIF', 'IFTHENEXP OT#(1)<>ON\nENDIF',
  'PAUSE IF B000=1 AND B001=1', 'RET IF()', 'WAIT FOR() T=1',
  'MOVJ P001 VJ=10 NWAIT ENWAIT T=1', 'MOVL P001 V=10 PL=0 CR=1',
  'MOVL P001 V=10 VR=5', 'MOVJ P001 VJ=20 VJ=30', 'MOVS P001 V=10 UNTIL IN#(1)=ON',
  'MOVC P001 V=10 FPT FPT', 'SPEED V=1 NWAIT', 'MOVJ P001 VJ=20 TRAP',
  'MSG "unfinished', 'MSG "ok" BANANE'
];
for (const body of invalid) {
  assert.ok(errors(job(body)).length, body);
  assert.throws(() => preflight('CHECK.JBI', Buffer.from(job(body)), options), undefined, body);
  checked++;
}

// User-supplied controller exports: analyze their original spacing before formatting.
for (const sample of require('./fixtures/controller-export-regressions.json')) {
  for (const profile of ['yrc1000', 'yrc1000micro']) {
    const opts = { ...options, profile };
    assert.deepEqual(analyze(sample.text, opts).diagnostics, [], sample.name);
    assert.deepEqual(analyzeController(sample.text, opts).diagnostics, [], sample.name);
    assert.doesNotThrow(() => preflight(sample.name + '.JBI', Buffer.from(sample.text), opts), sample.name);
  }
  assert.equal(format(sample.text), sample.text.replaceAll('\n', '\r\n'), sample.name);
  assert.equal(format(format(sample.text)), format(sample.text), sample.name);
  checked++;
}

// Job references and labels are semantic tokens, never text inside strings.
const literal = analyze(job('MSG "JUMP *MISSING"\nSET S000 "CALL JOB:GHOST"'));
assert.deepEqual(literal.labelReferences, []);
assert.deepEqual(literal.jobReferences, []);
assert.deepEqual(errors(job('MSG "JUMP *MISSING"')), []);
assert.ok(errors(job('MOVL P001 V=50 TRAP *MISSING')).some(d => d.code === 'unknown-label'));
assert.deepEqual(errors(job('COMM NOT B000\nCOMM MSG "unfinished\nCOMM NEXT')), []);
assert.deepEqual(analyze('/JOB\n//POS\nNOT B000\n//INST\nNOP\nEND\n').diagnostics, []);
assert.deepEqual(errors(job('MY_CMD arbitrary payload'), { ...options, customInstructions: ['MY_CMD'] }), []);
assert.ok(errors(job('NOT B000'), { ...options, customInstructions: ['NOT'] }).length);

// Source table, not a blanket "advanced" list; auto-registered NOP stays valid.
for (const body of ['IFTHENEXP B000=1\nENDIF', 'WHILEEXP B000=1\nENDWHILE', 'NOP']) {
  assert.deepEqual(errors(job(body), { ...options, languageLevel: 'subset' }), []);
}
assert.ok(errors(job('DEC I000'), { ...options, languageLevel: 'subset' }).some(d => d.code === 'controller-language-level'));
assert.ok(errors(job('ADVINIT'), { ...options, languageLevel: 'standard' }).some(d => d.code === 'controller-language-level'));

// The shared analyzer reaches indexes, documentation, and both controller profiles.
for (const body of ['DOUT', 'PAUSE IF B000 1', 'NOT B000', 'MOVJ P001 VJ=20 TRAP *MISSING']) {
  const text = job(body), files = [{ path: '/CHECK.JBI', text }];
  assert.ok(buildProjectIndex(files).jobs.get('CHECK').diagnostics.some(d => d.severity === 'error'), body);
  assert.ok(buildDocumentationProject(files, new Map()).diagnostics.some(d => d.severity === 'error'), body);
  for (const profile of ['yrc1000', 'yrc1000micro']) assert.throws(() => preflight('CHECK.JBI', Buffer.from(text), { ...options, profile }));
}
for (const word of ['LOW', 'HIGH', 'IGH#', 'SOUT#', 'DIALSB', 'KIND', 'FREQ', 'FUNC', 'PRM1', 'LEVEL', 'SSL#']) {
  assert.ok(completionEntries('SETREG ').some(entry => entry.word === word));
  assert.ok(!completionEntries('').some(entry => entry.word === word));
}
console.log(`INFORM operand syntax: ${checked} manual and regression cases passed`);
