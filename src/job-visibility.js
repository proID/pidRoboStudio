'use strict';
const path = require('node:path');

// A display-only projection: retain the complete index for references and diagnostics.
function visibleJobIndex(index, project) {
  const hidden = new Set([...index.jobs.values()].filter(job =>
    project.deviceFor(job.path)?.archivedJobs?.includes(path.basename(job.path).toUpperCase())
  ).map(job => job.name));
  if (!hidden.size) return index;
  const jobs = new Map([...index.jobs].filter(([name]) => !hidden.has(name)).map(([name, job]) =>
    [name, { ...job, calls: job.calls.filter(call => !hidden.has(call.target)) }]
  ));
  const called = new Set([...jobs.values()].flatMap(job => job.calls.map(call => call.target)));
  return { ...index, jobs, roots: [...jobs.keys()].filter(name => !called.has(name)),
    missingJobs: index.missingJobs.filter(call => !hidden.has(call.source) && !hidden.has(call.target)) };
}
module.exports = { visibleJobIndex };
