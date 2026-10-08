'use strict';

// 181276-1CD, section 1.7 (PDF pages 37, 43–44): external JBI
// comparisons and ANDEXP/OREXP groups; direct WAIT conditions on pages 53–57.
// This checks expression structure,
// not controller-specific operand types or indirect address values.
function conditionSyntax(codeLine) {
  const command = /^\s*(IFTHENEXP|ELSEIFEXP|WHILEEXP|WAIT)(?=\s|\(|$)/i.exec(codeLine);
  if (!command) return null;
  const wait = command[1].toUpperCase() === 'WAIT';
  // WAIT's expression attachment has its own grammar (manual PDF page 333).
  // Keep it outside this direct-comparison check until that grammar is covered.
  if (wait && /^\s*(?:FOR\s*\(|FOREXPRESS\b)/i.test(codeLine.slice(command[0].length))) return null;
  const tokens = [];
  const failure = (start, end, message) => ({ start, end, message, severity: 'error', code: 'inform-condition-syntax' });
  let index = command[0].length;
  while (index < codeLine.length) {
    if (/\s/.test(codeLine[index])) { index++; continue; }
    const start = index;
    const character = codeLine[index];
    let kind = 'operand';
    if (character === '"') {
      kind = 'string';
      index++;
      while (index < codeLine.length && codeLine[index] !== '"') {
        if (codeLine[index] === '\\') index++;
        index++;
      }
      if (index >= codeLine.length) return failure(start, codeLine.length, 'Bedingung: Schließendes Anführungszeichen fehlt.');
      index++;
    } else if ('()'.includes(character)) {
      kind = character; index++;
    } else if ('<>=!'.includes(character)) {
      kind = 'comparison';
      while (index < codeLine.length && '<>=!'.includes(codeLine[index])) index++;
    } else {
      // Keep array indices and signal arguments inside one operand, including
      // nested indirect forms. Their parentheses are not boolean groups.
      while (index < codeLine.length && !/[\s()<>=!"\[\]]/.test(codeLine[index])) index++;
      while (codeLine[index] === '[' || (codeLine[index] === '(' && codeLine[index - 1] === '#')) {
        const brackets = [];
        do {
          const ch = codeLine[index++];
          if (ch === '[') brackets.push(']');
          else if (ch === '(') brackets.push(')');
          else if (ch === ']' || ch === ')') {
            if (brackets.pop() !== ch) return failure(index - 1, index, 'Bedingung: Unpassende Klammer im Operanden.');
          }
        } while (index < codeLine.length && brackets.length);
        if (brackets.length) return failure(start, index, `Bedingung: Schließende Klammer „${brackets.at(-1)}“ im Operanden fehlt.`);
      }
      if (index === start) return failure(start, start + 1, 'Bedingung: Unerwartetes Zeichen.');
    }
    const value = codeLine.slice(start, index).toUpperCase();
    if (kind === 'operand' && ['ANDEXP', 'OREXP'].includes(value)) kind = 'join';
    tokens.push({ kind, value, start, end: index });
  }

  if (wait) {
    // Optional WAIT timeout, documented on PDF pages 53–57. Do not let its
    // equals sign hide a missing comparison operator in the actual condition.
    const timeout = tokens.findIndex(token => token.kind === 'operand' && token.value === 'T');
    if (timeout >= 0) {
      const suffix = tokens.slice(timeout);
      if (suffix.length !== 3 || suffix[1].value !== '=' || suffix[2].kind !== 'operand') {
        return failure(suffix[0].start, suffix.at(-1).end, 'WAIT: Zeitangabe als T=Wert am Befehlsende erwartet.');
      }
      tokens.splice(timeout);
      // Timed-only WAIT is present in the supplied controller export.
      if (!tokens.length) return null;
    }
  }
  const example = wait ? 'IN#(148)=OFF' : 'B020=1';
  let state = 'condition';
  const groups = [];
  const isOperand = token => token.kind === 'operand' || token.kind === 'string';
  const at = (token, message) => failure(token.start, token.end, message);
  for (let position = 0; position < tokens.length; position++) {
    const token = tokens[position];
    if (state === 'condition') {
      if (token.kind === '(') { groups.push(token); continue; }
      if (!isOperand(token)) return at(token, 'Bedingung: Linker Operand oder ON/OFF erwartet.');
      // ON and OFF alone are documented forced conditions. A quoted "ON"
      // is a string operand, never a forced condition.
      state = !wait && token.kind === 'operand' && ['ON', 'OFF'].includes(token.value) && tokens[position + 1]?.kind !== 'comparison' ? 'join' : 'comparison';
    } else if (state === 'comparison') {
      if (token.kind !== 'comparison') return at(token, `Bedingung: Vergleichsoperator fehlt; erwartet wird =, <>, >, >=, < oder <= (z. B. ${example}).`);
      if (!['=', '<>', '>', '>=', '<', '<='].includes(token.value)) return at(token, `Bedingung: Ungültiger Vergleichsoperator „${token.value}“; erlaubt sind =, <>, >, >=, < und <=.`);
      state = 'right';
    } else if (state === 'right') {
      if (!isOperand(token)) return at(token, 'Bedingung: Rechter Operand nach dem Vergleichsoperator fehlt.');
      state = 'join';
    } else if (token.kind === 'join') {
      state = 'condition';
    } else if (token.kind === ')' && groups.length) {
      groups.pop();
    } else {
      return at(token, token.kind === ')' ? 'Bedingung: Schließende Klammer ohne passende öffnende Klammer.' : 'Bedingung: ANDEXP oder OREXP zwischen Teilbedingungen erwartet.');
    }
  }
  const last = tokens.at(-1) || { start: command[0].length - command[1].length, end: command[0].length };
  if (state === 'condition') return at(last, 'Bedingung fehlt; Vergleich oder ON/OFF erwartet.');
  if (state === 'comparison') return at(last, `Bedingung: Vergleichsoperator und rechter Operand fehlen (z. B. ${example}).`);
  if (state === 'right') return at(last, 'Bedingung: Rechter Operand nach dem Vergleichsoperator fehlt.');
  if (groups.length) return at(groups.at(-1), 'Bedingung: Schließende Klammer „)“ fehlt.');
  return null;
}

module.exports = { conditionSyntax };
