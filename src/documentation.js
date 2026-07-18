'use strict';

const path = require('node:path');

function displayName(entry, aliases) { return aliases?.get(entry.key) || ''; }
function access(entry) {
  if (!entry.usages.length) return 'unused';
  const kinds = new Set(entry.usages.map(usage => usage.access));
  if (kinds.has('readwrite') || kinds.size > 1) return 'read/write';
  return kinds.has('write') ? 'write-only' : 'read-only';
}
function tableCell(value) { return String(value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' '); }
function table(headers, rows) {
  return [`| ${headers.map(tableCell).join(' | ')} |`, `| ${headers.map(() => '---').join(' | ')} |`, ...rows.map(row => `| ${row.map(tableCell).join(' | ')} |`)];
}

function documentationModel(index, aliases = new Map(), diagnostics = []) {
  const mapSymbols = source => [...source.values()].sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true })).map(entry => ({ key: entry.key, name: displayName(entry, aliases), access: access(entry), usages: entry.usages.length, locations: entry.usages.map(usage => `${usage.job}:${usage.line + 1}`) }));
  const variables = mapSymbols(index.variables);
  const signals = mapSymbols(index.signals);
  return {
    jobs: [...index.jobs.values()].sort((a, b) => a.name.localeCompare(b.name)).map(job => ({ name: job.name, file: path.basename(job.path), calls: job.calls.map(call => `${call.kind} ${call.target}`), labels: [...job.labels].sort(), variables: job.variableUsages.length, signals: job.signalUsages.length })),
    edges: [...index.jobs.values()].flatMap(job => job.calls.map(call => ({ source: job.name, target: call.target, kind: call.kind }))).sort((a, b) => a.source.localeCompare(b.source) || a.target.localeCompare(b.target) || a.kind.localeCompare(b.kind)),
    variables: variables.filter(item => !/^(?:P|BP|EX|PX|LP|LBP|LEX|LPX)/.test(item.key)),
    positions: variables.filter(item => /^(?:P|BP|EX|PX|LP|LBP|LEX|LPX)/.test(item.key)),
    signals: signals.filter(item => !item.key.startsWith('MREG#')),
    registers: signals.filter(item => item.key.startsWith('MREG#')),
    diagnostics: [...diagnostics].sort((a, b) => String(a.job).localeCompare(String(b.job)) || (a.line || 0) - (b.line || 0) || String(a.code).localeCompare(String(b.code)))
  };
}

function generateMarkdown(model) {
  const lines = ['# Yaskawa/Motoman INFORM project documentation', '', 'Generated deterministically from the semantic project index.', '', '## Summary', '', ...table(['Jobs', 'Variables', 'Positions', 'I/O signals', 'MREG registers', 'Diagnostics'], [[model.jobs.length, model.variables.length, model.positions.length, model.signals.length, model.registers.length, model.diagnostics.length]]), ''];
  lines.push('## Jobs', '', ...table(['Job', 'File', 'Calls', 'Labels', 'Variable uses', 'Signal uses'], model.jobs.map(job => [job.name, job.file, job.calls.join(', '), job.labels.join(', '), job.variables, job.signals])), '');
  lines.push('## Call graph', '', ...table(['Caller', 'Kind', 'Target'], model.edges.map(edge => [edge.source, edge.kind, edge.target])), '');
  const section = (title, entries) => lines.push(`## ${title}`, '', ...table(['INFORM identifier', 'Display name', 'Access', 'Uses', 'Locations'], entries.map(item => [item.key, item.name, item.access, item.usages, item.locations.join(', ')])), '');
  section('Variables', model.variables); section('Positions', model.positions); section('I/O signals', model.signals); section('MREG registers', model.registers);
  lines.push('## Diagnostics', '', ...table(['Job', 'Line', 'Severity', 'Code', 'Message'], model.diagnostics.map(item => [item.job, (item.line ?? 0) + 1, item.severity, item.code, item.message])), '');
  return lines.join('\n');
}

function escapeHtml(value) { return String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character])); }
function htmlTable(headers, rows) { return `<table><thead><tr>${headers.map(item => `<th>${escapeHtml(item)}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr>${row.map(item => `<td>${escapeHtml(item ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table>`; }
function generateHtml(model) {
  const symbolSection = (title, entries) => `<h2>${title}</h2>${htmlTable(['INFORM identifier', 'Display name', 'Access', 'Uses', 'Locations'], entries.map(item => [item.key, item.name, item.access, item.usages, item.locations.join(', ')]))}`;
  return `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>INFORM project documentation</title><style>@page{size:A4;margin:16mm}body{font:13px/1.45 Arial,sans-serif;color:#20242a;max-width:1200px;margin:auto}h1,h2{color:#174a7e;break-after:avoid}table{border-collapse:collapse;width:100%;margin:0 0 22px;font-size:11px}th,td{border:1px solid #b8c2cc;padding:5px 7px;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{background:#e8f0f8}tr{break-inside:avoid}@media print{body{max-width:none}}</style></head><body><h1>Yaskawa/Motoman INFORM project documentation</h1><p>Generated deterministically from the semantic project index.</p><h2>Summary</h2>${htmlTable(['Jobs','Variables','Positions','I/O signals','MREG registers','Diagnostics'], [[model.jobs.length,model.variables.length,model.positions.length,model.signals.length,model.registers.length,model.diagnostics.length]])}<h2>Jobs</h2>${htmlTable(['Job','File','Calls','Labels','Variable uses','Signal uses'], model.jobs.map(job=>[job.name,job.file,job.calls.join(', '),job.labels.join(', '),job.variables,job.signals]))}<h2>Call graph</h2>${htmlTable(['Caller','Kind','Target'],model.edges.map(edge=>[edge.source,edge.kind,edge.target]))}${symbolSection('Variables',model.variables)}${symbolSection('Positions',model.positions)}${symbolSection('I/O signals',model.signals)}${symbolSection('MREG registers',model.registers)}<h2>Diagnostics</h2>${htmlTable(['Job','Line','Severity','Code','Message'],model.diagnostics.map(item=>[item.job,(item.line??0)+1,item.severity,item.code,item.message]))}</body></html>\n`;
}

function ascii(value) { return String(value).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').replace(/→/g, '->').replace(/[^\x20-\x7e]/g, '?'); }
function plainLines(markdown) {
  return markdown.split('\n').flatMap(line => {
    const clean = ascii(line.replace(/^#+\s*/, '').replace(/\|/g, ' | ').replace(/`/g, ''));
    if (!clean) return [''];
    const chunks = []; let rest = clean;
    while (rest.length > 92) { let cut = rest.lastIndexOf(' ', 92); if (cut < 30) cut = 92; chunks.push(rest.slice(0, cut)); rest = rest.slice(cut).trimStart(); }
    chunks.push(rest); return chunks;
  });
}
function pdfEscape(value) { return value.replace(/([\\()])/g, '\\$1'); }
function generatePdf(markdown) {
  const sourceLines = markdown.replace(/^# Yaskawa\/Motoman INFORM project documentation\n\n/, '');
  const bodyLines = plainLines(sourceLines); const perPage = 58; const pages = [];
  for (let index = 0; index < bodyLines.length; index += perPage) pages.push(bodyLines.slice(index, index + perPage));
  if (!pages.length) pages.push([]);
  const objects = new Map(); const pageRefs = [];
  objects.set(1, '<< /Type /Catalog /Pages 2 0 R >>'); objects.set(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  pages.forEach((lines, index) => {
    const contentId = 4 + index * 2; const pageId = contentId + 1; pageRefs.push(`${pageId} 0 R`);
    const body = lines.map(line => `(${pdfEscape(line)}) Tj T*`).join('\n');
    const commands = `BT\n/F1 9 Tf\n42 812 Td\n(Yaskawa/Motoman INFORM project documentation) Tj\nET\nBT\n/F1 8 Tf\n42 785 Td\n11 TL\n${body}\nET\nBT\n/F1 8 Tf\n42 28 Td\n(Page ${index + 1} of ${pages.length}) Tj\nET`;
    objects.set(contentId, `<< /Length ${Buffer.byteLength(commands, 'ascii')} >>\nstream\n${commands}\nendstream`);
    objects.set(pageId, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>`);
  });
  objects.set(2, `<< /Type /Pages /Kids [${pageRefs.join(' ')}] /Count ${pages.length} >>`);
  const count = 3 + pages.length * 2; let output = '%PDF-1.4\n'; const offsets = [0];
  for (let id = 1; id <= count; id++) { offsets[id] = Buffer.byteLength(output, 'ascii'); output += `${id} 0 obj\n${objects.get(id)}\nendobj\n`; }
  const xref = Buffer.byteLength(output, 'ascii'); output += `xref\n0 ${count + 1}\n0000000000 65535 f \n`;
  for (let id = 1; id <= count; id++) output += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  output += `trailer\n<< /Size ${count + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(output, 'ascii');
}

module.exports = { documentationModel, generateHtml, generateMarkdown, generatePdf };
