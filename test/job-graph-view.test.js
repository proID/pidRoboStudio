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


// Archive flags affect job displays, not the complete reference/diagnostic index.
{
  const path = require('node:path');
  const { visibleJobIndex } = require('../src/job-visibility');
  const r1 = path.resolve('robots/r1'), r2 = path.resolve('robots/r2');
  const device = { archivedJobs: ['OLD.JBI'], comparisonExcludedFiles: ['ACTIVE.JBI'] };
  const project = { deviceFor: file => path.dirname(file) === r1 ? device : { archivedJobs: [] } };
  const full = buildProjectIndex([
    { path: path.join(r1, 'MAIN.JBI'), text: '//NAME MAIN\nCALL JOB:LEGACY\nCALL JOB:ACTIVE\nCALL JOB:MISSING\n' },
    { path: path.join(r1, 'old.jbi'), text: '//NAME LEGACY\nCALL JOB:CHILD\n' },
    { path: path.join(r1, 'ACTIVE.JBI'), text: '//NAME ACTIVE\n' },
    { path: path.join(r1, 'CHILD.JBI'), text: '//NAME CHILD\n' },
    { path: path.join(r2, 'OLD.JBI'), text: '//NAME OTHER_ROBOT\n' }
  ]);
  const filtered = visibleJobIndex(full, project);
  assert.deepEqual([...filtered.jobs.keys()], ['MAIN', 'ACTIVE', 'CHILD', 'OTHER_ROBOT']);
  assert.deepEqual(filtered.jobs.get('MAIN').calls.map(c => c.target), ['ACTIVE', 'MISSING']);
  assert.ok(filtered.roots.includes('CHILD'));
  assert.equal(full.jobs.size, 5); assert.equal(full.jobs.get('MAIN').calls.length, 3);
  assert.equal(filtered.missingJobs.length, 1);
  const html = generateJobGraphHtml(filtered, analyzeJobGraph(filtered), 'archived-test');
  assert.ok(!html.includes('data-name="LEGACY"')); assert.ok(html.includes('data-name="OTHER_ROBOT"'));

  const vm = require('node:vm'), { createRequire } = require('node:module');
  const source = path.resolve(__dirname, '../src/project-features.js'), realRequire = createRequire(source);
  const loaded = { exports: {} };
  vm.runInNewContext(require('node:fs').readFileSync(source, 'utf8') + '\nmodule.exports = { ProjectTreeProvider, JobGraphProvider };', {
    module: loaded, require: name => name === 'vscode' ? { workspace: { getConfiguration: () => ({ get: (_, fallback) => fallback }) } } : name === './studio-project' ? { currentProject: project } : realRequire(name)
  }, { filename: source });
  const model = { index: full, graph: analyzeJobGraph(full), changed: { event() {} } };
  const tree = new loaded.exports.ProjectTreeProvider(model), graphTree = new loaded.exports.JobGraphProvider(model);
  assert.equal(tree.getChildren()[0].label, 'Jobs (4)');
  assert.ok(!tree.getChildren({ children: 'jobs' }).some(n => n.label === 'LEGACY'));
  const roots = graphTree.getChildren(); assert.ok(roots.some(n => n.name === 'CHILD'));
  const children = graphTree.getChildren(roots.find(n => n.name === 'MAIN'));
  assert.equal(children.length, 2); assert.ok(!children.some(n => n.label.includes('LEGACY')));
  assert.ok(children.some(n => n.description === 'fehlt'));
  device.archivedJobs = [];
  assert.equal(tree.getChildren()[0].label, 'Jobs (5)');
  assert.equal(graphTree.getChildren(graphTree.getChildren().find(n => n.name === 'MAIN')).length, 3);
  assert.equal(visibleJobIndex(full, project), full);
  device.archivedJobs = ['MAIN.JBI', 'OLD.JBI', 'ACTIVE.JBI', 'CHILD.JBI'];
  assert.equal(tree.getChildren()[0].label, 'Jobs (1)');
  assert.equal(graphTree.getChildren()[0].name, 'OTHER_ROBOT');
}
