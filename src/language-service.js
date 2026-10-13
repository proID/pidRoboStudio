'use strict';

const { isInstruction, normalizeCustomInstructions, externalForm } = require('./inform-catalog');
const { conditionSyntax } = require('./inform-condition');
const { instructionSyntax } = require('./inform-syntax');
const { tokenize, variable } = require('./inform-operands');
const { systemJobFlags } = require('./job-context');
const { localVariableDiagnostics } = require('./local-variable-diagnostics');

const OPENERS = new Map([
  ['IFTHEN', 'ENDIF'], ['IFTHENEXP', 'ENDIF'],
  ['SWITCH', 'ENDSWITCH'], ['FOR', 'NEXT'],
  ['WHILE', 'ENDWHILE'], ['WHILEEXP', 'ENDWHILE']
]);
const CLOSERS = new Set(['ENDIF', 'ENDSWITCH', 'NEXT', 'ENDWHILE']);
const IF_BRANCHES = new Set(['ELSEIF', 'ELSEIFEXP', 'ELSE']);
const SWITCH_BRANCHES = new Set(['CASE', 'DEFAULT']);
const DIRECT_VARIABLE = /(?<![A-Za-z0-9_$])(\$?(?:LBP|LPX|LEX|PX|BP|EX|LB|LI|LD|LR|LS|LP|TM|TF|FL|B|I|D|R|S|P))(\d+)(?![A-Za-z0-9_$])/gi;

function isCommentOut(line) {
  return /^\s*COMM(?=\s|$)/i.test(line);
}

function commentStart(line) {
  if (isCommentOut(line)) return line.search(/\S/);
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
  const match = /^\s*(\+?[A-Za-z][A-Za-z0-9_$]*)(?=\s|\(|$)/.exec(stripComment(line));
  return match ? match[1].toUpperCase() : '';
}

function formatControllerVariables(line) {
  if (isCommentOut(line)) return line;
  let quoted = false; let masked = '';
  for (let index = 0; index < line.length; index++) {
    const character = line[index];
    if (character === '"' && line[index - 1] !== '\\') { quoted = !quoted; masked += ' '; continue; }
    if (character === "'" && !quoted) { masked += ' '.repeat(line.length - index); break; }
    masked += quoted ? ' ' : character;
  }
  masked = masked.padEnd(line.length, ' ');
  const replacements = [];
  const shockGroup = /^\s*SHCK(?:SET|RST)\s+(R\d+)(?=\s|$)/i.exec(masked);
  const shockGroupStart = shockGroup ? shockGroup[0].length - shockGroup[1].length : -1;
  DIRECT_VARIABLE.lastIndex = 0;
  for (const match of masked.matchAll(DIRECT_VARIABLE)) {
    const start = match.index;
    if (start === shockGroupStart) continue;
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

// The external-JBI project convention is independent of editor tab width and
// the pendant's S2C693 display setting. Share it between linting and formatting.
function controllerLayout(lines) {
  const hasInstructionSection = lines.some(line => /^\s*\/\/INST\s*$/i.test(line));
  const stack = [];
  let section = '';
  return lines.map(line => {
    const prefix = /^\s*/.exec(line)[0];
    const content = line.slice(prefix.length);
    if (!content) return { kind: 'blank', content, prefix, expectedPrefix: '' };
    if (/^\/{1,3}[A-Za-z]/.test(content)) {
      if (/^\/JOB\s*$/i.test(content)) { section = ''; stack.length = 0; }
      const header = /^\/\/(?!\/)([A-Za-z]+)/.exec(content);
      if (header) { section = header[1].toUpperCase(); stack.length = 0; }
      return { kind: 'header', content, prefix, expectedPrefix: '' };
    }
    if (hasInstructionSection ? section !== 'INST' : section === 'POS') return { kind: 'data', content, prefix };
    const token = firstToken(content);
    if (CLOSERS.has(token) && stack.at(-1) === token) stack.pop();
    let depth = stack.length;
    if ((IF_BRANCHES.has(token) && stack.at(-1) === 'ENDIF') ||
        (SWITCH_BRANCHES.has(token) && stack.at(-1) === 'ENDSWITCH')) depth--;
    const instructionSpace = depth > 0 && !content.startsWith("'") ? ' ' : '';
    const expectedPrefix = '\t'.repeat(depth) + instructionSpace;
    if (OPENERS.has(token)) stack.push(OPENERS.get(token));
    return { kind: 'program', content, prefix, expectedPrefix, depth, instructionSpace };
  });
}

// Only existing separators outside strings/comments are normalized. This does
// not invent operand grammar or insert/remove separators around operators.
function codeSpacingEdits(content) {
  if (isCommentOut(content)) return [];
  // Preserve confirmed export padding after SET/MUL/DIV destinations, after DIV,
  // and before scientific constants in SET EXPRESS calculations.
  const tokens = /^(?:SET|MUL|DIV)\s/i.test(content) ? tokenize(content).tokens : [];
  const target = tokens[1];
  const targetEnd = target && variable(target.value) ? target.end : -1;
  const divEnd = /^DIV$/i.test(tokens[0]?.value || '') ? tokens[0].end : -1;
  const expression = /^SET$/i.test(tokens[0]?.value || '') && /^EXPRESS$/i.test(tokens[2]?.value || '') ? tokens[2].end : -1;
  const edits = [];
  let quoted = false;
  for (let index = 0; index < content.length; index++) {
    const character = content[index];
    if (character === '"' && content[index - 1] !== '\\') quoted = !quoted;
    if (character === "'" && !quoted) break;
    if (!quoted && /\s/.test(character)) {
      const start = index;
      while (index + 1 < content.length && /\s/.test(content[index + 1])) index++;
      const end = index + 1;
      if (end < content.length && content.slice(start, end) === '  ') {
        const scientificConstant = expression >= 0 && start > expression &&
          /^[+\-]?(?:\d+(?:\.\d*)?|\.\d+)E[+\-]?\d+(?=\s|[)*/+\-]|$)/i.test(content.slice(end));
        if (start === targetEnd || start === divEnd || scientificConstant) continue;
      }
      const value = end === content.length ? '' : ' ';
      if (content.slice(start, end) !== value) edits.push({ start, end, value });
    }
  }
  return edits;
}

function formattingDiagnostics(lines) {
  const diagnostics = [];
  controllerLayout(lines).forEach((layout, line) => {
    if (layout.kind === 'blank' || layout.kind === 'data') return;
    if (layout.prefix !== layout.expectedPrefix) {
      const expectation = layout.expectedPrefix === '' ? 'keine Einrückung' :
        `${layout.depth} Tabulator(en)${layout.instructionSpace ? ' und danach genau ein Leerzeichen' : ' ohne zusätzliches Leerzeichen'}`;
      diagnostics.push({ line, start: 0, end: Math.max(1, layout.prefix.length), severity: 'warning', code: 'inform-indentation',
        message: `JBI-Formatkonvention: Erwartet wird ${expectation}. Mit „Dokument formatieren“ korrigieren.` });
    }
    if (layout.kind !== 'program') return;
    for (const edit of codeSpacingEdits(layout.content)) {
      diagnostics.push({ line, start: layout.prefix.length + edit.start, end: layout.prefix.length + edit.end,
        severity: 'warning', code: 'inform-spacing', message: edit.value === '' ?
          'JBI-Formatkonvention: Leerzeichen oder Tabulatoren am Befehlsende entfernen. Mit „Dokument formatieren“ korrigieren.' :
          'JBI-Formatkonvention: Ein Leerzeichen verwenden; zwei sind nach DIV, nach SET-/MUL-/DIV-Zielvariablen und vor Exponentialkonstanten in SET EXPRESS zulässig. Keine Tabulatoren zwischen Argumenten. Mit „Dokument formatieren“ korrigieren.' });
    }
  });
  return diagnostics;
}

function analyze(text, options = {}) {
  const customInstructions = normalizeCustomInstructions(options.customInstructions);
  const maxLabelLength = options.maxLabelLength ?? 8;
  const maxCommentLength = options.maxCommentLength ?? 32;
  const lines = text.split(/\r?\n/);
  const systemJobs = systemJobFlags(lines);
  const hasInstructionSection = lines.some(line => /^\s*\/\/INST\s*$/i.test(line));
  const diagnostics = [];
  const stack = [];
  const labels = new Map();
  const labelReferences = [];
  const jobReferences = [];
  let instructionSection = false;
  let section = '';

  const add = (line, value, message, severity = 'error', code = '') => {
    diagnostics.push({ line, ...rangeOf(lines[line], value), message, severity, code });
  };

  for (let lineNumber = 0; lineNumber < lines.length; lineNumber++) {
    const line = lines[lineNumber];
    if (/^\s*\/JOB\s*$/i.test(line)) section = '';
    const sectionHeader = /^\s*\/\/(?!\/)([A-Za-z]+)/.exec(line);
    if (sectionHeader) section = sectionHeader[1].toUpperCase();
    if (/^\s*\/\/(?!\/)/.test(line)) instructionSection = /^\s*\/\/INST\s*$/i.test(line);
    const finalEol = lineNumber === lines.length - 1 && line === '';
    if (instructionSection && !line.trim() && !finalEol) {
      add(lineNumber, line, "Leerzeile im INFORM-Programm ist nicht zulässig. Zeile entfernen oder mit einem Apostroph (') als Kommentar kennzeichnen.", 'error', 'empty-instruction-line');
    }
    const codeLine = stripComment(line);
    const token = firstToken(line);
    // Position records and metadata are not instructions. Headerless snippets
    // are checked as well, but a complete JBI is checked only in //INST.
    const inProgram = hasInstructionSection ? section === 'INST' : section !== 'POS';
    if (inProgram && codeLine.trim() && !/^\s*[/*]/.test(codeLine)) {
      const command = /^\s*(\S+)/.exec(codeLine)[1];
      const replacement = externalForm(token);
      if (replacement) {
        add(lineNumber, token, `Ungültige externe JBI-Schreibweise „${token}“: „${replacement}“ verwenden (181276-1CD, Abschnitt 1.7.4).`, 'error', 'external-instruction-form');
      } else if (!token || !isInstruction(token, customInstructions, { systemJob: systemJobs[lineNumber] })) {
        add(lineNumber, token || command, `Unbekannter INFORM-Befehl „${token || command}“: nicht im geprüften Katalog aus Yaskawa 181276-1CD und den belegten Yaskawa-Ergänzungen enthalten. Bei Bedarf in den Roboter-Eigenschaften unter „Zusätzliche INFORM-Befehle“ ergänzen.`, 'error', 'unknown-instruction');
      }
      const conditionError = conditionSyntax(codeLine);
      if (conditionError) diagnostics.push({ line: lineNumber, ...conditionError });
      else {
        const operandError = instructionSyntax(codeLine);
        if (operandError) diagnostics.push({ line: lineNumber, ...operandError });
      }
    }
    if (token === 'END') {
      if (lineNumber + 1 >= lines.length || lines[lineNumber + 1].trim() !== '') {
        add(lineNumber, token, 'Nach END muss eine Leerzeile folgen (abschließender Zeilenumbruch).', 'error', 'missing-end-blank-line');
      }
      instructionSection = false;
    }
    const commentIndex = commentStart(line);
    // COMM stores a disabled instruction, not a 32-character apostrophe comment.
    if (commentIndex >= 0 && !isCommentOut(line) && line.length - commentIndex - 1 > maxCommentLength) {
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

    // Quoted message text cannot create job or label references.
    const referenceLine = inProgram ? codeLine.replace(/"(?:[^"\\]|\\.)*(?:"|$)/g, match => " ".repeat(match.length)) : "";
    for (const match of referenceLine.matchAll(/\b(?:JUMP|TRAP)\s+\*([A-Za-z0-9_$-]+)/gi)) {
      const name = match[1].toUpperCase();
      const start = match.index + match[0].lastIndexOf(match[1]);
      labelReferences.push({ name, line: lineNumber, start, end: start + match[1].length });
    }
    for (const match of referenceLine.matchAll(/\b(?:CALL|JUMP)\s+JOB:([A-Za-z0-9_$-]+)/gi)) {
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
          const canonical = value => value.replace(/\d+/g, digits => String(Number(digits))).replace(/\s/g, '');
          if (nextVariable && canonical(nextVariable) !== canonical(top.loopVariable)) add(lineNumber, nextVariable, `NEXT verwendet ${nextVariable}, der FOR-Block verwendet ${top.loopVariable}.`, 'error', 'next-variable');
        }
        stack.pop();
      }
    }
  }

  for (const entry of stack) add(entry.line, entry.token, `${entry.token} ist nicht mit ${entry.close} abgeschlossen.`, 'error', 'unclosed-block');
  for (const reference of labelReferences) {
    if (!labels.has(reference.name)) diagnostics.push({ ...reference, message: `Label *${reference.name} ist in diesem Job nicht definiert.`, severity: 'error', code: 'unknown-label' });
  }
  diagnostics.push(...formattingDiagnostics(lines));
  diagnostics.push(...localVariableDiagnostics(lines, stripComment));
  return { diagnostics, labels, labelReferences, jobReferences, lines };
}

function format(text, options = {}) {
  const eol = '\r\n';
  const sourceLines = text.split(/\r?\n/);
  if (sourceLines.at(-1) === '') sourceLines.pop();
  const formatted = controllerLayout(sourceLines).map((layout, index) => {
    if (layout.kind === 'blank') return '';
    if (layout.kind === 'data') return sourceLines[index];
    if (layout.kind === 'header') return layout.content;
    let content = layout.content;
    for (const edit of codeSpacingEdits(content).reverse()) content = content.slice(0, edit.start) + edit.value + content.slice(edit.end);
    if (/^'\s*$/.test(content)) content = "' ";
    return layout.expectedPrefix + formatControllerVariables(content);
  });
  return formatted.join(eol) + eol;
}

module.exports = { analyze, commentStart, firstToken, format, formatControllerVariables, stripComment, isCommentOut };
