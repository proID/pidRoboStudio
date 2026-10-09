'use strict';

const { rules } = require('./inform-syntax');

// The remaining expression forms are checked by inform-condition.js;
// supplemental forms come from the sources recorded in inform-keywords.json.
const forms = {
  IFTHENEXP: 'IFTHENEXP Bedingung [ANDEXP|OREXP Bedingung ...]\n  Anweisungen\nENDIF',
  ELSEIFEXP: 'ELSEIFEXP Bedingung [ANDEXP|OREXP Bedingung ...]',
  WHILEEXP: 'WHILEEXP Bedingung [ANDEXP|OREXP Bedingung ...]\n  Anweisungen\nENDWHILE',
  WAIT: 'WAIT Bedingung [T=Zeit]\nWAIT T=Zeit',
  COMM: 'COMM Anweisung',
  SETLOAD: 'SETLOAD TL#(Werkzeugnummer) TOOLW=Gewicht',
  SMOOTH: 'SMOOTH ADDRATIO=Wert\nSMOOTH NEUTRAL'
};
const examples = { DELAY: 'DELAY 50', OPTON: 'OPTON FUNC=203 PRM1=1', OPTOF: 'OPTOF', AOUT: 'AOUT AO#(1) LI000' };
function syntaxHelp(word) {
  const name = String(word).toUpperCase();
  let syntax = forms[name] || rules[name]?.syntax;
  if (name === 'SET' && syntax) syntax += '\nSET Ziel EXPRESS arithmetischer-Ausdruck';
  if (syntax) return { title: 'Erwartete Syntax', syntax };
  if (examples[name]) return { title: 'Bestätigtes Beispiel (vollständige Syntax noch nicht hinterlegt)', syntax: examples[name] };
  return undefined;
}

module.exports = { syntaxHelp };
