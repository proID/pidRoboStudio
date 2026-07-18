'use strict';

const { firstToken } = require('./language-service');

const OPEN_TO_CLOSE = new Map([
  ['IFTHEN', 'ENDIF'], ['IFTHENEXP', 'ENDIF'],
  ['SWITCH', 'ENDSWITCH'], ['FOR', 'NEXT'],
  ['WHILE', 'ENDWHILE'], ['WHILEEXP', 'ENDWHILE']
]);
const IF_BRANCHES = new Set(['ELSEIF', 'ELSEIFEXP', 'ELSE']);
const SWITCH_BRANCHES = new Set(['CASE', 'DEFAULT']);

function addRange(ranges, start, end) {
  if (Number.isInteger(start) && end > start) ranges.push({ start, end });
}

function computeFoldingRanges(lines) {
  const stack = [];
  const ranges = [];
  for (let line = 0; line < lines.length; line++) {
    const token = firstToken(lines[line]);
    if (OPEN_TO_CLOSE.has(token)) {
      stack.push({ token, close: OPEN_TO_CLOSE.get(token), line, branchStart: undefined });
      continue;
    }
    if (IF_BRANCHES.has(token)) {
      const entry = stack.at(-1);
      if (entry?.token.startsWith('IFTHEN')) {
        addRange(ranges, entry.branchStart, line - 1);
        entry.branchStart = line;
      }
      continue;
    }
    if (SWITCH_BRANCHES.has(token)) {
      const entry = stack.at(-1);
      if (entry?.token === 'SWITCH') {
        addRange(ranges, entry.branchStart, line - 1);
        entry.branchStart = line;
      }
      continue;
    }
    if (!['ENDIF', 'ENDSWITCH', 'NEXT', 'ENDWHILE'].includes(token)) continue;
    for (let index = stack.length - 1; index >= 0; index--) {
      if (stack[index].close !== token) continue;
      const entry = stack[index];
      stack.splice(index);
      addRange(ranges, entry.branchStart, line - 1);
      addRange(ranges, entry.line, line - 1);
      break;
    }
  }
  return ranges.sort((a, b) => a.start - b.start || b.end - a.end);
}

module.exports = { computeFoldingRanges, firstToken };
