'use strict';
const { decodeVarname } = require('./varname-import');
const { analyze } = require('./language-service');
const { analyzeController } = require('./controller-diagnostics');

function preflight(name, bytes, options) {
  const decoded = decodeVarname(bytes);
  const text = decoded.text;
  const summary = `${bytes.length} Bytes; ${decoded.encoding}; CRLF: ${(text.match(/\r\n/g) || []).length}; LF ohne CR: ${(text.match(/(?<!\r)\n/g) || []).length}`;
  if (/^(?:CIOPRG|COIPRG)\.LST$/i.test(name)) {
    const ladder = require('./ladder');
    const diagnostics = ladder.diagnostics(ladder.parse(bytes));
    const errors = diagnostics.filter(d => d.severity === 'error');
    if (errors.length) throw new Error('Ladder-Prüfung fehlgeschlagen: ' + errors.map(d => d.message).join(' '));
    return { summary: summary + '; Ladder-Strukturprüfung (ersetzt keine Yaskawa-Controllerprüfung)', diagnostics };
  }
  if (!name.endsWith('.JBI')) return { summary, diagnostics: [] };
  if (!/^\/JOB\r?$/m.test(text) || !/^\/\/INST\r?$/m.test(text) || !/^END\s*$/m.test(text)) throw new Error('JBI-Kopf, //INST oder END fehlt.');
  const jobName = text.match(/^\/\/NAME\s+([^\r\n]+)\r?$/m)?.[1].trim();
  if (jobName !== name.slice(0, -4)) throw new Error('//NAME stimmt nicht mit dem Zieldateinamen überein.');
  const diagnostics = [...analyze(text, options).diagnostics, ...analyzeController(text, options).diagnostics];
  const errors = diagnostics.filter(item => item.severity === 'error');
  if (errors.length) throw new Error(`Upload-Prüfung fehlgeschlagen: ${errors.map(item => `Zeile ${item.line + 1}: ${item.message}`).join('\n')}`);
  return { summary, diagnostics };
}

module.exports = { preflight };
