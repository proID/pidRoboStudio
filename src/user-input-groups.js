'use strict';

// USRGRPIN/USRGRPOT.DAT contain numbered sections, names and start,length,extra.
// Keep the third field as controller metadata; live values are the raw IO bits.
function parseUserGroups(text, output = false) {
  const section = output ? 'USRGRPOT' : 'USRGRPIN', type = output ? 'OGU' : 'IGU';
  const groups = new Map(), warnings = [];
  let current;
  function finish() {
    if (!current) return;
    const { key, line } = current;
    if (!current.data) current.error ||= 'Startadresse und Bitlänge fehlen.';
    if (groups.has(key)) current.error = 'Gruppennummer mehrfach definiert.';
    if (current.error) warnings.push(`${key}, Zeile ${line}: ${current.error}`);
    groups.set(key, current);
  }
  for (const [index, raw] of text.replace(/^\uFEFF/, '').split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line) continue;
    const header = new RegExp('^//'+(output ? 'USRGRP(?:OT|OUT)' : section)+'\\s+(\\d+)$', 'i').exec(line);
    if (header) {
      finish();
      const number = Number(header[1]);
      current = { key: `${type}#(${number})`, name: '', line: index + 1 };
      if (!Number.isInteger(number) || number < 1 || number > 64) current.error = 'Gruppennummer außerhalb 1 … 64.';
      continue;
    }
    if (!current) { warnings.push(`Zeile ${index + 1}: Gruppenabschnitt erwartet.`); continue; }
    const name = /^\/\/\/NAME(?:\s+(.*))?$/i.exec(line);
    if (name) { current.name = (name[1] || '').trim(); continue; }
    const data = /^(\d+)\s*,\s*(\d+)\s*,\s*(\d+)$/.exec(line);
    if (!data || current.data) { current.error ||= 'Ungültige oder mehrfache Gruppendefinition.'; continue; }
    current.data = true;
    const [start, length, extra] = data.slice(1).map(Number);
    Object.assign(current, { start, length, extra });
    current.configured = start !== 0 || length !== 0;
    if (!Number.isSafeInteger(extra)) current.error ||= 'Ungültiges Zusatzfeld.';
    if (current.configured && (!Number.isInteger(start) || start < 1 || length < 1 || length > 32 || start + length - 1 > 4096)) current.error ||= output ? 'Erwartet: Ausgang 1 … 4096 und 1 … 32 Bit innerhalb des Ausgangsbereichs.' : 'Erwartet: Eingang 1 … 4096 und 1 … 32 Bit innerhalb des Eingangsbereichs.';
  }
  finish();
  if (!groups.size) warnings.push('Keine '+section+'-Gruppendefinitionen gefunden.');
  return { groups: [...groups.values()], warnings };
}

function userGroupAddress(key, group, output = false) {
  const source = output ? 'USRGRPOT.DAT' : 'USRGRPIN.DAT';
  if (!group || group.key !== key) throw new Error(key + ': Definition in '+source+' fehlt.');
  if (group.error) throw new Error(key + ': ' + group.error);
  if (!group.configured) throw new Error(key + ': nicht konfiguriert ('+source+').');
  const { start, length } = group;
  if (!Number.isInteger(start) || !Number.isInteger(length) || start < 1 || length < 1 || length > 32 || start + length - 1 > 4096) throw new Error(key + (output ? ': ungültiger Ausgangsbereich.' : ': ungültiger Eingangsbereich.'));
  const offset = (start - 1) % 8;
  return { key, kind: 'IO', index: (output ? 1001 : 1) + Math.floor((start - 1) / 8), offset, length, count: Math.ceil((offset + length) / 8), userGroup: true, readOnly: true };
}

const parseUserInputGroups = text => parseUserGroups(text);
const parseUserOutputGroups = text => parseUserGroups(text, true);
const userInputGroupAddress = (key, group) => userGroupAddress(key, group);
const userOutputGroupAddress = (key, group) => userGroupAddress(key, group, true);
module.exports = { parseUserInputGroups, parseUserOutputGroups, userInputGroupAddress, userOutputGroupAddress };
