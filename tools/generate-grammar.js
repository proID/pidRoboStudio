'use strict';

const fs = require('node:fs');
const path = require('node:path');

// This reviewed manual catalog is also used by diagnostics and completion.
// Importing a broad UDL here would reintroduce unsupported instructions.
const { instructions: generalInstructions, systemInstructions, controls, specialInstructions, attachedInstructions, tags } = require('../resources/inform-keywords.json');
const instructions = [...generalInstructions, ...systemInstructions];

function regexEscape(word) {
  return word.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
}

function alternation(words) {
  return [...words].sort((a, b) => b.length - a.length || a.localeCompare(b)).map(regexEscape).join('|');
}

const bounded = words => `(?<![A-Za-z0-9_$#])(?:${alternation(words)})(?![A-Za-z0-9_$#])`;
const grammar = {
  $schema: 'https://raw.githubusercontent.com/martinring/tmlanguage/master/tmlanguage.json',
  name: 'Yaskawa/Motoman INFORM',
  scopeName: 'source.yaskawa-inform',
  fileTypes: ['jbi', 'JBI'],
  patterns: [
    { include: '#jobHeaders' },
    { include: '#comments' },
    { include: '#strings' },
    { include: '#labels' },
    { include: '#variables' },
    { include: '#controls' },
    { include: '#specialInstructions' },
    { include: '#instructions' },
    { include: '#attachedInstructions' },
    { include: '#tags' },
    { include: '#numbers' },
    { include: '#operators' }
  ],
  repository: {
    jobHeaders: {
      patterns: [
        { name: 'meta.preprocessor.yaskawa-inform', match: '^\\s*\/{1,3}[A-Za-z][A-Za-z0-9_-]*(?:\\s.*)?$' },
        { name: 'entity.name.section.job.yaskawa-inform', match: '(?<![A-Za-z0-9_$#])(?:JOB|LABEL):[A-Za-z0-9_$-]+' }
      ]
    },
    comments: { patterns: [
      { name: 'comment.line.disabled.yaskawa-inform', begin: '^\\s*(?i:COMM)(?=\\s|$)', end: '$' },
      { name: 'comment.line.apostrophe.yaskawa-inform', begin: "'", end: '$' }
    ] },
    strings: { patterns: [{ name: 'string.quoted.double.yaskawa-inform', begin: '"', end: '"', patterns: [{ name: 'constant.character.escape.yaskawa-inform', match: '\\\\.' }] }] },
    labels: { patterns: [{ name: 'entity.name.label.yaskawa-inform', match: '\\*[A-Za-z0-9_$-]{1,8}' }] },
    variables: {
      patterns: [
        { name: 'variable.other.array.yaskawa-inform', match: '(?<![A-Za-z0-9_$])[-+]?\\$?(?:LBP|LPX|LEX|PX|BP|EX|LB|LI|LD|LR|LS|LP|TM|TF|FL|B|I|D|R|S|P)\\[[^\\]\\r\\n]+\\]' },
        { name: 'variable.other.yaskawa-inform', match: '(?<![A-Za-z0-9_$])[-+]?\\$?(?:LBP|LPX|LEX|PX|BP|EX|LB|LI|LD|LR|LS|LP|TM|TF|FL|B|I|D|R|S|P)\\d+(?![A-Za-z0-9_$])' },
        { name: 'variable.language.signal.yaskawa-inform', match: '(?<![A-Za-z0-9_$])(?:EXIN|EXOUT|IN|OT|IG|OG|IGH|OGH|IGU|OGU|UF|UUF|UDC|VF|GUN|WEV|SCH|SCF|TCH|STEP|OUTPUT|PRESS|SSL|SPR|MREG|ORRIN|IARG|AEF|ASF|CAF|FCF|MPF|PSF)#[^\\s,)]*(?:\\([^)]*\\))?' }
      ]
    },
    controls: { patterns: [{ name: 'keyword.control.yaskawa-inform', match: bounded(controls) }] },
    specialInstructions: { patterns: [{ name: 'support.function.special.yaskawa-inform', match: bounded(specialInstructions) }] },
    instructions: { patterns: [{ name: 'support.function.instruction.yaskawa-inform', match: bounded(instructions) }] },
    attachedInstructions: { patterns: [{ name: 'support.function.attached.yaskawa-inform', match: bounded(attachedInstructions) }] },
    tags: { patterns: [{ name: 'keyword.other.tag.yaskawa-inform', match: bounded(tags) }] },
    numbers: { patterns: [{ name: 'constant.numeric.yaskawa-inform', match: '(?<![A-Za-z0-9_$])[-+]?(?:\\d+\\.\\d*|\\.\\d+|\\d+)(?:[Ee][-+]?\\d+)?(?![A-Za-z0-9_$])' }] },
    operators: { patterns: [{ name: 'keyword.operator.yaskawa-inform', match: '<>|>=|<=|=|>|<|[-+*/(),]' }] }
  }
};

const root = path.resolve(__dirname, '..');
fs.mkdirSync(path.join(root, 'syntaxes'), { recursive: true });
fs.writeFileSync(path.join(root, 'syntaxes', 'yaskawa-inform.tmLanguage.json'), JSON.stringify(grammar, null, 2) + '\n');
console.log(`Generated grammar: ${instructions.length} instructions, ${controls.length} controls, ${specialInstructions.length} special instructions.`);
