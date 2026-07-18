'use strict';

const fs = require('node:fs');
const path = require('node:path');

const xmlPath = process.argv[2];
if (!xmlPath) throw new Error('Usage: node tools/generate-grammar.js <motoman_INFORM.xml>');
const xml = fs.readFileSync(xmlPath, 'utf8');

function decodeXml(value) {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, decimal) => String.fromCodePoint(parseInt(decimal, 10)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'");
}

function group(name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`<Keywords\\s+name="${escaped}">([\\s\\S]*?)<\\/Keywords>`).exec(xml);
  if (!match) throw new Error(`Missing XML keyword group: ${name}`);
  return [...new Set(decodeXml(match[1]).split(/\s+/).filter(Boolean))];
}

function regexEscape(word) {
  return word.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
}

function alternation(words) {
  return [...words].sort((a, b) => b.length - a.length || a.localeCompare(b)).map(regexEscape).join('|');
}

const instructions = group('Keywords1');
const controls = group('Keywords2');
const controllerValues = group('Keywords4');
const specialInstructions = group('Keywords7');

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
    { include: '#controllerValues' },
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
    comments: { patterns: [{ name: 'comment.line.apostrophe.yaskawa-inform', begin: "'", end: '$' }] },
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
    controllerValues: { patterns: [{ name: 'constant.language.controller.yaskawa-inform', match: bounded(controllerValues) }] },
    numbers: { patterns: [{ name: 'constant.numeric.yaskawa-inform', match: '(?<![A-Za-z0-9_$])[-+]?(?:\\d+\\.\\d*|\\.\\d+|\\d+)(?:[Ee][-+]?\\d+)?(?![A-Za-z0-9_$])' }] },
    operators: { patterns: [{ name: 'keyword.operator.yaskawa-inform', match: '<>|>=|<=|=|>|<|[-+*/(),]' }] }
  }
};

const root = path.resolve(__dirname, '..');
fs.mkdirSync(path.join(root, 'syntaxes'), { recursive: true });
fs.mkdirSync(path.join(root, 'resources'), { recursive: true });
fs.writeFileSync(path.join(root, 'syntaxes', 'yaskawa-inform.tmLanguage.json'), JSON.stringify(grammar, null, 2) + '\n');
fs.writeFileSync(path.join(root, 'resources', 'udl-keywords.json'), JSON.stringify({ instructions, controls, controllerValues, specialInstructions }, null, 2) + '\n');
console.log(`Generated grammar: ${instructions.length} instructions, ${controls.length} controls, ${specialInstructions.length} special instructions.`);
