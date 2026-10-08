'use strict';

const { analyzeJobGraph, buildProjectIndex } = require('./project-index');
const symbols = require('./symbol-map');
const controllerDiagnostics = require('./controller-diagnostics');
const documentation = require('./documentation');
const { unnamedSymbolGroups } = require('./unnamed-symbols');

function buildDocumentationProject(files, aliases = new Map(), options = {}) {
  const index = buildProjectIndex(files, options.instructionOptions || options);
  const graph = analyzeJobGraph(index, options.entryJobs || []);
  const diagnostics = [];
  const controllerOptions = {
    profile: options.profile || 'yrc1000micro',
    languageLevel: options.languageLevel || 'expanded',
    installedOptions: options.installedOptions || []
  };

  for (const file of files) {
    const job = symbols.jobNameFromText(file.text, file.path).toUpperCase();
    for (const item of index.jobs.get(job)?.diagnostics || []) diagnostics.push({ job, ...item });
    for (const item of controllerDiagnostics.analyzeController(file.text, controllerOptions).diagnostics) diagnostics.push({ job, ...item });
  }
  for (const item of index.missingJobs) diagnostics.push({ job: item.source, line: item.line, severity: 'error', code: 'missing-job', message: `Zieljob ${item.target} fehlt.` });
  for (const name of graph.unreachable) diagnostics.push({ job: name, line: 0, severity: 'warning', code: 'unreachable-job', message: `Job ${name} ist von keinem konfigurierten Einstieg erreichbar.` });
  for (const cycle of graph.cycles) diagnostics.push({ job: cycle[0], line: 0, severity: 'warning', code: 'recursive-job', message: `Rekursiver Jobzyklus: ${cycle.join(' -> ')}.` });
  for (const group of unnamedSymbolGroups(index, options.nameCoverage).filter(item => item.id === 'variables' || item.id === 'positions')) {
    for (const entry of group.entries) {
      const first = entry.usages[0];
      const spelling = [...entry.spellings][0] || entry.key;
      const jobs = [...new Set(entry.usages.map(usage => usage.job))].sort().join(', ');
      diagnostics.push({
        job: first.job,
        line: first.line,
        severity: 'info',
        code: group.id === 'positions' ? 'unnamed-position' : 'unnamed-variable',
        message: `Für ${spelling} fehlt ein Anzeigename (${entry.usages.length} Verwendung(en) in ${jobs}).`
      });
    }
  }

  return { index, graph, diagnostics, model: documentation.documentationModel(index, aliases, diagnostics) };
}

module.exports = { buildDocumentationProject };
