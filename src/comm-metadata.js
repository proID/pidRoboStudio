'use strict';

const COMM_LINE = /^([ \t]*\/\/\/COMM[ \t]+)[vV](\d+)\.(\d+)\.(\d+)([ \t]+)\d{2}\.\d{2}\.\d{4}([^\r\n]*)$/m;

function commMetadata(text) {
  const match = COMM_LINE.exec(String(text || ''));
  if (!match) return undefined;
  const line = String(text).slice(0, match.index).split(/\r?\n/).length - 1;
  return {
    line,
    text: match[0],
    prefix: match[1],
    major: match[2],
    minor: match[3],
    patch: match[4],
    dateSpacing: match[5],
    suffix: match[6],
    version: `${match[2]}.${match[3]}.${match[4]}`
  };
}

function localDate(date = new Date()) {
  const pad = value => String(value).padStart(2, '0');
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()}`;
}

function updatedCommLine(currentText, savedText, date = new Date()) {
  const current = commMetadata(currentText);
  if (!current) return undefined;
  const saved = commMetadata(savedText);
  const manuallyChanged = Boolean(saved && current.version !== saved.version);
  const shouldIncrement = Boolean(saved) && !manuallyChanged;
  const patch = shouldIncrement ? (BigInt(current.patch) + 1n).toString() : current.patch;
  return {
    line: current.line,
    text: `${current.prefix}v${current.major}.${current.minor}.${patch}${current.dateSpacing}${localDate(date)}${current.suffix}`,
    incremented: shouldIncrement,
    manuallyChanged
  };
}

module.exports = { commMetadata, localDate, updatedCommLine };
