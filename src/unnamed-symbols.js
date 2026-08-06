'use strict';

const POSITION = /^(?:L?(?:P|BP)|PX|EX)/;

function sortedUnnamed(entries) {
  return entries.sort((left, right) => left.key.localeCompare(right.key, undefined, { numeric: true }));
}

function unnamedSymbolGroups(index, names = {}) {
  const globalVariables = names.globalVariables || new Set();
  const jobVariables = names.jobVariables || new Map();
  const signals = names.signals || new Set();
  const unnamedVariables = [];
  const unnamedSignals = [];

  for (const entry of index.variables.values()) {
    const usages = entry.usages.filter(usage => !globalVariables.has(entry.key) && !jobVariables.get(usage.job)?.has(entry.key));
    if (usages.length) unnamedVariables.push({ ...entry, usages });
  }
  for (const entry of index.signals.values()) {
    if (!signals.has(entry.key) && entry.usages.length) unnamedSignals.push(entry);
  }

  return [
    { id: 'variables', label: 'Variablen', entries: sortedUnnamed(unnamedVariables.filter(entry => !POSITION.test(entry.key))) },
    { id: 'positions', label: 'Positionen', entries: sortedUnnamed(unnamedVariables.filter(entry => POSITION.test(entry.key))) },
    { id: 'signals', label: 'I/O-Signale', entries: sortedUnnamed(unnamedSignals.filter(entry => !entry.key.startsWith('MREG#'))) },
    { id: 'mreg', label: 'MREG-Register', entries: sortedUnnamed(unnamedSignals.filter(entry => entry.key.startsWith('MREG#'))) }
  ];
}

module.exports = { unnamedSymbolGroups };
