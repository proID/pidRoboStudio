'use strict';

const { findVariables, maskStringsAndComment } = require('./symbol-map');
const { firstToken } = require('./language-service');
const { languageLevels } = require('../resources/inform-keywords.json');
const { tokenize, int } = require('./inform-operands');

const PROFILES = {
  yrc1000micro: { id: 'yrc1000micro', label: 'YRC1000micro', mregReadMax: 999, mregWriteMax: 599, timerMax: 59, toolMax: 63, positionMax: 127 },
  yrc1000: { id: 'yrc1000', label: 'YRC1000', mregReadMax: 999, mregWriteMax: 599, timerMax: 59, toolMax: 63, positionMax: 127 }
};
const OPTIONAL_TAGS = [
  { pattern: /\bSPDL\s*=/i, option: 'servo-float', label: 'SPDL', page: 250 },
  { pattern: /\bMTE?\s*=/i, option: 'axis-endless', label: 'MT/MTE', page: 252 },
  { pattern: /\bENWAIT\b/i, option: 'conditional-nwait', label: 'ENWAIT', page: 252 },
  { pattern: /\bNSRCH\b/i, option: 'search-in-motion', label: 'NSRCH', page: 253 },
  { pattern: /\+(?:MOVJ|MOVL|MOVC|MOVS)\b/i, option: 'coordinated-control', label: '+MOV', page: 255 }
];

function profileFor(value) {
  return PROFILES[String(value || '').toLowerCase()] || PROFILES.yrc1000micro;
}

function range(line, start, end) { return { line, start, end }; }

function analyzeController(text, options = {}) {
  const profile = profileFor(options.profile);
  const languageLevel = String(options.languageLevel || 'expanded').toLowerCase();
  const installedOptions = new Set((options.installedOptions || []).map(value => String(value).toLowerCase()));
  const diagnostics = [];
  const lines = text.split(/\r?\n/);
  const add = (line, start, end, message, severity, code, manualPage) => diagnostics.push({
    ...range(line, start, end),
    message: `[${profile.label}/${languageLevel.toUpperCase()}] ${message} (Yaskawa 181276-1CD, PDF-Seite ${manualPage})`,
    severity,
    code,
    profile: profile.id,
    languageLevel,
    manualPage
  });

  for (let lineNumber = 0; lineNumber < lines.length; lineNumber++) {
    const raw = lines[lineNumber];
    const code = maskStringsAndComment(raw);
    const token = firstToken(code);
    if (!token) continue;
    const availability = languageLevels[token];
    // NOP is automatically registered at the start of every job, including SUBSET.
    if (availability && token !== 'NOP' && !availability.levels.includes(languageLevel)) {
      const start = code.toUpperCase().indexOf(token);
      add(lineNumber, start, start + token.length, `${token} ist in ${languageLevel.toUpperCase()} nicht verfügbar; zulässig: ${availability.levels.join(', ').toUpperCase()}.`, 'error', 'controller-language-level', availability.page);
    }

    for (const variable of findVariables(code)) {
      const timer = /^TM(\d+)$/i.exec(variable.text.replace(/^[-+]/, ''));
      if (timer && Number(timer[1]) > profile.timerMax) add(lineNumber, variable.start, variable.end, `Timer ${variable.text} liegt außerhalb des dokumentierten Bereichs TM000–TM${String(profile.timerMax).padStart(3, '0')}.`, 'error', 'controller-timer-range', 124);
      const position = /^(P|BP|EX)(\d+)$/i.exec(variable.text.replace(/^[-+]/, ''));
      if (position && Number(position[2]) > profile.positionMax) add(lineNumber, variable.start, variable.end, `${variable.text} liegt außerhalb des dokumentierten Positionsbereichs ${position[1].toUpperCase()}000–${position[1].toUpperCase()}${profile.positionMax}.`, 'error', 'controller-position-range', 247);
      if (languageLevel !== 'expanded' && (/^L/i.test(variable.text.replace(/^[-+]/, '')) || variable.text.includes('['))) add(lineNumber, variable.start, variable.end, `${variable.text} benötigt laut Handbuch den EXPANDED-Sprachumfang.`, 'error', 'controller-variable-language-level', 247);
    }

    for (const rule of OPTIONAL_TAGS) {
      const match = rule.pattern.exec(code);
      if (match && !installedOptions.has(rule.option)) add(lineNumber, match.index, match.index + match[0].length, `${rule.label} benötigt die Controlleroption „${rule.option}“.`, 'warning', 'controller-option-required', rule.page);
    }

    const numericRange = (pattern, minimum, maximum, label, diagnosticCode, page) => {
      const match = pattern.exec(code); if (!match) return;
      const value = Number(match[1]);
      if (value < minimum || value > maximum) add(lineNumber, match.index, match.index + match[0].length, `${label}=${match[1]} liegt außerhalb des dokumentierten Bereichs ${minimum}–${maximum}.`, 'error', diagnosticCode, page);
    };
    numericRange(/\bVJ\s*=\s*([+-]?\d+(?:\.\d+)?)/i, 0.01, 100, 'VJ', 'controller-motion-vj-range', 250);
    numericRange(/\bPL\s*=\s*([+-]?\d+)/i, 0, 8, 'PL', 'controller-motion-pl-range', 250);
    numericRange(/\bACC\s*=\s*([+-]?\d+(?:\.\d+)?)/i, 20, 100, 'ACC', 'controller-motion-acc-range', 253);
    numericRange(/\bDEC\s*=\s*([+-]?\d+(?:\.\d+)?)/i, 20, 100, 'DEC', 'controller-motion-dec-range', 253);

    for (const match of code.matchAll(/\bMREG#\((\d+)\)/gi)) {
      const number = Number(match[1]);
      const maximum = token === 'SETREG' ? profile.mregWriteMax : profile.mregReadMax;
      if (number > maximum) add(lineNumber, match.index, match.index + match[0].length, `${match[0]} überschreitet für ${token || 'diese Verwendung'} den dokumentierten Höchstwert ${maximum}.`, 'error', 'controller-mreg-range', token === 'SETREG' ? 237 : 239);
    }
    for (const match of code.matchAll(/\bTL#\((\d+)\)/gi)) {
      if (Number(match[1]) > profile.toolMax) add(lineNumber, match.index, match.index + match[0].length, `${match[0]} überschreitet den dokumentierten Werkzeugbereich 0–${profile.toolMax}.`, 'error', 'controller-tool-range', 173);
    }

    if (token === 'SETTM') {
      const syntax = /^\s*SETTM\s+(\S+)(?:\s+(\S+))?/i.exec(code);
      if (syntax && !/^TM\d+$/i.test(syntax[1])) {
        const start = code.indexOf(syntax[1]);
        add(lineNumber, start, start + syntax[1].length, 'SETTM erwartet als Ziel eine TM-Variable.', 'error', 'controller-settm-target-type', 124);
      }
      if (syntax?.[2] && /^[+-]?\d+$/.test(syntax[2])) {
        const value = BigInt(syntax[2]);
        if (value < -2147483648n || value > 2147483647n) {
          const start = code.indexOf(syntax[2], code.indexOf(syntax[1]) + syntax[1].length);
          add(lineNumber, start, start + syntax[2].length, 'Der SETTM-Zeitwert liegt außerhalb des dokumentierten 32-Bit-Bereichs.', 'error', 'controller-settm-value-range', 125);
        }
      }
    }
    if (token === 'GETREG') {
      const destination = /^\s*GETREG\s+(\S+)/i.exec(code)?.[1];
      if (destination && !/^(?:LI|I)(?:\d+|\[[^\]]+\])$/i.test(destination)) {
        const start = code.indexOf(destination);
        add(lineNumber, start, start + destination.length, 'GETREG erwartet als Ziel eine I-/LI-Variable.', 'error', 'controller-getreg-target-type', 239);
      }
    }
    if (token === 'SETREG') {
      const operands = tokenize(code).tokens;
      const source = /^(LOW|HIGH)$/i.test(operands[2]?.value || '') ? operands[3] : operands[2];
      if (source && !int(source.value)) {
        add(lineNumber, source.start, source.end, 'SETREG erwartet als Quelldaten eine I-/LI-Variable oder Ganzzahlkonstante.', 'error', 'controller-setreg-source-type', 237);
      }
    }
  }
  return { diagnostics, profile, languageLevel };
}

module.exports = { PROFILES, analyzeController, profileFor };
