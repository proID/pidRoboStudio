'use strict';

function referenceSearchCommand(uri, position, locations) {
  return {
    title: `${locations.length} Verwendung(en)`,
    command: 'editor.action.showReferences',
    arguments: [uri, position, locations]
  };
}

function codeLensUsages(job) {
  return [...(job?.variableUsages || []), ...(job?.signalUsages || [])];
}

module.exports = { codeLensUsages, referenceSearchCommand };
