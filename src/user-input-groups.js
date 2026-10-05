'use strict';

// USRGRPIN.DAT contains //USRGRPIN n, ///NAME and start,length,extra.
// Keep the third field as controller metadata; live values are the raw input bits.
function parseUserInputGroups(text) {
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
    const header = /^\/\/USRGRPIN\s+(\d+)$/i.exec(line);
    if (header) {
      finish();
      const number = Number(header[1]);
      current = { key: `IGU#(${number})`, name: '', line: index + 1 };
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
    if (current.configured && (!Number.isInteger(start) || start < 1 || length < 1 || length > 32 || start + length - 1 > 4096)) current.error ||= 'Erwartet: Eingang 1 … 4096 und 1 … 32 Bit innerhalb des Eingangsbereichs.';
  }
  finish();
  if (!groups.size) warnings.push('Keine USRGRPIN-Gruppendefinitionen gefunden.');
  return { groups: [...groups.values()], warnings };
}

function userInputGroupAddress(key, group) {
  if (!group || group.key !== key) throw new Error(key + ': Definition in USRGRPIN.DAT fehlt.');
  if (group.error) throw new Error(key + ': ' + group.error);
  if (!group.configured) throw new Error(key + ': nicht konfiguriert (USRGRPIN.DAT).');
  const { start, length } = group;
  if (!Number.isInteger(start) || !Number.isInteger(length) || start < 1 || length < 1 || length > 32 || start + length - 1 > 4096) throw new Error(key + ': ungültiger Eingangsbereich.');
  const offset = (start - 1) % 8;
  return { key, kind: 'IO', index: 1 + Math.floor((start - 1) / 8), offset, length, count: Math.ceil((offset + length) / 8), userGroup: true, readOnly: true };
}

module.exports = { parseUserInputGroups, userInputGroupAddress };
