'use strict';

// Shared by diagnostics and completion; never extend this from the legacy UDL.
const keywords = require('../resources/inform-keywords.json');
const commandEntries = [
  ...keywords.controls.map(word => ({ word, kind: 'control' })),
  ...keywords.instructions.map(word => ({ word, kind: 'instruction' })),
  ...keywords.specialInstructions.map(word => ({ word, kind: 'instruction' }))
];
const instructions = new Set(commandEntries.map(entry => entry.word));
const operandEntries = [...new Set([...keywords.attachedInstructions, ...keywords.tags])]
  .map(word => ({ word, kind: 'operand' }));

function normalizeCustomInstructions(value = []) {
  if (!Array.isArray(value) || value.length > 256) throw new Error('Zusätzliche INFORM-Befehle müssen eine Liste mit höchstens 256 Befehlsnamen sein.');
  const names = value.map(word => {
    if (typeof word !== 'string' || word.trim().length > 64 || !/^\+?[A-Za-z][A-Za-z0-9_$]*$/.test(word.trim())) {
      throw new Error('Zusätzliche INFORM-Befehle: nur Befehlsnamen ohne Parameter eintragen (Buchstaben, Ziffern, _ oder $, optional + am Anfang).');
    }
    return word.trim().toUpperCase();
  });
  return [...new Set(names)];
}

function isInstruction(word, customInstructions = [], context = {}) {
  if (externalForm(word)) return false;
  return instructions.has(word.toUpperCase()) || customInstructions.includes(word.toUpperCase()) ||
    (context.systemJob === true && keywords.systemInstructions.includes(word.toUpperCase()));
}

function externalForm(word) {
  const name = String(word).toUpperCase();
  return Object.hasOwn(keywords.externalForms, name) ? keywords.externalForms[name] : undefined;
}

function completionEntries(prefix, customInstructions = [], context = {}) {
  if (!/^\s*\S*$/.test(prefix)) return operandEntries;
  const system = context.systemJob === true ? keywords.systemInstructions.map(word => ({ word, kind: 'instruction' })) : [];
  const custom = normalizeCustomInstructions(customInstructions).filter(word => !instructions.has(word) && !externalForm(word) && !system.some(entry => entry.word === word))
    .map(word => ({ word, kind: 'custom' }));
  return [...commandEntries, ...system, ...custom];
}

const instructionSource = word => keywords.supplementalSources[String(word).toUpperCase()];

module.exports = { isInstruction, completionEntries, normalizeCustomInstructions, instructionSource, externalForm };
