'use strict';

const assert = require('node:assert/strict');
const { buildProjectIndex } = require('../src/project-index');
const { documentationModel, generateHtml, generateMarkdown, generatePdf } = require('../src/documentation');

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
console.log('documentation tests passed');
