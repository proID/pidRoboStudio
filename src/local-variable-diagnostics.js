'use strict';

// Yaskawa INFORM Header Fields, section 2.17. Counts, not maximum indices.
const families = ['LB', 'LI', 'LD', 'LR', 'LS', 'LP', 'LBP', 'LEX'];
function localVariableDiagnostics(lines, stripComment) {
  const diagnostics = [];
  let job;
  const add = (line, start, end, message, code) => diagnostics.push({ line, start, end, message, code, severity: 'error' });
  const finish = () => {
    if (!job || job.invalid) return;
    const counts = job.headers[0]?.counts;
    for (const access of job.accesses) {
      const count = counts?.[families.indexOf(access.family)] || 0n;
      if (count > 0n && (access.index === undefined || access.index < count)) continue;
      const reason = !counts ? '///LVARS fehlt; keine lokalen Variablen reserviert.' : count === 0n ?
        `///LVARS reserviert 0 Variablen der Familie ${access.family}.` :
        `///LVARS reserviert ${count} Variablen der Familie ${access.family}; gültige Indizes: 0 bis ${count - 1n}.`;
      add(access.line, access.start, access.end, `${access.text}: ${reason}`, 'local-variable-reservation');
    }
  };
  lines.forEach((line, lineNumber) => {
    if (/^\s*\/JOB\s*$/i.test(line)) {
      finish(); job = { headers: [], accesses: [], section: '', started: false, invalid: false }; return;
    }
    // Incomplete editor snippets have no job allocation context.
    if (!job) return;
    const section = /^\s*\/\/(?!\/)([A-Z]+)/i.exec(line);
    if (section) { job.section = section[1].toUpperCase(); return; }
    if (job.section === 'ARGINFO') return;
    if (/^\s*\/\/\/LVARS\b/i.test(line)) {
      const start = line.indexOf('///');
      const values = /^\s*\/\/\/LVARS\s+(\d+(?:\s*,\s*\d+){7})\s*$/i.exec(line);
      const valid = values && job.section === 'INST' && !job.started;
      if (!valid) {
        add(lineNumber, start, line.length, '///LVARS: Im Anweisungskopf vor NOP genau acht nichtnegative ganzzahlige Anzahlen in der Reihenfolge LB,LI,LD,LR,LS,LP,LBP,LEX angeben.', 'local-variable-header');
        job.invalid = true;
      }
      if (job.headers.length) {
        add(lineNumber, start, line.length, '///LVARS darf je Job nur einmal vorkommen.', 'local-variable-header'); job.invalid = true;
      }
      job.headers.push({ counts: valid ? values[1].split(',').map(v => BigInt(v.trim())) : undefined });
      return;
    }
    if (job.section !== 'INST' || /^\s*\//.test(line) || !line.trim()) return;
    const code = stripComment(line).replace(/"(?:\\.|[^"\\])*"?/g, m => ' '.repeat(m.length));
    if (!code.trim()) return;
    job.started = true;
    // Job and label identifiers are not variable accesses. Do not consume
    // indirect operands: their nested, directly addressed index variables count.
    const masked = code.replace(/\bJOB:[^\s]+|^\s*\*[\w$-]+|\b(?:JUMP|TRAP)\s+\*[\w$-]+/gi, m => ' '.repeat(m.length));
    const references = /(?<![A-Za-z0-9_$])(?<family>LBP|LEX|LB|LI|LD|LR|LS|LP)(?:(?<index>\d+)(?![A-Za-z0-9_$])|\[\s*(?<constant>\d+)\s*\]|(?=\[))/gi;
    for (const match of masked.matchAll(references)) {
      const index = match.groups.index ?? match.groups.constant;
      job.accesses.push({ line: lineNumber, start: match.index, end: match.index + match[0].length,
        text: match[0], family: match.groups.family.toUpperCase(), index: index === undefined ? undefined : BigInt(index) });
    }
  });
  finish();
  return diagnostics;
}

module.exports = { localVariableDiagnostics };
