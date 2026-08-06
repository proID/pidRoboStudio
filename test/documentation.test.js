'use strict';

const assert = require('node:assert/strict');
const { buildProjectIndex } = require('../src/project-index');
const { documentationModel, generateHtml, generateMarkdown, generatePdf } = require('../src/documentation');
const { buildDocumentationProject } = require('../src/documentation-project');

const index = buildProjectIndex([{ path: 'MAIN.JBI', text: '//NAME MAIN\nSET I001 1\nCALL JOB:SUB\n' }, { path: 'SUB.JBI', text: '//NAME SUB\nDOUT OT#(1) ON\n' }]);
const model = documentationModel(index, new Map([['I1', 'Counter']]), [{ job: 'MAIN', line: 1, severity: 'warning', code: 'sample', message: 'Sample diagnostic' }]);
const markdown = generateMarkdown(model); const html = generateHtml(model); const pdf = generatePdf(model);
assert.ok(markdown.includes('| MAIN | MAIN.JBI | CALL SUB |'));
assert.ok(markdown.includes('| I1 | Counter | write-only |'));
assert.ok(html.startsWith('<!doctype html>\n'));
assert.ok(html.includes('<td>Sample diagnostic</td>'));
assert.equal(pdf.subarray(0, 8).toString('ascii'), '%PDF-1.4');
assert.ok(pdf.includes(Buffer.from('Page 1 of')));
assert.ok(pdf.includes(Buffer.from('Project summary')));
assert.ok(pdf.includes(Buffer.from('Sample diagnostic')));
assert.deepEqual(generatePdf(model), pdf);

const selectedProject = buildDocumentationProject([
  { path: 'selected/MAIN.JBI', text: '//NAME MAIN\nSET I001 1\nCALL JOB:SUB\n' },
  { path: 'selected/nested/SUB.JBI', text: '//NAME SUB\nSET D000 2\nSET B000 0\n' }
], new Map([['I1', 'Counter'], ['D0', 'Result'], ['I99', 'Backup only']]), {
  entryJobs: ['MAIN'],
  nameCoverage: { globalVariables: new Set(['I1', 'D0']), jobVariables: new Map(), signals: new Set() }
});
assert.deepEqual(selectedProject.model.jobs.map(job => job.name), ['MAIN', 'SUB']);
assert.equal(selectedProject.model.variables.find(item => item.key === 'I1').name, 'Counter');
assert.equal(selectedProject.model.variables.find(item => item.key === 'D0').name, 'Result');
assert.equal(selectedProject.model.variables.some(item => item.key === 'I99'), false);
assert.equal(selectedProject.diagnostics.some(item => item.code === 'missing-job'), false);
const unnamedDiagnostic = selectedProject.diagnostics.find(item => item.code === 'unnamed-variable');
assert.equal(unnamedDiagnostic.job, 'SUB');
assert.equal(unnamedDiagnostic.line, 2);
assert.ok(unnamedDiagnostic.message.includes('B000'));
assert.ok(generateMarkdown(selectedProject.model).includes('| unnamed-variable |'));
assert.ok(generateHtml(selectedProject.model).includes('<td>unnamed-variable</td>'));
const selectedPdf = generatePdf(selectedProject.model);
assert.ok(selectedPdf.includes(Buffer.from('unnamed-variable')));
assert.ok(selectedPdf.includes(Buffer.from('B000')));
console.log('documentation tests passed');
