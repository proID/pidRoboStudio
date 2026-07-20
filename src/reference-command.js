'use strict';

function referenceSearchCommand(uri, position, locations) {
  return {
    title: `${locations.length} Verwendung(en)`,
    command: 'editor.action.showReferences',
    arguments: [uri, position, locations]
  };
}

function indexedUsages(job) {
  return [...(job?.variableUsages || []), ...(job?.signalUsages || [])];
}

function currentProjectUsages(indexed, current, documentPath) {
  const normalized = value => String(value || '').replace(/\\/g, '/').toLocaleLowerCase();
  const currentPath = normalized(documentPath);
  return [...(indexed || []).filter(usage => normalized(usage.path) !== currentPath), ...(current || [])];
}

module.exports = { currentProjectUsages, indexedUsages, referenceSearchCommand };
