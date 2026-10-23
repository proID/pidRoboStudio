'use strict';

const t = require('./inform-operands');
const { validateCondition } = require('./inform-condition');
const { manualPages, supplementalSources } = require('../resources/inform-keywords.json');
const literal = words => value => words.split(' ').includes(t.upper(value));
const addr = names => value => t.address(value, names);
const tag = (name, predicate) => value => t.tag(value, name, predicate);
const optional = predicate => ({ optional: predicate });
const either = (...predicates) => value => predicates.some(predicate => predicate(value));
function sequence(values, ...specification) {
  function match(i, j) {
    if (j === specification.length) return i === values.length;
    const spec = specification[j];
    if (spec.optional) return match(i, j + 1) || (i < values.length && spec.optional(values[i]) && match(i + 1, j + 1));
    return i < values.length && spec(values[i]) && match(i + 1, j + 1);
  }
  return match(0, 0);
}
const pos = value => t.variable(value, 'P LP');
const ex = value => t.variable(value, 'EX LEX');
const bp = value => t.variable(value, 'BP LBP');
const group = value => /^(RB[12]|ST\d+)$/i.test(value);
const gnumber = value => t.gvar(value) || t.integer(value);
const timetag = tag('T', t.time);
const frame = value => /^(BF|RF|TF)$/i.test(value) || t.address(value, 'UF');
const samePosition = (a, b) => t.pvar(a) && t.pvar(b) && t.family(a) === t.family(b);
const typedNumber = (target, value) => t.nvar(value) || (t.family(target) === 'B' ? t.byte(value) :
  t.family(target) === 'I' ? t.int(value) : t.family(target) === 'D' ? t.double(value) : t.real(value));

function arithmetic(expression) {
  // Parse, never evaluate: preserve indirect addresses and exponent signs.
  const tokens = expression.match(/(?:TM|L?[BIDR])(?:\d+|\[(?:[^\[\]]|\[[^\]]*\])*\])|(?:\d+(?:\.\d*)?|\.\d+)(?:E[+-]?\d+)?|[()+*/-]/gi) || [];
  if (tokens.join('').toUpperCase() !== expression.replace(/\s/g, '').toUpperCase()) return false;
  let needValue = true, depth = 0;
  for (const token of tokens) {
    if (needValue) {
      if (token === '(') depth++;
      else if (token === '-' || token === '+') continue;
      else if (t.numeric(token) || t.variable(token, 'TM')) needValue = false;
      else return false;
    } else if (token === ')' && depth) depth--;
    else if (/^[+*/-]$/.test(token)) needValue = true;
    else return false;
  }
  return !needValue && depth === 0;
}

const rules = {};
function rule(names, syntax, validate) {
  for (const name of names.split(' ')) rules[name] = { syntax: syntax.replaceAll('$CMD', name), validate };
}
rule('NOP END CWAIT ADVINIT ADVSTOP CLS ELSE ENDIF DEFAULT ENDSWITCH ENDWHILE', '$CMD', a => a.length === 0);
rule('DOUT', 'DOUT OT#(...) ON|OFF|B|INVERT / OG#|OGH#(...) Byte|INVERT / OGU#(...) D', a =>
  sequence(a, addr('OT'), either(t.bit, literal('INVERT'))) || sequence(a, addr('OG OGH'), either(t.byte, literal('INVERT'))) || sequence(a, addr('OGU'), t.double));
rule('DIN', 'DIN B|LB IN#|OT#|IG#|OG#|SIN#|SOUT#|IGH#|OGH#(...) / DIN D|LD IGU#|OGU#(...)', a =>
  sequence(a, t.bvar, addr('IN OT IG OG SIN SOUT IGH OGH')) || sequence(a, t.dvar, addr('IGU OGU')));
rule('PULSE', 'PULSE OT#(...) [T=Zeit] / PULSE OG#|OGH#(...) Byte [T=Zeit] / PULSE OGU#(...) D [T=Zeit]', a =>
  sequence(a, addr('OT'), optional(timetag)) || sequence(a, addr('OG OGH'), t.byte, optional(timetag)) || sequence(a, addr('OGU'), t.double, optional(timetag)));
rule('ANTOUT', 'ANTOUT AT#(...) ON|OFF [ANT=Zeit|ANTDIS=Abstand] / ANTOUT AG#(...) Byte [...]', a => {
  const ant = optional(either(tag('ANT', either(t.ivar, t.number)), tag('ANTDIS', either(t.ivar, t.number))));
  return sequence(a, addr('AT'), literal('ON OFF'), ant) || sequence(a, addr('AG'), t.byte, ant);
});
rule('TIMER', 'TIMER T=0.001..65.535|I|LI', a => sequence(a, timetag));
rule('EI DI', '$CMD [LEVEL=0..255|Bnnn|LBnnn]', a =>
  sequence(a, optional(tag('LEVEL', v => t.integer(v, 0, 255) || /^(?:B|LB)\d+$/i.test(v)))));
// Group availability depends on the controller configuration; only check shape.
const shockGroup = v => /^(?:R|ST)[1-9]\d*$/i.test(v);
rule('SHCKRST', 'SHCKRST [Rn|STn]', a => sequence(a, optional(shockGroup)));
rule('SHCKSET', 'SHCKSET [Rn|STn] SSL#(1..7) [AXIS1=1..500 ... AXIS8=1..500]', a => {
  let i = shockGroup(a[0] || '') ? 1 : 0;
  if (!/^SSL#\([1-7]\)$/i.test(t.compact(a[i++]))) return false;
  const seen = new Set();
  for (; i < a.length; i++) {
    const axis = /^AXIS([1-8])=(.+)$/i.exec(a[i]);
    if (!axis || seen.has(axis[1]) || !t.integer(axis[2], 1, 500)) return false;
    seen.add(axis[1]);
  }
  return true;
});
rule('MSG', 'MSG "Text"|S|LS', a => sequence(a, t.text));
rule('INPUT', 'INPUT B|I|D|R', a => sequence(a, v => t.variable(v, 'B I D R')));
rule('PRINT', 'PRINT ["Formattext"] [numerische oder Zeichenkettenvariable]', a => sequence(a, optional(t.string), optional(either(t.nvar, t.svar))));
rule('PAUSE ABORT', '$CMD [IF Bedingung]', a => a.length === 0);
rule('RET', 'RET [numerischer oder Zeichenkettenwert] [IF Bedingung]', a => sequence(a, optional(either(t.numeric, t.text))));
rule('SETUALM', 'SETUALM 8000..8999|I|LI [Text] Byte [SMODE=0|1|2|B|LB]', a => sequence(a, either(t.ivar, v => t.integer(v, 8000, 8999)), optional(t.text), t.byte, optional(tag('SMODE', either(t.bvar, literal('0 1 2'))))));
rule('SETTM', 'SETTM TMnnn TSTART|TSTOP|TRESET|D|LD|D-Konstante|TMnnn', a => sequence(a, v => t.variable(v, 'TM'), either(literal('TSTART TSTOP TRESET'), t.double, v => t.variable(v, 'TM'))));
rule('INC DEC', '$CMD B|I|D|LB|LI|LD', a => sequence(a, t.gvar));
rule('AND OR NOT XOR', '$CMD B|LB Byte', a => sequence(a, t.bvar, t.byte));
rule('SQRT SIN COS ATAN', '$CMD R|LR R|LR|Realkonstante', a => sequence(a, t.rvar, t.real));
rule('ADD SUB', '$CMD numerisches-Ziel Quelle / $CMD Position gleiche-Positionsfamilie', a =>
  a.length === 2 && ((t.nvar(a[0]) && typedNumber(a[0], a[1])) || samePosition(a[0], a[1])));
rule('MUL DIV', '$CMD numerisches-Ziel Quelle / $CMD Position [(Element)] D|LD|D-Konstante', a =>
  (a.length === 2 && t.nvar(a[0]) && typedNumber(a[0], a[1])) || sequence(a, t.pvar, optional(t.element), t.double));
rule('CLEAR', 'CLEAR numerische-Variable Byteanzahl|ALL / CLEAR STACK|QUE|MPF|$ERRNO|numerische-Systemvariable', a =>
  sequence(a, t.nvar, either(v => t.integer(v, 0, 255), literal('ALL'))) || sequence(a, either(literal('STACK QUE MPF $ERRNO'), v => t.variable(v, 'B I D R', true))));
rule('SET', 'SET Ziel typgerechte-Quelle|arithmetischer-Ausdruck / SET OT#|FL LOGICEXP(...)', a => {
  if (a.length < 2) return false;
  // EXPRESS and TM operands are confirmed in the supplied external exports.
  if (t.upper(a[1]) === 'EXPRESS') return (t.nvar(a[0]) || t.address(a[0], 'OG OGU')) && arithmetic(a.slice(2).join(' '));
  if (t.nvar(a[0])) return a.length === 2 && t.numeric(a[1]) ? typedNumber(a[0], a[1]) : arithmetic(a.slice(1).join(' '));
  if (t.address(a[0], 'OG OGU')) return arithmetic(a.slice(1).join(' '));
  return a.length === 2 && ((t.svar(a[0]) && t.text(a[1])) || samePosition(a[0], a[1]));
});
rule('SETE', 'SETE P|BP|EX (1..255|B|LB) D|LD|D-Konstante / SETE P TL#(...)', a =>
  sequence(a, t.pvar, t.element, t.double) || sequence(a, pos, addr('TL')));
rule('GETE', 'GETE D|LD P|BP|EX (1..255|B|LB)', a => sequence(a, t.dvar, t.pvar, t.element));
rule('CNVRT', 'CNVRT PX-Ziel PX-Quelle BF|RF|TF|UF#(...)|MTF [TL#(...)]', a => sequence(a, t.pxvar, t.pxvar, t.frame, optional(addr('TL'))));
rule('MFRAME', 'MFRAME UF#(...)|P PX PX PX / MFRAME UF#(...)|P P [BP] BF|UUF#(...)', a =>
  sequence(a, either(addr('UF'), pos), t.pxvar, t.pxvar, t.pxvar) || sequence(a, either(addr('UF'), pos), pos, optional(bp), either(literal('BF'), addr('UUF'))));
rule('GETS', 'GETS typgerechtes-Ziel $Systemvariable|$RV|$ERRNO', a => {
  if (a.length !== 2) return false;
  if (t.upper(a[1]) === '$RV') return t.nvar(a[0]) || t.svar(a[0]);
  if (t.upper(a[1]) === '$ERRNO') return t.dvar(a[0]);
  return (t.nvar(a[0]) && t.variable(a[1], t.family(a[0]), true)) ||
    (t.pxvar(a[0]) && t.variable(a[1], 'PX', true));
});
rule('MULMAT', 'MULMAT P-Ziel P-links P-rechts', a => sequence(a, pos, pos, pos));
rule('INVMAT', 'INVMAT P-Ziel P-Quelle', a => sequence(a, pos, pos));
rule('GETPOS', 'GETPOS PX STEP#(...)', a => sequence(a, t.pxvar, addr('STEP')));
rule('VAL', 'VAL numerische-Variable Text [RADIX=Basis]', a => sequence(a, t.nvar, t.text, optional(tag('RADIX', gnumber))));
rule('VAL2STR', 'VAL2STR S|LS numerische-Variable', a => sequence(a, t.svar, t.nvar));
rule('ASC', 'ASC B|LB Text', a => sequence(a, t.bvar, t.text));
rule('CHR$', 'CHR$ S|LS Byte', a => sequence(a, t.svar, t.byte));
const stringIndex = either(t.gvar, v => t.integer(v, 0, 255));
rule('MID$', 'MID$ S|LS Text Start [Länge]', a => sequence(a, t.svar, t.text, stringIndex, optional(stringIndex)));
rule('LEN', 'LEN B|I|D|LB|LI|LD Text', a => sequence(a, t.gvar, t.text));
rule('CAT$', 'CAT$ S|LS Text Text', a => sequence(a, t.svar, t.text, t.text));
rule('STRSTR', 'STRSTR B|LB S|LS Text [B|LB]', a => sequence(a, t.bvar, t.svar, t.text, optional(t.bvar)));
rule('GETARG', 'GETARG lokale-Zielvariable IARG#(...)', a => sequence(a, v => t.variable(v, 'LB LI LD LR LS LP LBP LEX'), addr('IARG')));
rule('GETNAME', 'GETNAME S|LS globale-Variable|IN#(...)|OT#(...)', a => sequence(a, t.svar, either(v => t.variable(v, 'B I D R P BP EX'), addr('IN OT'))));
rule('SETFILE', 'SETFILE WEV#|PDF#(...) (Element) D|LD|D-Konstante', a => sequence(a, addr('WEV PDF'), t.element, t.double));
rule('GETFILE', 'GETFILE D|LD WEV#|PDF#(...) (Element)', a => sequence(a, t.dvar, addr('WEV PDF'), t.element));
rule('SETREG', 'SETREG MREG#(...) [LOW|HIGH] I|LI|I-Konstante', a => sequence(a, addr('MREG'), optional(literal('LOW HIGH')), t.int));
rule('GETREG', 'GETREG I|LI MREG#(...) [LOW|HIGH]', a => sequence(a, t.ivar, addr('MREG'), optional(literal('LOW HIGH'))));
rule('GETPRM', 'GETPRM D|LD KIND=4..7 PRMNO=Nummer [MAX|MIN|GRPNO=Gruppe]', a =>
  sequence(a, t.dvar, tag('KIND', either(t.gvar, v => t.integer(v, 4, 7))), tag('PRMNO', gnumber),
    optional(either(literal('MAX MIN'), tag('GRPNO', either(t.gvar, v => t.integer(v, 1, 16)))))) &&
    (t.upper(a[1]) !== 'KIND=4' || a.length === 4));
rule('SETPRM', 'SETPRM KIND=5|6 PRMNO=Nummer [GRPNO=Gruppe] D|LD', a =>
  sequence(a, tag('KIND', either(t.gvar, literal('5 6'))), tag('PRMNO', gnumber), optional(tag('GRPNO', gnumber)), t.dvar));
rule('FOR', 'FOR I|LI=Start TO Ende [STEP Schritt]', a => {
  // Export spelling: FOR I003 START= 0 TO 24 (SYS_RCP_LOAD/SAVE).
  if (t.ivar(a[0]) && /^START=/i.test(a[1] || '')) a = [a[0] + '=' + a[1].slice(6), ...a.slice(2)];
  const m = /^(.+?)=(.+)$/.exec(a[0] || '');
  return Boolean(m && t.ivar(m[1]) && gnumber(m[2]) && sequence(a.slice(1), literal('TO'), gnumber, optional(literal('STEP')), optional(gnumber)) &&
    (a.length === 3 || (a.length === 5 && t.upper(a[3]) === 'STEP')));
});
rule('NEXT', 'NEXT derselbe-I-oder-LI-Zähler-wie-FOR', a => sequence(a, t.ivar));
const caseValues = value => value.split(',').every(part => gnumber(part.trim()));
rule('CASE', 'CASE Fallwert', a => a.length > 0 && caseValues(a.join(' ')));
rule('SWITCH', 'SWITCH I|LI CASE erster-Fallwert', a => a.length >= 3 && t.ivar(a[0]) && t.upper(a[1]) === 'CASE' && caseValues(a.slice(2).join(' ')));
rule('MSHIFT', 'MSHIFT PX-Ziel BF|RF|TF|UF#(...)|MTF PX-Referenz PX-versetzt', a => sequence(a, t.pxvar, t.frame, t.pxvar, t.pxvar));
rule('SFTON', 'SFTON [RBn] P [BP] [EX] BF|RF|TF|UF#(...) / SFTON [RBn] BP|EX', a =>
  sequence(a, optional(group), pos, optional(bp), optional(ex), frame) || sequence(a, optional(group), either(bp, ex)));
rule('SFTOF', 'SFTOF [RBn|ST]', a => sequence(a, optional(v => /^(RB[12]|ST)$/i.test(v))));
rule('WVOF', 'WVOF [RBn]', a => sequence(a, optional(v => /^RB[12]$/i.test(v))));
rule('TOOLON TOOLOF', '$CMD [UNIT1|UNIT2]', a => sequence(a, optional(literal('UNIT1 UNIT2'))));
rule('WVON', 'WVON [RBn] WEV#(...) [DIR=0|1] / WVON [RBn] AMP=... FREQ=... [ANGL=...] [DIR=0|1]', a => {
  const dir = optional(tag('DIR', either(t.gvar, literal('0 1'))));
  return sequence(a, optional(group), addr('WEV'), dir) || sequence(a, optional(group), tag('AMP', either(t.gvar, v => t.number(v, 0.1, 99.9))),
    tag('FREQ', either(t.gvar, v => t.number(v, 1, 5))), optional(tag('ANGL', either(t.gvar, v => t.number(v, 0.1, 180)))), dir);
});
rule('DIALOG', 'DIALOG B DIALSB B B S B B S [weitere DIALSB B B S [B B S]]', a => {
  if (!t.variable(a[0], 'B')) return false;
  let i = 1, count = 0;
  while (i < a.length) {
    if (t.upper(a[i++]) !== 'DIALSB' || ++count > 5) return false;
    const end = a.findIndex((v, n) => n >= i && t.upper(v) === 'DIALSB');
    const part = a.slice(i, end < 0 ? a.length : end);
    if (!(sequence(part, t.bvar, t.bvar, t.svar, t.bvar, t.bvar, t.svar) || (count > 1 && sequence(part, t.bvar, t.bvar, t.svar)))) return false;
    i += part.length;
  }
  return count > 0;
});

const callArgument = either(t.numeric, t.text, t.pvar);
function callOrJump(a, jump) {
  if (!a.length) return false;
  let i = 1;
  const target = a[0];
  if (/^JOB:[A-Z0-9_$-]+$/i.test(target)) {
    if (!jump && /^\(.*\)$/.test(a[i] || '')) {
      // Strings may contain commas; tokenize arguments without evaluating them.
      const args = a[i++].slice(1, -1).split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/);
      if (args.length < 1 || args.length > 8 || args.some(v => !callArgument(v.trim()))) return false;
    } else if (!jump && /^ARGF/i.test(a[i] || '')) {
      // External arguments use the same value types as pendant arguments.
      // Confirmed export: CALL JOB:FC_MODULO ARGFB032 ARGF2.
      let count = 0;
      while (/^ARGF/i.test(a[i] || '')) {
        if (++count > 8 || !callArgument(a[i++].slice(4))) return false;
      }
    }
  } else if (jump && (/^\*[A-Z0-9_$-]+$/i.test(target) ||
      (/^LABEL:/i.test(target) && either(t.bvar, t.svar, addr('IG'))(target.slice(6))))) {
    return sequence(a.slice(i), optional(tag('LBLST', gnumber)), optional(tag('LBLDF', gnumber)));
  } else if (t.address(target, 'JET')) {
    if (!tag('ENTRY', gnumber)(a[i++] || '')) return false;
  } else if (!either(v => t.variable(v, 'B I D S LB LI LD LS'), addr('IG'), literal('QUE'))(target)) return false;
  return sequence(a.slice(i), optional(addr('UF')));
}
rule('JUMP', 'JUMP *Label|LABEL:Variable|JOB:Name|Variable|IG#(...)|QUE|JET#(...) [Zusätze] [IF ...]', a => callOrJump(a, true));
rule('CALL', 'CALL JOB:Name [(bis zu 8 Argumente)]|Variable|IG#(...)|QUE|JET#(...) [Zusätze] [IF ...]', a => callOrJump(a, false));

const motionTags = {
  MOVJ: 'VJ PL SPDL MT MTE ACC DEC', MOVL: 'V VR VE VMAX PL CR SPDL PD MTE ACC DEC',
  MOVC: 'V VR VE PL SPDL MTE ACC DEC COORD', MOVS: 'V VR VE PL SPDL ACC DEC',
  IMOV: 'V VR VE VJ PL ACC DEC', SPEED: 'VJ V VR VE'
};
function motion(command, a) {
  let i = 0, robot = false, station = false, coordinate = false;
  if (command !== 'SPEED') {
    // Teach-position references in exports: Cnnnnn, BCnnnnn, ECnnnnn.
    while (i < a.length && (t.pvar(a[i]) || /^(?:BC|EC|C)\d+$/i.test(a[i]))) {
      robot ||= pos(a[i]) || /^C\d+$/i.test(a[i]);
      station ||= ex(a[i]) || /^EC\d+$/i.test(a[i]); i++;
    }
    if (/^T\d+$/i.test(a[i] || '') && command !== 'IMOV') i++;
    if (command === 'IMOV' && !robot && !station) return false;
  }
  const seen = new Set();
  while (i < a.length) {
    const value = a[i++], word = t.upper(value);
    const m = /^([A-Z]+)=(.+)$/i.exec(value);
    if (m) {
      const name = t.upper(m[1]), operand = m[2];
      if (!motionTags[command].split(' ').includes(name) || seen.has(name)) return false;
      seen.add(name);
      if (name === 'PL' ? !(t.gvar(operand) || t.integer(operand, 0, 8)) :
        name === 'SPDL' ? operand !== '0' : name === 'COORD' ? !literal('0 1')(operand) :
        !(t.gvar(operand) || t.number(operand))) return false;
      if (name === 'VJ' && t.number(operand) && !t.number(operand, 0.01, 100)) return false;
      if (['ACC', 'DEC'].includes(name) && t.number(operand) && !t.number(operand, 20, 100)) return false;
      if (command === 'IMOV' && name === 'VJ' && robot) return false;
    } else if (['CHK', 'NWAIT', 'FPT'].includes(word)) {
      if (seen.has(word) || (word === 'CHK' && command !== 'MOVJ') || (word === 'FPT' && command !== 'MOVC') || command === 'SPEED') return false;
      seen.add(word);
    } else if (word === 'ENWAIT') {
      if (!['MOVJ', 'MOVL', 'MOVC', 'MOVS'].includes(command) || seen.has(word)) return false;
      seen.add(word);
      if (!either(timetag, tag('DIS', either(t.gvar, v => t.number(v, 0, 6553.5))))(a[i++] || '')) return false;
    } else if (word === 'UNTIL') {
      if (!['MOVJ', 'MOVL', 'IMOV'].includes(command) || seen.has(word)) return false;
      seen.add(word);
      if (/^LOGICEXP(?=\s|\(|$)/i.test(a[i] || '')) {
        // Logical UNTIL: Yaskawa Knowledge Center, MOV UNTIL Instruction (YAS4.41+).
        const expression = [a[i++].slice('LOGICEXP'.length)];
        while (i < a.length && !/^(?:[A-Z]+=|CHK$|NWAIT$|FPT$|ENWAIT$|UNTIL$|TRAP$|[A-Z]*SRCH$|\+MOV|\+IMOV)/i.test(a[i]) && !t.frame(a[i])) expression.push(a[i++]);
        if (validateCondition(expression.join(' '), { forced: false, joins: ['AND', 'OR', 'ANDEXP', 'OREXP'] })) return false;
      } else {
        const condition = a[i++] || '', match = /^(IN#\(.+\))=(.+)$/i.exec(condition);
        if (!match || !t.address(match[1], 'IN') || !t.bit(match[2])) return false;
      }
    } else if (word === 'TRAP') {
      if (command === 'SPEED' || seen.has(word) || !/^\*[A-Z0-9_$-]+$/i.test(a[i++] || '')) return false;
      seen.add(word);
    } else if (t.frame(value) && command === 'IMOV' && robot && !coordinate) coordinate = true;
    else if (/^(SRCH|ASRCH|HPSRCH|NSRCH|\+MOVJ|\+MOVL|\+MOVC|\+MOVS|\+IMOV)$/i.test(value)) {
      // Full operand grammar belongs to separate option manuals. Check only
      // the documented host command; keep the option-owned tail opaque.
      const hosts = { SRCH: ['MOVL', 'IMOV'], ASRCH: ['MOVL'], HPSRCH: ['MOVL'], NSRCH: ['MOVJ', 'MOVL', 'IMOV'] };
      if ((hosts[word] && !hosts[word].includes(command)) || (word === '+IMOV' && command !== 'IMOV') || command === 'SPEED') return false;
      return command !== 'IMOV' || !robot || coordinate;
    } else return false;
  }
  if (command === 'IMOV' && robot && !coordinate) return false;
  for (const exclusive of [['PL', 'CR', 'SPDL', 'PD'], ['NWAIT', 'ENWAIT']]) {
    if (exclusive.filter(name => seen.has(name)).length > 1) return false;
  }
  if (command !== 'SPEED' && ['V', 'VR', 'VE', 'VMAX', 'VJ'].filter(name => seen.has(name)).length > 1) return false;
  return true;
}
for (const command of Object.keys(motionTags)) rule(command, `${command} Positionsbezug und zulässige Tags (${motionTags[command]})${command === 'IMOV' ? '; Roboterzweig mit Koordinatensystem' : ''}`, a => motion(command, a));
rule('REFP', 'REFP 1..8 [RBn|STn] [Positionsbezug]', a =>
  a.length > 0 && t.integer(a[0], 1, 8) && sequence(a.slice(1), optional(group), optional(either(t.pvar, v => /^(C|BC|EC)\d+$/i.test(v))), optional(bp), optional(ex)));

function instructionSyntax(line) {
  const command = /^\s*(\S+)/.exec(line)?.[1]?.toUpperCase();
  if (!command || command === 'COMM' || ['IFTHENEXP', 'ELSEIFEXP', 'WHILEEXP', 'WAIT'].includes(command)) return null;
  // Do not impose guessed grammars on custom or supplemental command names.
  if (!rules[command]) return null;
  const parsed = t.tokenize(line);
  const source = supplementalSources[command]?.syntaxReference || `181276-1CD, PDF-S. ${manualPages[command]}`;
  const fail = (message, token) => ({ start: token?.start ?? parsed.tokens[0]?.start ?? 0,
    end: token?.end ?? Math.max(1, line.length), message: `${command}: ${message} (${source})`,
    severity: 'error', code: 'inform-operand-syntax', manualPage: manualPages[command] });
  if (parsed.error) return fail(parsed.error.message, parsed.error);
  let args = parsed.tokens.slice(1);
  if (['JUMP', 'CALL', 'RET', 'PAUSE', 'ABORT', 'PULSE'].includes(command)) {
    const i = args.findIndex(token => /^(IF|IFEXPRESS)(?=\s|\(|$)/i.test(token.value));
    if (i >= 0) {
      const token = args[i], prefix = /^(IFEXPRESS|IF)/i.exec(token.value)[0];
      const expression = line.slice(token.start + prefix.length);
      const multi = prefix.toUpperCase() === 'IFEXPRESS' || /^\s*\(/.test(expression);
      const error = validateCondition(expression, { offset: token.start + prefix.length, forced: false,
        single: !multi, joins: ['AND', 'OR', 'ANDEXP', 'OREXP'] });
      if (error) return error;
      args = args.slice(0, i);
    }
  }
  if (command === 'SET' && args[1] && /^LOGICEXP(?=\s|\(|$)/i.test(args[1].value)) {
    if (!t.address(args[0].value, 'OT') && !t.variable(args[0].value, 'FL')) return fail('LOGICEXP benötigt OT#(...) oder FL als Ziel.', args[0]);
    const offset = args[1].start + 'LOGICEXP'.length;
    return validateCondition(line.slice(offset), { offset, forced: false, joins: ['AND', 'OR', 'ANDEXP', 'OREXP'] });
  }
  if (!rules[command].validate(args.map(token => token.value))) return fail(`Operanden fehlen oder passen nicht. Erwartet: ${rules[command].syntax}`, args[0]);
  return null;
}

module.exports = { instructionSyntax, rules, arithmetic };
