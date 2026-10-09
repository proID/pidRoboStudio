'use strict';

const { comparisonError, time } = require('./inform-operands');

// 181276-1CD: block expressions (37, 43–44), WAIT (53–57),
// IF/RELEXPR and attachments (313–346). Preserve original diagnostic offsets.
function validateCondition(expression, options = {}) {
  const { offset = 0, mode = 'expression', forced = true, joins = ['ANDEXP', 'OREXP'], single = false } = options;
  const failure = (start, end, message) => ({ start: offset + start, end: offset + Math.max(start + 1, end),
    message, severity: 'error', code: 'inform-condition-syntax' });
  const tokens = [];
  let index = 0;
  while (index < expression.length) {
    if (/\s/.test(expression[index])) { index++; continue; }
    const start = index, character = expression[index];
    let kind = 'operand';
    if (character === '"') {
      kind = 'string'; index++;
      while (index < expression.length && expression[index] !== '"') {
        if (expression[index] === '\\') index++;
        index++;
      }
      if (index >= expression.length) return failure(start, index, 'Bedingung: Schließendes Anführungszeichen fehlt.');
      index++;
    } else if ('()'.includes(character)) {
      kind = character; index++;
    } else if ('<>=!'.includes(character)) {
      kind = 'comparison';
      while (index < expression.length && '<>=!'.includes(expression[index])) index++;
    } else {
      while (index < expression.length && !/[\s()<>=!"\[\]]/.test(expression[index])) index++;
      while (expression[index] === '[' || (expression[index] === '(' && expression[index - 1] === '#')) {
        const brackets = [];
        do {
          const ch = expression[index++];
          if (ch === '[') brackets.push(']');
          else if (ch === '(') brackets.push(')');
          else if (ch === ']' || ch === ')') {
            if (brackets.pop() !== ch) return failure(index - 1, index, 'Bedingung: Unpassende Klammer im Operanden.');
          }
        } while (index < expression.length && brackets.length);
        if (brackets.length) return failure(start, index, 'Bedingung: Schließende Klammer im Operanden fehlt.');
      }
      if (index === start) return failure(start, start + 1, 'Bedingung: Unerwartetes Zeichen.');
    }
    const value = expression.slice(start, index);
    if (kind === 'operand' && joins.includes(value.toUpperCase())) kind = 'join';
    tokens.push({ kind, value, start, end: index });
  }

  if (options.timeout) {
    const timeout = tokens.findIndex(token => token.kind === 'operand' && token.value.toUpperCase() === 'T');
    if (timeout >= 0) {
      const suffix = tokens.slice(timeout);
      if (suffix.length !== 3 || suffix[1].value !== '=' || suffix[2].kind !== 'operand') {
        return failure(suffix[0].start, suffix.at(-1).end, 'WAIT: Zeitangabe als T=Wert am Befehlsende erwartet.');
      }
      if (!time(suffix[2].value)) return failure(suffix[2].start, suffix[2].end, 'WAIT: T erwartet 0.001–65.535 Sekunden oder eine I-/LI-Variable.');
      tokens.splice(timeout);
      if (!tokens.length && options.timedOnly) return null;
    }
  }
  const at = (token, message) => failure(token.start, token.end, message);
  const isOperand = token => token.kind === 'operand' || token.kind === 'string';
  let state = 'condition', left, operator, comparisons = 0;
  const groups = [];
  for (let position = 0; position < tokens.length; position++) {
    const token = tokens[position];
    if (state === 'condition') {
      if (token.kind === '(') { groups.push(token); continue; }
      if (!isOperand(token)) return at(token, 'Bedingung: Linker Operand oder ON/OFF erwartet.');
      left = token;
      state = forced && token.kind === 'operand' && /^(ON|OFF)$/i.test(token.value) && tokens[position + 1]?.kind !== 'comparison' ? 'join' : 'comparison';
    } else if (state === 'comparison') {
      if (token.kind !== 'comparison') return at(token, `Bedingung: Vergleichsoperator fehlt; erwartet wird =, <>, >, >=, < oder <= (z. B. ${mode === 'wait' ? 'IN#(148)=OFF' : 'B020=1'}).`);
      if (!['=', '<>', '>', '>=', '<', '<='].includes(token.value)) return at(token, 'Bedingung: Ungültiger Vergleichsoperator; erlaubt sind =, <>, >, >=, < und <=.');
      operator = token.value; state = 'right';
    } else if (state === 'right') {
      if (!isOperand(token)) return at(token, 'Bedingung: Rechter Operand nach dem Vergleichsoperator fehlt.');
      const error = comparisonError(left.value, operator, token.value, mode);
      if (error) return at(token, `Bedingung: ${error}`);
      comparisons++; state = 'join';
    } else if (token.kind === 'join' && !single) {
      state = 'condition';
    } else if (token.kind === ')' && groups.length) {
      groups.pop();
    } else {
      return at(token, token.kind === ')' ? 'Bedingung: Schließende Klammer ohne passende öffnende Klammer.' :
        single ? 'Hier ist genau ein Vergleich zulässig.' : `Bedingung: ${joins.join(' oder ')} zwischen Teilbedingungen erwartet.`);
    }
  }
  const last = tokens.at(-1) || { start: Math.max(0, expression.length - 1), end: expression.length };
  if (state !== 'join') return at(last, state === 'comparison' ? 'Bedingung: Vergleichsoperator und rechter Operand fehlen.' : 'Bedingung: Unvollständiger Vergleich oder leere Bedingung.');
  if (groups.length) return at(groups.at(-1), 'Bedingung: Schließende Klammer fehlt.');
  if (single && comparisons !== 1) return at(last, 'Hier ist genau ein Vergleich erforderlich.');
  return null;
}

function conditionSyntax(line) {
  const command = /^\s*(IFTHENEXP|ELSEIFEXP|WHILEEXP|WAIT)(?=\s|\(|$)/i.exec(line);
  if (!command) return null;
  const wait = command[1].toUpperCase() === 'WAIT';
  let offset = command[0].length;
  const attachment = wait && /^\s*(?:FOR(?=\s*\()|FOREXPRESS\b)/i.exec(line.slice(offset));
  if (attachment) offset += attachment[0].length;
  return validateCondition(line.slice(offset), { offset, mode: wait && !attachment ? 'wait' : 'expression',
    forced: !wait, timeout: wait, timedOnly: wait && !attachment, single: wait && !attachment,
    joins: attachment ? ['AND', 'OR', 'ANDEXP', 'OREXP'] : ['ANDEXP', 'OREXP'] });
}

module.exports = { conditionSyntax, validateCondition };
