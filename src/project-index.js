'use strict';

const path = require('node:path');
const language = require('./language-service');
const symbols = require('./symbol-map');

const WRITE_FIRST_VARIABLE = new Set(['SET', 'SETE', 'GETS', 'GETE', 'GETREG', 'DIN', 'INPUT', 'INPUTB']);
const READ_WRITE_FIRST_VARIABLE = new Set(['INC', 'DEC', 'ADD', 'SUB', 'MUL', 'DIV']);
const WRITE_SIGNALS = new Set(['DOUT', 'PULSE', 'AOUT']);

function classifyLine(line) {
  const code = language.stripComment(line);
  const token = language.firstToken(code);
  const variables = symbols.findVariables(code).map(item => ({ ...item, access: 'read' }));
  const signals = symbols.findSignals(code).map(item => ({ ...item, access: 'read' }));
  if (WRITE_FIRST_VARIABLE.has(token) && variables[0]) variables[0].access = 'write';
  if (READ_WRITE_FIRST_VARIABLE.has(token) && variables[0]) variables[0].access = 'readwrite';
  if (token === 'SETREG') {
    if (signals[0]?.signal.startsWith('MREG#')) signals[0].access = 'write';
  } else if (token === 'GETREG') {
    if (signals[0]?.signal.startsWith('MREG#')) signals[0].access = 'read';
  } else if (WRITE_SIGNALS.has(token) && signals[0]) {
    signals[0].access = 'write';
  }
  return { token, variables, signals };
}

function addUsage(map, key, usage, spelling) {
  if (!map.has(key)) map.set(key, { key, spellings: new Set(), usages: [] });
  const target = map.get(key);
  if (spelling) target.spellings.add(spelling);
  target.usages.push(usage);
}

function buildProjectIndex(files, options = {}) {
  const jobs = new Map();
  const variables = new Map();
  const signals = new Map();
  for (const file of files) {
    const text = file.text || '';
    const lines = text.split(/\r?\n/);
    const jobName = symbols.jobNameFromText(text, file.path).toUpperCase();
    const analysis = language.analyze(text, typeof options === 'function' ? options(file) : options);
    const job = {
      name: jobName,
      path: file.path,
      calls: [],
      labels: [...analysis.labels.keys()],
      diagnostics: analysis.diagnostics,
      variableUsages: [],
      signalUsages: []
    };
    for (let lineNumber = 0; lineNumber < lines.length; lineNumber++) {
      const line = lines[lineNumber];
      const classified = classifyLine(line);
      for (const match of language.stripComment(line).matchAll(/\b(CALL|JUMP)\s+JOB:([A-Za-z0-9_$-]+)/gi)) {
        job.calls.push({ target: match[2].toUpperCase(), kind: match[1].toUpperCase(), line: lineNumber, start: match.index, end: match.index + match[0].length });
      }
      for (const variable of classified.variables) {
        const usage = { job: jobName, path: file.path, line: lineNumber, start: variable.start, end: variable.end, access: variable.access };
        job.variableUsages.push({ key: variable.variable, ...usage });
        addUsage(variables, variable.variable, usage, variable.text.replace(/^[-+]/, '').toUpperCase());
      }
      for (const signal of classified.signals) {
        const usage = { job: jobName, path: file.path, line: lineNumber, start: signal.start, end: signal.end, access: signal.access };
        job.signalUsages.push({ key: signal.signal, ...usage });
        addUsage(signals, signal.signal, usage, signal.text.toUpperCase());
      }
    }
    jobs.set(jobName || path.basename(file.path, path.extname(file.path)).toUpperCase(), job);
  }
  const missingJobs = [];
  const calledJobs = new Set();
  for (const job of jobs.values()) {
    for (const call of job.calls) {
      calledJobs.add(call.target);
      if (!jobs.has(call.target)) missingJobs.push({ source: job.name, ...call });
    }
  }
  const roots = [...jobs.keys()].filter(name => !calledJobs.has(name));
  return { jobs, variables, signals, missingJobs, roots };
}

function serializableIndex(index) {
  const serializeUsageMap = map => [...map.values()].map(item => ({ ...item, spellings: [...item.spellings] }));
  return {
    jobs: [...index.jobs.values()],
    variables: serializeUsageMap(index.variables),
    signals: serializeUsageMap(index.signals),
    missingJobs: index.missingJobs,
    roots: index.roots
  };
}

function analyzeJobGraph(index, configuredEntries = []) {
  const callers = new Map([...index.jobs.keys()].map(name => [name, []]));
  for (const job of index.jobs.values()) {
    for (const call of job.calls) if (callers.has(call.target)) callers.get(call.target).push({ source: job.name, ...call });
  }
  const entries = configuredEntries.map(name => String(name).toUpperCase()).filter(name => index.jobs.has(name));
  if (!entries.length) entries.push(...index.roots);
  const reachable = new Set();
  const visitReachable = name => {
    if (reachable.has(name)) return;
    reachable.add(name);
    for (const call of index.jobs.get(name)?.calls || []) if (index.jobs.has(call.target)) visitReachable(call.target);
  };
  entries.forEach(visitReachable);

  const cycles = [];
  const cycleKeys = new Set();
  const visited = new Set();
  function visit(name, stack) {
    const at = stack.indexOf(name);
    if (at >= 0) {
      const cycle = [...stack.slice(at), name];
      const canonical = [...new Set(cycle.slice(0, -1))].sort().join('|');
      if (!cycleKeys.has(canonical)) { cycleKeys.add(canonical); cycles.push(cycle); }
      return;
    }
    if (visited.has(name)) return;
    for (const call of index.jobs.get(name)?.calls || []) if (index.jobs.has(call.target)) visit(call.target, [...stack, name]);
    visited.add(name);
  }
  for (const name of index.jobs.keys()) visit(name, []);
  return { callers, entries, cycles, unreachable: [...index.jobs.keys()].filter(name => !reachable.has(name)) };
}

module.exports = { analyzeJobGraph, buildProjectIndex, classifyLine, serializableIndex };
