'use strict';
const { fileName } = require('./hses-client');

function normalizeFileRules(value, jobsOnly = false) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 5000) throw new Error('Dateimarkierungen müssen eine Liste mit höchstens 5000 Dateinamen sein.');
  return [...new Set(value.map(name => {
    if (typeof name !== 'string') throw new Error('Ungültiger Dateiname in Dateimarkierungen.');
    const normalized = fileName(name.toUpperCase());
    if (jobsOnly && !normalized.endsWith('.JBI')) throw new Error('Nur JBI-Jobs können archiviert werden.');
    return normalized;
  }))].sort();
}
function comparisonSkipReason(device, name) {
  if (device.archivedJobs?.includes(name)) return 'archived';
  if (device.comparisonExcludedFiles?.includes(name)) return 'excluded';
}
module.exports = { normalizeFileRules, comparisonSkipReason };
