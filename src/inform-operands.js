'use strict';

// Static operand shapes from 181276-1CD. Variable contents and indirect
// addresses are deliberately not evaluated. All predicates consume a whole token.
const INTEGER = /^[+-]?\d+$/;
const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:E[+-]?\d+)?$/i;
const FAMILIES = /^(\$?)(LBP|LPX|LEX|PX|BP|EX|LB|LI|LD|LR|LS|LP|TM|TF|FL|B|I|D|R|S|P)(\d+|\[.*\])$/i;
const upper = value => String(value ?? '').toUpperCase();
const compact = value => upper(value).replace(/\s/g, '');
function integer(value, min = -2147483648, max = 2147483647) {
  return INTEGER.test(value) && Number(value) >= min && Number(value) <= max;
}
function number(value, min = -Infinity, max = Infinity) {
  return NUMBER.test(value) && Number.isFinite(Number(value)) && Number(value) >= min && Number(value) <= max;
}
function variable(value, families = 'B I D R S P BP EX PX LB LI LD LR LS LP LBP LEX LPX TM TF FL', system = false) {
  const match = FAMILIES.exec(compact(value));
  if (!match || Boolean(match[1]) !== system || !families.split(' ').includes(match[2].toUpperCase())) return false;
  return !match[3].startsWith('[') || index(match[3].slice(1, -1));
}
function index(value) {
  return integer(value, 0) || variable(value, 'B I D LB LI LD');
}
function family(value) { return FAMILIES.exec(compact(value))?.[2]?.toUpperCase().replace(/^L/, ''); }
const bvar = value => variable(value, 'B LB');
const ivar = value => variable(value, 'I LI');
const dvar = value => variable(value, 'D LD');
const rvar = value => variable(value, 'R LR');
const svar = value => variable(value, 'S LS');
const nvar = value => variable(value, 'B I D R LB LI LD LR');
const gvar = value => variable(value, 'B I D LB LI LD');
const pvar = value => variable(value, 'P BP EX LP LBP LEX');
const pxvar = value => variable(value, 'PX LPX P LP'); // PX aliases P for a single robot group.
const byte = value => bvar(value) || integer(value, 0, 255);
const int = value => ivar(value) || integer(value, -32768, 32767);
const double = value => dvar(value) || integer(value);
const real = value => rvar(value) || number(value);
const numeric = value => nvar(value) || number(value) || (/^[+-]/.test(value) && nvar(value.slice(1)));
const string = value => /^"(?:[^"\\]|\\.)*"$/.test(value);
const text = value => svar(value) || string(value);
const bit = value => /^(ON|OFF)$/i.test(value) || bvar(value);
const time = value => ivar(value) || number(value, 0.001, 65.535);
const ADDRESS_LIMITS = { IN: [1, 4096], OT: [1, 4096], IG: [1, 512], OG: [1, 512],
  IGH: [1, 1024], OGH: [1, 1024], IGU: [1, 64], OGU: [1, 64], AT: [1, 32], AG: [1, 16],
  TL: [0, 63], UF: [1, 63], UUF: [1, 63], WEV: [1, 255] };
function address(value, names, limits = true) {
  const match = /^([A-Z]+)#\((.+)\)$/i.exec(compact(value));
  if (!match || !names.split(' ').includes(match[1]) || !index(match[2])) return false;
  const range = limits && ADDRESS_LIMITS[match[1]];
  return !range || !INTEGER.test(match[2]) || integer(match[2], ...range);
}
function tag(value, name, predicate) {
  const match = /^([^=]+)=(.+)$/.exec(value);
  return Boolean(match && compact(match[1]) === name && predicate(match[2].trim()));
}
const frame = value => /^(BF|RF|TF|MTF)$/i.test(value) || address(value, 'UF');
const element = value => /^\(.*\)$/.test(value) && (bvar(value.slice(1, -1)) || integer(value.slice(1, -1).trim(), 1, 255));

// Split instruction operands, retaining quoted strings, array indices, argument
// lists and parenthesized expressions. Offsets always refer to the original line.
function tokenize(line) {
  const tokens = [];
  let i = 0;
  while (i < line.length) {
    if (/\s/.test(line[i])) { i++; continue; }
    const start = i, stack = [];
    let quoted = false;
    while (i < line.length) {
      const c = line[i];
      if (c === '\\' && quoted) { i += 2; continue; }
      if (c === '"') quoted = !quoted;
      else if (!quoted) {
        if (c === '(' || c === '[') stack.push(c === '(' ? ')' : ']');
        else if (c === ')' || c === ']') {
          if (stack.pop() !== c) return { tokens, error: { start: i, end: i + 1, message: 'Unpassende schließende Klammer.' } };
        }
        if (/\s/.test(c) && !stack.length) break;
      }
      i++;
    }
    if (quoted || stack.length) return { tokens, error: { start, end: Math.max(start + 1, line.length),
      message: quoted ? 'Schließendes Anführungszeichen fehlt.' : 'Schließende Klammer fehlt.' } };
    tokens.push({ value: line.slice(start, i), start, end: i });
  }
  // Existing whitespace around tag assignments is legal; do not change strings.
  for (let n = 1; n < tokens.length; n++) {
    if (tokens[n].value === '=' && n + 1 < tokens.length) {
      tokens.splice(n - 1, 3, { value: tokens[n - 1].value + '=' + tokens[n + 1].value,
        start: tokens[n - 1].start, end: tokens[n + 1].end }); n--;
    } else if (tokens[n].value.startsWith('=') && !tokens[n - 1].value.endsWith('=')) {
      tokens.splice(n - 1, 2, { value: tokens[n - 1].value + tokens[n].value, start: tokens[n - 1].start, end: tokens[n].end }); n--;
    } else if (tokens[n - 1].value.endsWith('=')) {
      tokens.splice(n - 1, 2, { value: tokens[n - 1].value + tokens[n].value, start: tokens[n - 1].start, end: tokens[n].end }); n--;
    }
  }
  return { tokens };
}

function comparisonError(left, op, right, mode = 'expression') {
  const signalBit = address(left, mode === 'wait' ? 'IN OT SIN SOUT' : 'IN OT') ||
    (mode !== 'wait' && variable(left, 'FL TF'));
  if (signalBit) return op === '=' && bit(right) ? null : 'Bitbedingungen erwarten = und ON, OFF oder eine B-/LB-Variable.';
  if (address(left, mode === 'wait' ? 'IG OG IGH OGH' : 'IG OG') || (mode === 'wait' && bvar(left))) {
    return ['=', '<>'].includes(op) && byte(right) ? null : 'Gruppenbedingungen erwarten = oder <> und einen Byteoperanden.';
  }
  if (address(left, 'IGU OGU')) return double(right) ? null : 'Benutzergruppen erwarten eine D-/LD-Variable oder D-Konstante.';
  if (mode !== 'wait') {
    if (svar(left)) return text(right) ? null : 'Zeichenkettenvergleich erwartet Text oder S-/LS-Variable.';
    if (nvar(left) || variable(left, 'TM')) {
      // B=ON/OFF also occurs in the project's established external job forms.
      if (bvar(left) && /^(ON|OFF)$/i.test(right)) return null;
      if (nvar(right)) return null;
      const type = family(left);
      if ((type === 'B' ? integer(right, 0, 255) : type === 'I' ? integer(right, -32768, 32767) :
        type === 'R' ? number(right) : integer(right))) return null;
      return 'Numerischer Vergleich erwartet eine numerische Variable oder eine zum linken Typ passende Konstante.';
    }
  }
  return 'Unzulässiger linker Vergleichsoperand oder ungültige Adresse.';
}

module.exports = { upper, compact, integer, number, variable, family, index, bvar, ivar, dvar, rvar, svar, nvar, gvar,
  pvar, pxvar, byte, int, double, real, numeric, string, text, bit, time, address, tag, frame, element, tokenize, comparisonError };
