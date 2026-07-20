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

function ascii(value) { return String(value ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').replace(/→/g, '->').replace(/[^\x20-\x7e]/g, '?'); }
function pdfEscape(value) { return ascii(value).replace(/([\\()])/g, '\\$1'); }
function wrapText(value, width, fontSize) {
  const limit = Math.max(1, Math.floor(width / (fontSize * 0.52)));
  const lines = [];
  for (const paragraph of ascii(value).split(/\r?\n/)) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (!words.length) { lines.push(''); continue; }
    let line = '';
    for (let word of words) {
      while (word.length > limit) {
        if (line) { lines.push(line); line = ''; }
        lines.push(word.slice(0, limit)); word = word.slice(limit);
      }
      if (!line) line = word;
      else if (`${line} ${word}`.length <= limit) line += ` ${word}`;
      else { lines.push(line); line = word; }
    }
    if (line) lines.push(line);
  }
  return lines.length ? lines : [''];
}

function generatePdf(model) {
  if (!model || typeof model !== 'object' || !Array.isArray(model.jobs)) throw new TypeError('generatePdf expects a documentation model');
  const width = 595; const height = 842; const margin = 42; const contentWidth = width - margin * 2;
  const top = 774; const bottom = 54; const pages = [];
  let page; let y;
  const command = value => page.push(value);
  const addPage = () => { page = []; pages.push(page); y = top; };
  const text = (value, x, baseline, size = 8, bold = false, color = '0.12 0.15 0.18') => command(`BT\n${color} rg\n/${bold ? 'F2' : 'F1'} ${size} Tf\n1 0 0 1 ${x.toFixed(2)} ${baseline.toFixed(2)} Tm\n(${pdfEscape(value)}) Tj\nET`);
  const rule = (x, baseline, lineWidth, color = '0.75 0.79 0.83') => command(`${color} RG\n0.5 w\n${x.toFixed(2)} ${baseline.toFixed(2)} m\n${(x + lineWidth).toFixed(2)} ${baseline.toFixed(2)} l\nS`);
  const fill = (x, baseline, boxWidth, boxHeight, color) => command(`${color} rg\n${x.toFixed(2)} ${baseline.toFixed(2)} ${boxWidth.toFixed(2)} ${boxHeight.toFixed(2)} re\nf`);
  const ensure = needed => { if (y - needed < bottom) addPage(); };
  const heading = (title, newPage = false) => {
    if (newPage && y < top) addPage();
    ensure(36); text(title, margin, y, 16, true, '0.09 0.29 0.49'); y -= 9; rule(margin, y, contentWidth, '0.20 0.45 0.68'); y -= 18;
  };
  const paragraph = value => {
    const lines = wrapText(value, contentWidth, 9); ensure(lines.length * 12 + 10);
    for (const line of lines) { text(line, margin, y, 9); y -= 12; } y -= 8;
  };
  const table = (headers, rows, widths) => {
    const fontSize = 7.5; const leading = 9.5; const padX = 5; const padY = 5;
    const renderRow = (cells, isHeader, alternate = false) => {
      let wrapped = cells.map((cell, index) => wrapText(cell, widths[index] - padX * 2, fontSize));
      const maximumLines = 18;
      wrapped = wrapped.map(lines => lines.length > maximumLines ? [...lines.slice(0, maximumLines - 1), `... (${lines.length - maximumLines + 1} more lines)`] : lines);
      const rowHeight = Math.max(...wrapped.map(lines => lines.length)) * leading + padY * 2;
      if (y - rowHeight < bottom) { addPage(); if (!isHeader) renderRow(headers, true); }
      const rowBottom = y - rowHeight;
      if (isHeader) fill(margin, rowBottom, contentWidth, rowHeight, '0.88 0.93 0.97');
      else if (alternate) fill(margin, rowBottom, contentWidth, rowHeight, '0.96 0.97 0.98');
      let x = margin;
      wrapped.forEach((lines, index) => {
        lines.forEach((line, lineIndex) => text(line, x + padX, y - padY - fontSize - lineIndex * leading, fontSize, isHeader));
        x += widths[index];
      });
      rule(margin, rowBottom, contentWidth);
      x = margin; command('0.82 0.85 0.88 RG\n0.35 w');
      for (const columnWidth of widths) { command(`${x.toFixed(2)} ${rowBottom.toFixed(2)} m\n${x.toFixed(2)} ${y.toFixed(2)} l\nS`); x += columnWidth; }
      command(`${x.toFixed(2)} ${rowBottom.toFixed(2)} m\n${x.toFixed(2)} ${y.toFixed(2)} l\nS`);
      y = rowBottom;
    };
    ensure(48); renderRow(headers, true); rows.forEach((row, index) => renderRow(row, false, index % 2 === 1)); y -= 18;
  };
  const symbolSection = (title, entries) => {
    heading(title, true);
    if (!entries.length) paragraph('No entries.');
    else table(['Identifier', 'Display name', 'Access', 'Uses', 'Locations'], entries.map(item => [item.key, item.name, item.access, item.usages, item.locations.join(', ')]), [82, 132, 66, 38, 193]);
  };

  addPage();
  text('YASKAWA / MOTOMAN', margin, y, 10, true, '0.20 0.45 0.68'); y -= 31;
  text('INFORM project documentation', margin, y, 25, true, '0.09 0.29 0.49'); y -= 22;
  paragraph('Generated deterministically from the semantic project index. The tables below summarize jobs, static dependencies, symbols, occurrence locations and diagnostics.');
  heading('Project summary');
  table(['Jobs', 'Variables', 'Positions', 'I/O signals', 'MREG', 'Diagnostics'], [[model.jobs.length, model.variables.length, model.positions.length, model.signals.length, model.registers.length, model.diagnostics.length]], [76, 89, 85, 91, 79, 91]);

  heading('Jobs', true);
  if (!model.jobs.length) paragraph('No jobs indexed.');
  else table(['Job', 'File', 'Calls', 'Labels', 'Var.', 'I/O'], model.jobs.map(job => [job.name, job.file, job.calls.join(', '), job.labels.join(', '), job.variables, job.signals]), [82, 106, 132, 105, 43, 43]);
  heading('Call graph', true);
  if (!model.edges.length) paragraph('No static CALL or JUMP edges.');
  else table(['Caller', 'Kind', 'Target'], model.edges.map(edge => [edge.source, edge.kind, edge.target]), [205, 101, 205]);
  symbolSection('Variables', model.variables);
  symbolSection('Positions', model.positions);
  symbolSection('I/O signals', model.signals);
  symbolSection('MREG registers', model.registers);
  heading('Diagnostics', true);
  if (!model.diagnostics.length) paragraph('No diagnostics.');
  else table(['Job', 'Line', 'Severity', 'Code', 'Message'], model.diagnostics.map(item => [item.job, (item.line ?? 0) + 1, item.severity, item.code, item.message]), [76, 36, 61, 108, 230]);

  pages.forEach((commands, index) => {
    const header = `BT\n0.38 0.43 0.48 rg\n/F1 7 Tf\n1 0 0 1 ${margin} 812 Tm\n(INFORM PROJECT DOCUMENTATION) Tj\nET\n0.82 0.85 0.88 RG\n0.5 w\n${margin} 801 m\n${width - margin} 801 l\nS`;
    const footer = `0.82 0.85 0.88 RG\n0.5 w\n${margin} 42 m\n${width - margin} 42 l\nS\nBT\n0.38 0.43 0.48 rg\n/F1 7 Tf\n1 0 0 1 ${margin} 28 Tm\n(Yaskawa/Motoman INFORM) Tj\n1 0 0 1 ${width - margin - 62} 28 Tm\n(Page ${index + 1} of ${pages.length}) Tj\nET`;
    commands.unshift(header); commands.push(footer);
  });

  const objects = new Map(); const pageRefs = [];
  objects.set(1, '<< /Type /Catalog /Pages 2 0 R >>');
  objects.set(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  objects.set(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
  pages.forEach((commands, index) => {
    const contentId = 5 + index * 2; const pageId = contentId + 1; pageRefs.push(`${pageId} 0 R`);
    const stream = commands.join('\n');
    objects.set(contentId, `<< /Length ${Buffer.byteLength(stream, 'ascii')} >>\nstream\n${stream}\nendstream`);
    objects.set(pageId, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`);
  });
  objects.set(2, `<< /Type /Pages /Kids [${pageRefs.join(' ')}] /Count ${pages.length} >>`);
  const count = 4 + pages.length * 2; let output = '%PDF-1.4\n'; const offsets = [0];
  for (let id = 1; id <= count; id++) { offsets[id] = Buffer.byteLength(output, 'ascii'); output += `${id} 0 obj\n${objects.get(id)}\nendobj\n`; }
  const xref = Buffer.byteLength(output, 'ascii'); output += `xref\n0 ${count + 1}\n0000000000 65535 f \n`;
  for (let id = 1; id <= count; id++) output += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  output += `trailer\n<< /Size ${count + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(output, 'ascii');
}

module.exports = { documentationModel, generateHtml, generateMarkdown, generatePdf };
