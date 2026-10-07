'use strict';

const OPENERS = new Map([
  ['IFTHEN', 'ENDIF'], ['IFTHENEXP', 'ENDIF'],
  ['SWITCH', 'ENDSWITCH'], ['FOR', 'NEXT'],
  ['WHILE', 'ENDWHILE'], ['WHILEEXP', 'ENDWHILE']
]);
const CLOSERS = new Set(['ENDIF', 'ENDSWITCH', 'NEXT', 'ENDWHILE']);
const IF_BRANCHES = new Set(['ELSEIF', 'ELSEIFEXP', 'ELSE']);
const SWITCH_BRANCHES = new Set(['CASE', 'DEFAULT']);
const DIRECT_VARIABLE = /(?<![A-Za-z0-9_$])(\$?(?:LBP|LPX|LEX|PX|BP|EX|LB|LI|LD|LR|LS|LP|TM|TF|FL|B|I|D|R|S|P))(\d+)(?![A-Za-z0-9_$])/gi;

function commentStart(line) {
  let quoted = false;
  for (let index = 0; index < line.length; index++) {
    if (line[index] === '"' && line[index - 1] !== '\\') quoted = !quoted;
    if (line[index] === "'" && !quoted) return index;
  }
  return -1;
}

function stripComment(line) {
  const start = commentStart(line);
  return start >= 0 ? line.slice(0, start) : line;
}

function firstToken(line) {
  const match = /^\s*([A-Za-z][A-Za-z0-9]*)\b/.exec(stripComment(line));
  return match ? match[1].toUpperCase() : '';
}

function formatControllerVariables(line) {
  let quoted = false; let masked = '';
  for (let index = 0; index < line.length; index++) {
    const character = line[index];
    if (character === '"' && line[index - 1] !== '\\') { quoted = !quoted; masked += ' '; continue; }
    if (character === "'" && !quoted) { masked += ' '.repeat(line.length - index); break; }
    masked += quoted ? ' ' : character;
  }
  masked = masked.padEnd(line.length, ' ');
  const replacements = [];
  DIRECT_VARIABLE.lastIndex = 0;
  for (const match of masked.matchAll(DIRECT_VARIABLE)) {
    const start = match.index;
    const prefix = match[1];
    if (masked.slice(Math.max(0, start - 4), start).toUpperCase() === 'JOB:' || masked[start - 1] === '*') continue;
    const width = 3;
    const positionRecord = prefix.toUpperCase() === 'P' && start === 0 && match[2].length === 5 && line[start + match[0].length] === '=';
    if (positionRecord) continue;
    const digits = String(Number.parseInt(match[2], 10)).padStart(width, '0');
    if (digits === match[2]) continue;
    replacements.push({ start, end: start + match[0].length, value: `${line.slice(start, start + prefix.length)}${digits}` });
  }
  let result = line;
  for (const replacement of replacements.reverse()) result = result.slice(0, replacement.start) + replacement.value + result.slice(replacement.end);
  return result;
}

function rangeOf(line, value, from = 0) {
  const start = line.toUpperCase().indexOf(value.toUpperCase(), from);
  return { start: Math.max(0, start), end: Math.max(0, start) + value.length };
}

function analyze(text, options = {}) {
  const maxLabelLength = options.maxLabelLength ?? 8;
  const maxCommentLength = options.maxCommentLength ?? 32;
  const lines = text.split(/\r?\n/);
  const diagnostics = [];
  const stack = [];
  const labels = new Map();
  const labelReferences = [];
  const jobReferences = [];
  let instructionSection = false;

  const add = (line, value, message, severity = 'error', code = '') => {
    diagnostics.push({ line, ...rangeOf(lines[line], value), message, severity, code });
  };

  for (let lineNumber = 0; lineNumber < lines.length; lineNumber++) {
    const line = lines[lineNumber];
    if (/^\s*\/\/(?!\/)/.test(line)) instructionSection = /^\s*\/\/INST\s*$/i.test(line);
    const finalEol = lineNumber === lines.length - 1 && line === '';
    if (instructionSection && !line.trim() && !finalEol) {
      add(lineNumber, line, "Leerzeile im INFORM-Programm ist nicht zulässig. Zeile entfernen oder mit einem Apostroph (') als Kommentar kennzeichnen.", 'error', 'empty-instruction-line');
    }
    const codeLine = stripComment(line);
    const token = firstToken(line);
    if (token === 'END') {
      if (lineNumber + 1 >= lines.length || lines[lineNumber + 1].trim() !== '') {
        add(lineNumber, token, 'Nach END muss eine Leerzeile folgen (abschließender Zeilenumbruch).', 'error', 'missing-end-blank-line');
      }
      instructionSection = false;
    }
    const commentIndex = commentStart(line);
    if (commentIndex >= 0 && line.length - commentIndex - 1 > maxCommentLength) {
      diagnostics.push({ line: lineNumber, start: commentIndex + 1, end: line.length, message: `Kommentar ist länger als die dokumentierten ${maxCommentLength} Zeichen.`, severity: 'warning', code: 'comment-length' });
    }

    const labelDefinition = /^\s*\*([A-Za-z0-9_$-]+)/.exec(codeLine);
    if (labelDefinition) {
      const name = labelDefinition[1].toUpperCase();
      const position = line.indexOf('*') + 1;
      if (name.length > maxLabelLength) {
        diagnostics.push({ line: lineNumber, start: position, end: position + name.length, message: `Label darf laut Handbuch höchstens ${maxLabelLength} Zeichen haben.`, severity: 'error', code: 'label-length' });
      }
      if (labels.has(name)) {
        diagnostics.push({ line: lineNumber, start: position, end: position + name.length, message: `Label *${name} ist mehrfach definiert.`, severity: 'error', code: 'duplicate-label' });
      } else {
        labels.set(name, { line: lineNumber, start: position, end: position + name.length });
      }
    }

    for (const match of codeLine.matchAll(/\bJUMP\s+\*([A-Za-z0-9_$-]+)/gi)) {
      const name = match[1].toUpperCase();
      const start = match.index + match[0].lastIndexOf(match[1]);
      labelReferences.push({ name, line: lineNumber, start, end: start + match[1].length });
    }
    for (const match of codeLine.matchAll(/\b(?:CALL|JUMP)\s+JOB:([A-Za-z0-9_$-]+)/gi)) {
      const name = match[1].toUpperCase();
      const start = match.index + match[0].lastIndexOf(match[1]);
      jobReferences.push({ name, line: lineNumber, start, end: start + match[1].length });
    }

    if (OPENERS.has(token)) {
      const loopVariable = token === 'FOR' ? (/^\s*FOR\s+([^\s=]+)/i.exec(codeLine)?.[1]?.toUpperCase() ?? '') : '';
      stack.push({ token, close: OPENERS.get(token), line: lineNumber, hasElse: false, hasDefault: false, loopVariable });
      continue;
    }
    if (IF_BRANCHES.has(token)) {
      const top = stack.at(-1);
      if (!top || !top.token.startsWith('IFTHEN')) add(lineNumber, token, `${token} steht außerhalb eines IFTHEN-Blocks.`, 'error', 'orphan-branch');
      else if (token === 'ELSE' && top.hasElse) add(lineNumber, token, 'Dieser IFTHEN-Block enthält bereits ein ELSE.', 'error', 'duplicate-else');
      else if (token !== 'ELSE' && top.hasElse) add(lineNumber, token, `${token} darf nicht nach ELSE stehen.`, 'error', 'branch-after-else');
      else if (token === 'ELSE') top.hasElse = true;
      continue;
    }
    if (SWITCH_BRANCHES.has(token)) {
      const top = stack.at(-1);
      if (!top || top.token !== 'SWITCH') add(lineNumber, token, `${token} steht außerhalb eines SWITCH-Blocks.`, 'error', 'orphan-case');
      else if (token === 'DEFAULT' && top.hasDefault) add(lineNumber, token, 'Dieser SWITCH-Block enthält bereits DEFAULT.', 'error', 'duplicate-default');
      else if (token === 'CASE' && top.hasDefault) add(lineNumber, token, 'CASE darf nicht nach DEFAULT stehen.', 'error', 'case-after-default');
      else if (token === 'DEFAULT') top.hasDefault = true;
      continue;
    }
    if (CLOSERS.has(token)) {
      const top = stack.at(-1);
      if (!top) {
        add(lineNumber, token, `${token} besitzt keinen passenden Blockanfang.`, 'error', 'orphan-close');
      } else if (top.close !== token) {
        add(lineNumber, token, `${token} schließt ${top.token} nicht; erwartet wird ${top.close}.`, 'error', 'mismatched-close');
      } else {
        if (token === 'NEXT' && top.loopVariable) {
          const nextVariable = /^\s*NEXT(?:\s+([^\s']+))?/i.exec(codeLine)?.[1]?.toUpperCase() ?? '';
          if (nextVariable && nextVariable !== top.loopVariable) add(lineNumber, nextVariable, `NEXT verwendet ${nextVariable}, der FOR-Block verwendet ${top.loopVariable}.`, 'warning', 'next-variable');
        }
        stack.pop();
      }
    }
  }

  for (const entry of stack) add(entry.line, entry.token, `${entry.token} ist nicht mit ${entry.close} abgeschlossen.`, 'error', 'unclosed-block');
  for (const reference of labelReferences) {
    if (!labels.has(reference.name)) diagnostics.push({ ...reference, message: `Label *${reference.name} ist in diesem Job nicht definiert.`, severity: 'error', code: 'unknown-label' });
  }
  return { diagnostics, labels, labelReferences, jobReferences, lines };
}

function format(text, options = {}) {
  const eol = '\r\n';
  const stack = [];
  const formatted = [];
  const sourceLines = text.split(/\r?\n/);
  if (sourceLines.at(-1) === '') sourceLines.pop();

  for (const original of sourceLines) {
    const trimmedStart = original.trimStart();
    const content = /^'\s*$/.test(trimmedStart) ? "' " : original.trim();
    if (!content) { formatted.push(''); continue; }
    if (/^\/{1,3}[A-Za-z]/.test(content)) { formatted.push(content); continue; }
    const token = firstToken(content);
    let depth;
    if (CLOSERS.has(token)) {
      if (stack.length) stack.pop();
      depth = stack.length;
    } else if (IF_BRANCHES.has(token)) {
      depth = Math.max(0, stack.length - 1);
    } else if (SWITCH_BRANCHES.has(token)) {
      const ownSwitch = stack.at(-1)?.token === 'SWITCH' ? stack.at(-1) : null;
      depth = Math.max(0, stack.length - 1);
      if (ownSwitch) ownSwitch.caseActive = true;
    } else {
      depth = stack.length;
    }
    const indentation = '\t'.repeat(Math.max(0, depth));
    const instructionSpace = depth > 0 && !content.startsWith("'") ? ' ' : '';
    formatted.push(indentation + instructionSpace + formatControllerVariables(content));
    if (OPENERS.has(token)) stack.push({ token, caseActive: false });
  }
  return formatted.join(eol) + eol;
}

module.exports = { analyze, commentStart, firstToken, format, formatControllerVariables, stripComment };
