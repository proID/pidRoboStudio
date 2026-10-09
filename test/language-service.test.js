'use strict';

const assert = require('node:assert/strict');
const { analyze, firstToken, format, formatControllerVariables, stripComment } = require('../src/language-service');
const { completionEntries, normalizeCustomInstructions } = require('../src/inform-catalog');
const catalog = require('../resources/inform-keywords.json');
const { preflight } = require('../src/transfer-preflight');
const { buildProjectIndex } = require('../src/project-index');

assert.equal(stripComment('SET S001 "apostrophe \' remains" \' comment'), 'SET S001 "apostrophe \' remains" ');
assert.deepEqual(analyze('SET S001 "This apostrophe \' is inside a long string"').diagnostics, []);

const valid = [
  '/JOB',
  '//NAME TEST',
  'IFTHENEXP I000=1',
  'FOR I001=1 TO 2',
  'SWITCH I001 CASE 0',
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
assert.deepEqual(analyze(format(valid)).diagnostics, []);

const { systemJobFlags } = require('../src/job-context');
const systemJob = '/JOB\n//NAME BACKGROUND\n//INST\n///ATTR SC,RW,SY\nNOP\nDELAY 50\nEND\n';
const ordinaryJob = systemJob.replace('SC,RW,SY', 'SC,RW');
assert.deepEqual(analyze(systemJob).diagnostics, []);
assert.deepEqual(analyze(systemJob.toLowerCase()).diagnostics, []);
assert.equal(analyze(ordinaryJob).diagnostics[0].code, 'unknown-instruction');
assert.equal(analyze(ordinaryJob.replace('BACKGROUND', 'SYS_MAIN_LOOP')).diagnostics[0].code, 'unknown-instruction');
for (const attr of ['SC,RW,SYSTEM', 'SC,RW,ASY', 'SC,RW,SY_EXTRA']) {
  assert.equal(analyze(systemJob.replace('SC,RW,SY', attr)).diagnostics[0].code, 'unknown-instruction');
}
assert.deepEqual(analyze(systemJob + ordinaryJob).diagnostics.filter(d => d.code === 'unknown-instruction').map(d => d.line), [12]);
assert.deepEqual(analyze(ordinaryJob + systemJob).diagnostics.filter(d => d.code === 'unknown-instruction').map(d => d.line), [5]);
for (const fake of ["' ///ATTR SC,RW,SY", 'COMM ///ATTR SC,RW,SY', 'MSG "///ATTR SC,RW,SY"', '///ATTR SC,RW,SY']) {
  assert.ok(analyze(ordinaryJob.replace('DELAY 50', fake + '\nDELAY 50')).diagnostics.some(d => d.code === 'unknown-instruction'));
}
assert.deepEqual(analyze(systemJob.replace('SC,RW,SY', 'SY, RW, SC')).diagnostics, []);
const systemContext = { systemJob: systemJobFlags(systemJob.split('\n'))[5] };
assert.equal(completionEntries('', [], systemContext).filter(entry => entry.word === 'DELAY').length, 1);
assert.equal(completionEntries('', ['DELAY'], systemContext).filter(entry => entry.word === 'DELAY').length, 1);
assert.ok(!completionEntries('').some(entry => entry.word === 'DELAY'));
assert.ok(!completionEntries('SET ', [], systemContext).some(entry => entry.word === 'DELAY'));
assert.doesNotThrow(() => preflight('BACKGROUND.JBI', Buffer.from(systemJob), {}));
assert.throws(() => preflight('BACKGROUND.JBI', Buffer.from(ordinaryJob), {}), /DELAY/);
assert.deepEqual(buildProjectIndex([{ path: '/BACKGROUND.JBI', text: systemJob }]).jobs.get('BACKGROUND').diagnostics, []);
assert.deepEqual(require('../src/documentation-project').buildDocumentationProject([{ path: '/BACKGROUND.JBI', text: systemJob }], new Map()).diagnostics, []);

// Pendant-facing names must not be accepted or suggested in external JBI.
const whileExample = 'WHILE IN#(137)=OFF ANDEXP IN#(138)=OFF\n\t TIMER T=0.050\nENDWHILE\n';
assert.deepEqual(analyze(whileExample).diagnostics.map(d => [d.code, d.severity, d.line, d.start, d.end]),
  [['external-instruction-form', 'error', 0, 0, 5]]);
assert.match(analyze(whileExample).diagnostics[0].message, /WHILEEXP/);
assert.deepEqual(analyze(whileExample.replace('WHILE ', 'WHILEEXP ')).diagnostics, []);
for (const [word, replacement, body] of [
  ['WHILE', 'WHILEEXP', whileExample],
  ['IFTHEN', 'IFTHENEXP', 'IFTHEN B020=1\nENDIF\n'],
  ['ELSEIF', 'ELSEIFEXP', 'IFTHENEXP ON\nELSEIF B020=1\nENDIF\n']
]) {
  for (const spelling of [word, word.toLowerCase()]) {
    const text = body.replace(word + ' ', spelling + ' ');
    const errors = analyze(text, { customInstructions: [word] }).diagnostics;
    assert.equal(errors.length, 1);
    assert.equal(errors[0].code, 'external-instruction-form');
    assert.match(errors[0].message, new RegExp(replacement));
    assert.deepEqual(analyze(text.replace(spelling + ' ', replacement + ' ')).diagnostics, []);
    for (const prefix of ['', word.slice(0, 2), 'MOVJ ']) {
      assert.ok(!completionEntries(prefix, [word]).some(entry => entry.word === word));
    }
    assert.deepEqual(analyze(`COMM ${spelling} B020=1\n' ${spelling} B020=1\nMSG "${spelling}"\n`).diagnostics, []);
  }
}
const whileJob = '/JOB\n//NAME LOOP\n//INST\nNOP\n' + whileExample + 'END\n';
assert.throws(() => preflight('LOOP.JBI', Buffer.from(whileJob), {}), /WHILEEXP/);
assert.doesNotThrow(() => preflight('LOOP.JBI', Buffer.from(whileJob.replace('WHILE ', 'WHILEEXP ')), {}));
assert.ok(buildProjectIndex([{ path: '/LOOP.JBI', text: whileJob }]).jobs.get('LOOP').diagnostics.some(d => d.code === 'external-instruction-form'));
assert.deepEqual(analyze('/JOB\n//POS\nWHILE IN#(137)=OFF\n//INST\nNOP\nEND\n').diagnostics.filter(d => d.code === 'external-instruction-form'), []);

// External structured conditions: validate every comparison, not just the
// presence of an equals sign somewhere in the line (manual section 1.7.4).
const conditionErrors = text => analyze(text).diagnostics.filter(d => d.code === 'inform-condition-syntax');
for (const source of ['WAIT IN#(148)OFF', 'WAIT IN#(148) OFF', 'WAIT IN#(148)OFF T=0.500',
  'WAIT IN#(148)', 'WAIT IN#(148)=', 'WAIT IN#(148)==OFF', 'WAIT IN#(148)=OFF T=',
  'WAIT IN#(148)=OFF T 1', 'WAIT IN#(148)=OFF T=1 T=2', 'WAIT']) {
  const errors = conditionErrors(source);
  assert.equal(errors.length, 1, source);
  assert.equal(errors[0].severity, 'error');
}
const waitError = conditionErrors('WAIT IN#(148)OFF')[0];
assert.deepEqual([waitError.start, waitError.end], [13, 16]);
assert.match(waitError.message, /IN#\(148\)=OFF/);
for (const source of ['WAIT IN#(148)=OFF', 'wait in#(148)=off', 'WAIT IN#(148)=OFF T=0.050',
  'WAIT SIN#(B000)=B002 T=3.000', 'WAIT IGH#(2)<>5', 'WAIT IGU#(1)>=D000',
  'WAIT B[LI001]=LB002 T=I000', 'WAIT IN#(I010)=OFF T=LI001', 'WAIT T=0.100',
  'WAIT FOR(IN#(1)=ON AND IN#(2)=ON)', 'WAIT FOREXPRESS IN#(1)=ON',
  "WAIT IN#(148)=OFF ' T=bad", 'COMM WAIT IN#(148)OFF', "' WAIT IN#(148)OFF", 'MSG "WAIT IN#(148)OFF"']) {
  assert.deepEqual(analyze(source).diagnostics, [], source);
}
const waitJob = '/JOB\n//NAME WAITTEST\n//INST\nNOP\nWAIT IN#(148)OFF\nEND\n';
assert.throws(() => preflight('WAITTEST.JBI', Buffer.from(waitJob), {}), /Vergleichsoperator fehlt/);
assert.doesNotThrow(() => preflight('WAITTEST.JBI', Buffer.from(waitJob.replace('(148)OFF', '(148)=OFF')), {}));
assert.ok(buildProjectIndex([{ path: '/WAITTEST.JBI', text: waitJob }]).jobs.get('WAITTEST').diagnostics.some(d => d.code === 'inform-condition-syntax'));
const conditionBlock = (command, expression) => command === 'ELSEIFEXP' ?
  `IFTHENEXP ON\nELSEIFEXP ${expression}\nENDIF\n` :
  `${command} ${expression}\n${command === 'WHILEEXP' ? 'ENDWHILE' : 'ENDIF'}\n`;
for (const command of ['IFTHENEXP', 'ELSEIFEXP', 'WHILEEXP']) {
  for (const expression of ['B020=1', 'B020<>1', 'I000>0', 'LI001>=-2', 'D010<+1', 'R010<=1.380000E+02',
    'IN#(1)=ON', 'IN#(I010)=OFF', 'B[LI001]=1', 'R[D[I000]]=-1.2E-03', 'IG#(I[1])=2',
    'ON', 'OFF', '( ON )', 'on orexp off', 'B020 = 1',
    'IN#(1)=ON ANDEXP B000=0', 'B000=1 ANDEXP ( I000=2 OREXP D000=3 )',
    '((B020=1) OREXP OFF) ANDEXP (IN#(I010)=ON)',
    'S000="two spaces ANDEXP ( = )"', 'S000="it\'s ON"', 'S000="say \\"ON\\""', 'S000=""',
    "B020=1 ' B020 1", 'B020=1 ANDEXP S000="OREXP"']) {
    assert.deepEqual(analyze(conditionBlock(command, expression)).diagnostics, [], `${command} ${expression}`);
  }
  for (const expression of ['', 'B020 1', 'B020', 'B020=', '=1', 'B020==1', 'B020!=1', 'B020=>1', 'B020><1',
    'B020=1=2', 'B020=1 B021=2', 'B020=1 AND B021=2', 'B020=1 OR B021=2',
    'B020=1 ANDEXP B021 2', 'B020 1 OREXP B021=2', 'B020 1 ANDEXP S000="="',
    'B020=1 ANDEXP', 'OREXP B020=1', 'B020=1 ANDEXP OREXP B021=2',
    '(B020=1', 'B020=1)', '( )', 'B020=1 ANDEXP (B021 2)',
    'B020=1 OREXP (B021=2 ANDEXP)', 'IN#(1=ON', 'B[I000)=1', 'S000="unfinished', '"ON"',
    "B020 1 ' =", 'ON OFF']) {
    const errors = conditionErrors(conditionBlock(command, expression));
    assert.equal(errors.length, 1, `${command} ${expression}`);
    assert.equal(errors[0].severity, 'error');
    assert.ok(errors[0].end > errors[0].start);
  }
}
const missingComparison = conditionErrors('\t IFTHENEXP B020 1\n\t ENDIF\n')[0];
assert.deepEqual([missingComparison.line, missingComparison.start, missingComparison.end], [0, 17, 18]);
assert.match(missingComparison.message, /Vergleichsoperator fehlt/);
assert.equal(conditionErrors('ifthenexp B020 1\nendif\n').length, 1);
assert.deepEqual(conditionErrors("COMM IFTHENEXP B020 1\n' WHILEEXP B020 1\nMSG \"ELSEIFEXP B020 1\"\n"), []);
assert.deepEqual(conditionErrors('/JOB\n//NAME META\n//POS\nIFTHENEXP B020 1\n//INST\nNOP\nEND\n'), []);
assert.ok(format('IFTHENEXP B020 1\nENDIF\n').includes('B020 1'), 'formatter must not guess the intended operator');
const conditionJob = '/JOB\n//NAME CONDITION\n//INST\nNOP\nIFTHENEXP B020 1\nENDIF\nEND\n';
for (const profile of ['yrc1000', 'yrc1000micro']) {
  assert.throws(() => preflight('CONDITION.JBI', Buffer.from(conditionJob), { profile }), /Vergleichsoperator fehlt/);
  assert.doesNotThrow(() => preflight('CONDITION.JBI', Buffer.from(conditionJob.replace('B020 1', 'B020=1')), { profile }));
}
const conditionFiles = [{ path: '/CONDITION.JBI', text: conditionJob }];
assert.ok(buildProjectIndex(conditionFiles).jobs.get('CONDITION').diagnostics.some(d => d.code === 'inform-condition-syntax'));
assert.ok(require('../src/documentation-project').buildDocumentationProject(conditionFiles, new Map()).diagnostics.some(d => d.code === 'inform-condition-syntax'));

// The same manual vocabulary drives completion and instruction diagnostics.
const commandWords = [...catalog.instructions, ...catalog.controls, ...catalog.specialInstructions];
assert.equal(new Set(commandWords).size, commandWords.length);
for (const word of commandWords) {
  assert.ok(Number.isInteger(catalog.manualPages[word]) || catalog.supplementalSources[word]?.url?.startsWith('https://knowledge.motoman.com/') ||
    (catalog.supplementalSources[word]?.sourceType === 'user-provided-yaskawa-job' &&
      require('./fixtures/controller-export-regressions.json').some(sample => sample.text.split('\n').some(line => firstToken(line) === word))), `Yaskawa evidence for ${word}`);
  assert.ok(completionEntries('  ').some(entry => entry.word === word), `Completion for ${word}`);
  for (const spelling of [word, word.toLowerCase()]) {
    assert.deepEqual(analyze(`${spelling}\n`).diagnostics.filter(d => d.code === 'unknown-instruction'), [], spelling);
  }
}

// Explicit regressions for the broad UDL's option commands and plausible typos.
const unsupported = ['ARCON', 'ARCOF', 'SETTOOL', 'GETTOOL', 'MAKEPOS', 'PSTART', 'PWAIT',
  'SPEEDON', 'SPEEDOF', 'FLOATON', 'TCPON', 'LOADJ', 'SAVEJ', 'INPUTB', 'ANDIF', 'ORIF',
  'EIX', 'DIX', 'SHCKSETX', 'SHCKRSTX', 'OPTONX', 'OPTOFX', 'DELAY', 'COMM_EXTRA', 'COMMON', 'COMM#', 'SETLOADX',
  'MOVX', '+MOVX', '+REFP', 'CHR', 'MID', 'CAT', 'MOVJ_EXTRA', 'MOVJ#', 'MOVJ$', '123BAD'];
for (const word of unsupported) {
  for (const prefix of ['', '  ', '  MO', 'MOVJ P000 ', 'SET I000 ']) {
    assert.ok(!completionEntries(prefix).some(entry => entry.word === word), `${word} must not be suggested`);
  }
  for (const spelling of [word, word.toLowerCase()]) {
    const diagnostics = analyze(`  ${spelling} P000\n`).diagnostics.filter(d => d.code === 'unknown-instruction');
    assert.equal(diagnostics.length, 1, spelling);
    assert.deepEqual({ ...diagnostics[0], message: undefined }, {
      line: 0, start: 2, end: 2 + word.length, severity: 'error', code: 'unknown-instruction', message: undefined
    });
    assert.match(diagnostics[0].message, /181276-1CD/);
  }
}

for (const [word, operands] of [['CHR$', 'S000 65'], ['MID$', 'S000 S001 1'], ['CAT$', 'S000 S001 S002']]) {
  assert.equal(firstToken(`${word} ${operands}`), word);
  assert.deepEqual(analyze(`${word} ${operands}`).diagnostics, []);
}
for (const word of ['ENWAIT', 'IF', '+MOVJ', 'VJ', 'ANDEXP', 'TSTART']) {
  assert.ok(!completionEntries('').some(entry => entry.word === word));
  assert.ok(completionEntries('MOVJ ').some(entry => entry.word === word));
  assert.equal(analyze(word).diagnostics[0].code, 'unknown-instruction');
}
assert.deepEqual(analyze('MOVJ P000 VJ=10 +MOVL P001 V=50\nSETTM TM000 TSTART\n').diagnostics, []);
assert.ok(completionEntries('').some(entry => entry.word === 'PRINT'));
assert.ok(completionEntries('').some(entry => entry.word === 'CLS'));

// Knowledge Base supplements and external JBI comment-out records.
assert.deepEqual(analyze('SETLOAD TL#(1) TOOLW=8.000\nSMOOTH ADDRATIO=100\nSMOOTH NEUTRAL\n').diagnostics, []);
for (const tag of ['TOOLW', 'ADDRATIO', 'NEUTRAL']) {
  assert.ok(completionEntries('SETLOAD ').some(entry => entry.word === tag));
  assert.ok(!completionEntries('').some(entry => entry.word === tag));
}
for (const keyword of ['COMM', 'comm']) {
  for (const payload of ['CALL JOB:MISSING', 'JUMP *MISSING', '*FAKELABEL', 'IFTHENEXP I000=1', 'ENDIF',
    'END', 'ARCON SETLOADX', 'SET D10000 2  OT#(99999) "unfinished', 'MOVJ P099 VJ=100.00 SPDL=1']) {
    const line = `${keyword} ${payload}`;
    assert.deepEqual(analyze(line).diagnostics, [], line);
    assert.equal(stripComment(line), '');
    assert.equal(firstToken(line), '');
    assert.equal(formatControllerVariables(line), line);
    assert.equal(format(line), line + '\r\n');
    assert.deepEqual(require('../src/symbol-map').findVariables(line), []);
    assert.deepEqual(require('../src/symbol-map').findSignals(line), []);
    assert.deepEqual(require('../src/controller-diagnostics').analyzeController(line, { languageLevel: 'subset' }).diagnostics, []);
  }
}
const commentedJob = '/JOB\n//NAME COMMENTS\n//INST\nNOP\nCOMM CALL JOB:MISSING\nCOMM JUMP *MISSING\nCOMM *FAKELABEL\nIFTHENEXP B000=ON\n\t COMM  SET D1  2  \n\t COMM ENDIF\nENDIF\nSETLOAD TL#(1) TOOLW=8.000\nEND\n';
const commentedIndex = buildProjectIndex([{ path: '/COMMENTS.JBI', text: commentedJob }]);
assert.deepEqual(analyze(commentedJob).diagnostics, []);
assert.deepEqual(commentedIndex.missingJobs, []);
assert.deepEqual(commentedIndex.jobs.get('COMMENTS').labels, []);
assert.deepEqual([...commentedIndex.variables.keys()], ['B0']);
assert.ok(format(commentedJob).includes('\t COMM  SET D1  2  \r\n'));
assert.doesNotThrow(() => preflight('COMMENTS.JBI', Buffer.from(commentedJob), {}));
assert.deepEqual(analyze('MSG "COMM CALL JOB:FAKE"\n').diagnostics, []);

// User commands extend only the supplied robot's vocabulary and never disable other checks.
const customOptions = { customInstructions: [' arcon ', 'ARCON', 'pstart', 'MY_CMD$'] };
assert.deepEqual(normalizeCustomInstructions(customOptions.customInstructions), ['ARCON', 'PSTART', 'MY_CMD$']);
assert.deepEqual(analyze('arcon\nPSTART JOB:WORK\nMY_CMD$ S000\n', customOptions).diagnostics, []);
assert.equal(analyze('ARCON').diagnostics[0].code, 'unknown-instruction');
assert.equal(analyze('MAKEPOS', customOptions).diagnostics[0].code, 'unknown-instruction');
assert.ok(analyze('ARCON\nIFTHENEXP I000=1\n', customOptions).diagnostics.some(d => d.code === 'unclosed-block'));
const customSuggestions = completionEntries('', [...customOptions.customInstructions, 'MOVJ']);
assert.equal(customSuggestions.filter(entry => entry.word === 'ARCON').length, 1);
assert.equal(customSuggestions.find(entry => entry.word === 'ARCON').kind, 'custom');
assert.equal(customSuggestions.filter(entry => entry.word === 'MOVJ').length, 1);
assert.ok(!completionEntries('MOVJ ', customOptions.customInstructions).some(entry => entry.word === 'ARCON'));
for (const invalid of ['ARCON', null, {}, [''], ['ARCON V=1'], ['*LABEL'], ['//INST'], ['CMD;SET'], [7], ['A'.repeat(65)], Array(257).fill('ARCON')]) {
  assert.throws(() => normalizeCustomInstructions(invalid), /Zusätzliche INFORM-Befehle/);
}
const customJob = '/JOB\n//NAME CUSTOM\n//INST\nNOP\nARCON\nEND\n';
assert.doesNotThrow(() => preflight('CUSTOM.JBI', Buffer.from(customJob), customOptions));
assert.throws(() => preflight('CUSTOM.JBI', Buffer.from(customJob), {}), /ARCON/);
const customFiles = [{ path: '/r1/CUSTOM.JBI', text: customJob }, { path: '/r2/OTHER.JBI', text: customJob.replace('//NAME CUSTOM', '//NAME OTHER') }];
const perRobot = file => file.path.startsWith('/r1/') ? customOptions : {};
const customIndex = buildProjectIndex(customFiles, perRobot);
assert.deepEqual(customIndex.jobs.get('CUSTOM').diagnostics, []);
assert.equal(customIndex.jobs.get('OTHER').diagnostics[0].code, 'unknown-instruction');
const customDocs = require('../src/documentation-project').buildDocumentationProject(customFiles, new Map(), { instructionOptions: perRobot });
assert.deepEqual(customDocs.diagnostics.filter(d => d.code === 'unknown-instruction').map(d => d.job), ['OTHER']);

for (const eol of ['\n', '\r\n']) {
  const job = ['/JOB', '//NAME CHECK', '//POS', '///NPOS 1,1,1,0,0,0',
    '///POSTYPE PULSE', 'C00000=0,0,0,0,0,0', 'BC00000=0', 'EC00000=0',
    '//INST', '///ATTR SC,RW', 'NOP', "' ARCON SETTOOL MAKEPOS", '*ARCON',
    'MSG "ARCON SETTOOL MAKEPOS"', 'CALL JOB:ARCON', 'SET S000 "ARCON"',
    'MOVJ C00000 VJ=10', 'END', ''].join(eol);
  assert.deepEqual(analyze(job).diagnostics, []);
  const invalidJob = job.replace('MOVJ C00000 VJ=10', '  ARCON');
  assert.deepEqual(analyze(invalidJob).diagnostics.filter(d => d.code === 'unknown-instruction').map(d => [d.line, d.start, d.end, d.code]), [[16, 2, 7, 'unknown-instruction']]);
  assert.ok(buildProjectIndex([{ path: '/CHECK.JBI', text: invalidJob }]).jobs.get('CHECK').diagnostics.some(d => d.code === 'unknown-instruction'));
  for (const profile of ['yrc1000', 'yrc1000micro']) {
    assert.doesNotThrow(() => preflight('CHECK.JBI', Buffer.from(job), { profile }));
    assert.throws(() => preflight('CHECK.JBI', Buffer.from(invalidJob), { profile }), /ARCON.*181276-1CD/);
  }
  // A second job or content after END must not hide unknown commands.
  assert.equal(analyze(job + 'MAKEPOS' + eol).diagnostics.at(-1).code, 'unknown-instruction');
  assert.equal(analyze(job + invalidJob).diagnostics.filter(d => d.severity === 'error').at(-1).code, 'unknown-instruction');
}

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
  for (const ending of ['END' + eol, 'END' + eol + eol, 'END' + eol + ' \t', "END ' done" + eol]) {
    assert.deepEqual(analyze(prefix + ending).diagnostics, []);
  }
  assert.deepEqual(analyze(prefix + "' END").diagnostics, []);
  assert.deepEqual(analyze(prefix + 'MSG "END"').diagnostics, []);
  assert.deepEqual(analyze(format(prefix + 'END')).diagnostics, []);
  const secondJob = prefix + 'END' + eol + eol + prefix + 'END';
  assert.deepEqual(analyze(secondJob).diagnostics.map(item => item.code), ['missing-end-blank-line']);
}

// Exact JBI indentation and separators, independent of the editor's tab width.
const formatWarnings = text => analyze(text).diagnostics.filter(d => ['inform-indentation', 'inform-spacing'].includes(d.code));
for (const eol of ['\n', '\r\n']) {
  const source = ['/JOB', '//NAME SPACING', '//POS', '///NPOS 0,0,0,0,0,0',
    'P00001=1.000,  2.000,3.000', '//INST', 'NOP', 'IFTHENEXP I000=1',
    '    SWITCH I001 CASE 0', '    CASE 1', '\t NOP', '    DEFAULT',
    "  'two  spaces\tkept  ", ' \t SET\tS000  "two  spaces\tand \' text"  ',
    '    ENDSWITCH', 'ELSEIFEXP I000=2', '\t FOR I001=1 TO 2',
    '\t\t WHILEEXP B000=ON', '\t\t\t NOP', '\t\t ENDWHILE', '\t NEXT I001',
    'ELSE', '\t MY_CMD\tI000', 'ENDIF', 'END', ''].join(eol);
  const output = format(source, { insertSpaces: true, tabSize: 8 });
  const expectedLines = ['/JOB', '//NAME SPACING', '//POS', '///NPOS 0,0,0,0,0,0',
    'P00001=1.000,  2.000,3.000', '//INST', 'NOP', 'IFTHENEXP I000=1',
    '\t SWITCH I001 CASE 0', '\t CASE 1', '\t\t NOP', '\t DEFAULT',
    "\t\t'two  spaces\tkept  ", '\t\t SET S000  "two  spaces\tand \' text"',
    '\t ENDSWITCH', 'ELSEIFEXP I000=2', '\t FOR I001=1 TO 2',
    '\t\t WHILEEXP B000=ON', '\t\t\t NOP', '\t\t ENDWHILE', '\t NEXT I001',
    'ELSE', '\t MY_CMD I000', 'ENDIF', 'END', ''];
  assert.equal(output, expectedLines.join('\r\n'));
  assert.equal(format(output), output, 'formatting must be idempotent');
  assert.deepEqual(formatWarnings(output), []);
  assert.deepEqual(analyze(output, { customInstructions: ['MY_CMD'] }).diagnostics, []);
  assert.ok(analyze(output).diagnostics.some(d => d.code === 'unknown-instruction'));
  const warnings = formatWarnings(source);
  assert.deepEqual(warnings.filter(d => d.code === 'inform-indentation').map(d => d.line), [8, 9, 10, 11, 12, 13, 14]);
  assert.deepEqual(warnings.filter(d => d.code === 'inform-spacing').map(d => [d.line, d.start, d.end]), [[13, 6, 7], [13, 37, 39], [22, 8, 9]]);
  assert.ok(warnings.every(d => d.severity === 'warning'));
  const options = { customInstructions: ['MY_CMD'] };
  assert.ok(preflight('SPACING.JBI', Buffer.from(source), options).diagnostics.some(d => d.code === 'inform-spacing'));
  const files = [{ path: '/SPACING.JBI', text: source }];
  assert.ok(buildProjectIndex(files, options).jobs.get('SPACING').diagnostics.some(d => d.code === 'inform-indentation'));
}
assert.deepEqual(formatWarnings('  //INST\nNOP\n').map(d => [d.line, d.start, d.end]), [[0, 0, 2]]);
assert.deepEqual(formatWarnings("IFTHENEXP B000=ON\n\t' comment\n\t NOP\nENDIF\n"), []);
assert.deepEqual(formatWarnings("IFTHENEXP B000=ON\n\t ' comment\n\tNOP\nENDIF\n").map(d => d.line), [1, 2]);
assert.equal(format('MSG  "say \\"hi\\"  here"  \' keep  tabs\t  \n'), 'MSG "say \\"hi\\"  here" \' keep  tabs\t  \r\n');
assert.equal(format('MSG "unfinished  text  \n'), 'MSG "unfinished  text  \r\n', 'unfinished strings must not be trimmed');
assert.equal(format("IFTHENEXP B000=ON\n\t'\n\t'   \nENDIF\n"), "IFTHENEXP B000=ON\n\t' \n\t' \nENDIF\n".replaceAll('\n', '\r\n'));
for (const eol of ['\n', '\r\n']) {
  for (const line of ['SET D140  EXPRESS D140 * 1000', 'SET D140 EXPRESS D140 * 1000',
    'SET D140  1', 'SET LD000  1', 'SET D[I000]  1', 'SET S000  "two  spaces"', 'set d140  1',
    'SET LI020  EXPRESS ( LI020 - 10000 ) *  1.000000E-01',
    'DIV  LI020 10', 'DIV LI020  10', 'DIV  LI020  10', 'div  li020  10',
    'MUL LR000  1.000000E+03', 'MUL LR000 1.000000E+03', 'mul lr000  1.000000e+03']) {
    assert.deepEqual(formatWarnings(line + eol), [], line);
    assert.equal(format(line + eol), line + '\r\n', line);
  }
}
for (const line of ['SET  D140  1', 'SET D140   1', 'SET D140\t1', 'SET D140  1  ',
  'ADD D140  1', 'SETX D140  1', 'SET D140  EXPRESS D140  * 1000',
  'DIV   LI020 10', 'DIV\tLI020 10', 'DIV LI020   10', 'DIVX  LI020 10',
  'MUL  LR000 1.000000E+03', 'MUL LR000   1.000000E+03', 'MUL LR000\t1.000000E+03', 'MULX LR000  1.000000E+03',
  'SET LI020  EXPRESS LI020 *   1.000000E-01', 'SET LI020  EXPRESS LI020 *\t1.000000E-01']) {
  assert.ok(formatWarnings(line + '\n').length, line);
  assert.deepEqual(formatWarnings(format(line + '\n')), [], line);
}
console.log('INFORM whitespace diagnostics and formatting tests passed');
