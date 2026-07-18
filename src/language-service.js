'use strict';

const OPENERS = new Map([
  ['IFTHEN', 'ENDIF'], ['IFTHENEXP', 'ENDIF'],
  ['SWITCH', 'ENDSWITCH'], ['FOR', 'NEXT'],
  ['WHILE', 'ENDWHILE'], ['WHILEEXP', 'ENDWHILE']
]);
const CLOSERS = new Set(['ENDIF', 'ENDSWITCH', 'NEXT', 'ENDWHILE']);
const IF_BRANCHES = new Set(['ELSEIF', 'ELSEIFEXP', 'ELSE']);
const SWITCH_BRANCHES = new Set(['CASE', 'DEFAULT']);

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

  const add = (line, value, message, severity = 'error', code = '') => {
    diagnostics.push({ line, ...rangeOf(lines[line], value), message, severity, code });
  };

  for (let lineNumber = 0; lineNumber < lines.length; lineNumber++) {
    const line = lines[lineNumber];
    const codeLine = stripComment(line);
    const token = firstToken(line);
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
  const indentText = options.insertSpaces === false ? '\t' : ' '.repeat(options.tabSize || 4);
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const hadFinalEol = /\r?\n$/.test(text);
  const stack = [];
  const formatted = [];
  const activeCaseCount = () => stack.filter(entry => entry.token === 'SWITCH' && entry.caseActive).length;
  const sourceLines = text.split(/\r?\n/);
  if (hadFinalEol && sourceLines.at(-1) === '') sourceLines.pop();

  for (const original of sourceLines) {
    const content = original.trim();
    if (!content) { formatted.push(''); continue; }
    if (/^\/{1,3}[A-Za-z]/.test(content)) { formatted.push(content); continue; }
    const token = firstToken(content);
    let depth;
    if (CLOSERS.has(token)) {
      if (stack.length) stack.pop();
      depth = stack.length + activeCaseCount();
    } else if (IF_BRANCHES.has(token)) {
      depth = Math.max(0, stack.length - 1 + activeCaseCount());
    } else if (SWITCH_BRANCHES.has(token)) {
      const ownSwitch = stack.at(-1)?.token === 'SWITCH' ? stack.at(-1) : null;
      const outerCases = activeCaseCount() - (ownSwitch?.caseActive ? 1 : 0);
      depth = stack.length + Math.max(0, outerCases);
      if (ownSwitch) ownSwitch.caseActive = true;
    } else {
      depth = stack.length + activeCaseCount();
    }
    formatted.push(indentText.repeat(Math.max(0, depth)) + content);
    if (OPENERS.has(token)) stack.push({ token, caseActive: false });
  }
  let result = formatted.join(eol);
  if (hadFinalEol && !result.endsWith(eol)) result += eol;
  return result;
}

module.exports = { analyze, commentStart, firstToken, format, stripComment };
