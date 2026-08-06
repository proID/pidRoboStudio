'use strict';

const { analyzeJobGraph, buildProjectIndex } = require('./project-index');
const symbols = require('./symbol-map');
const controllerDiagnostics = require('./controller-diagnostics');
const documentation = require('./documentation');

function buildDocumentationProject(files, aliases = new Map(), options = {}) {
  const index = buildProjectIndex(files);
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

  return { index, graph, diagnostics, model: documentation.documentationModel(index, aliases, diagnostics) };
}

module.exports = { buildDocumentationProject };
