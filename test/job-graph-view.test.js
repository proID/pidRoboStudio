'use strict';

const assert = require('node:assert/strict');
const { analyzeJobGraph, buildProjectIndex } = require('../src/project-index');
const { generateJobGraphHtml, layoutJobGraph } = require('../src/job-graph-view');

const index = buildProjectIndex([
  { path: 'MAIN.JBI', text: '//NAME MAIN\nCALL JOB:PICK\nCALL JOB:DROP\n' },
  { path: 'PICK.JBI', text: '//NAME PICK\nCALL JOB:DONE\n' },
  { path: 'DROP.JBI', text: '//NAME DROP\nJUMP JOB:DONE\n' },
  { path: 'DONE.JBI', text: '//NAME DONE\n' },
  { path: 'ORPHAN.JBI', text: '//NAME ORPHAN\n' }
]);
const graph = analyzeJobGraph(index, ['MAIN']);
const layout = layoutJobGraph(index);
assert.equal(layout.nodes.get('MAIN').rank, 0);
assert.equal(layout.nodes.get('PICK').rank, 1);
assert.equal(layout.nodes.get('DROP').rank, 1);
assert.equal(layout.nodes.get('DONE').rank, 2);
assert.equal(new Set([...layout.nodes.values()].map(node => `${node.x}|${node.y}`)).size, index.jobs.size);
assert.ok(layout.width >= 760);
assert.ok(layout.height >= 420);

const html = generateJobGraphHtml(index, graph, 'test-nonce', 'C:\\Jobs & Backup');
assert.ok(html.includes('Job suchen…'));
assert.ok(html.includes('Zurücksetzen'));
assert.ok(html.includes('marker-end="url(#arrow-call)"'));
assert.ok(html.includes('class="edge jump"'));
assert.ok(html.includes('C:\\Jobs &amp; Backup'));
assert.ok(html.includes('data-name="MAIN"'));
assert.ok(!html.includes('class="edge-label"'));
assert.deepEqual(generateJobGraphHtml(index, graph, 'test-nonce', 'C:\\Jobs & Backup'), html);
const script = [...html.matchAll(/<script nonce="test-nonce">([\s\S]*?)<\/script>/g)].at(-1)?.[1];
assert.ok(script);
assert.doesNotThrow(() => new Function(script));

const cyclicIndex = buildProjectIndex([
  { path: 'A.JBI', text: '//NAME A\nCALL JOB:B\n' },
  { path: 'B.JBI', text: '//NAME B\nCALL JOB:A\n' }
]);
const cyclicGraph = analyzeJobGraph(cyclicIndex);
const cyclicHtml = generateJobGraphHtml(cyclicIndex, cyclicGraph, 'cycle-nonce');
assert.ok(cyclicHtml.includes('edge call cycle'));
assert.equal(layoutJobGraph(cyclicIndex).nodes.get('A').rank, layoutJobGraph(cyclicIndex).nodes.get('B').rank);
console.log('job graph view tests passed');
