'use strict';

// Shared, browser-safe instruction reference. Source: Yaskawa 181275-1CD,
// RE-CKI-A469 rev. 4, sections 2, 11, 12 and 15. No controller state is inferred.
const MANUAL = { title: 'YRC1000micro Concurrent I/O · 181275-1CD, Rev. 4', url: 'https://www.motoman.com/getmedia/9a0480d1-aa8b-4aca-83c6-e7e88b4eaa4c/181275-1cd', steps: 1500, scanMs: 1 };
const documentedSignals = new Map(require('./ladder-signals-micro.json').signals.flatMap(entry => entry.addresses.map(address => [address, entry])));
const operand = (key, label, range, access = 'read') => ({ key, label, range, access });
const bit = operand('Kontakt', 'Relaisadresse', '#xxxxx · Bit 0–7');
const out = operand('D', 'Ausgang', '#0xxxx, #3xxxx, #4xxxx oder #7xxxx', 'write');
const numeric = '0–65535 oder M000–M999';
const data = numeric + ', Byte #xxxx0 oder Word W#xxxx0';
const target = 'M000–M599, Byte #xxxx0 oder Word W#xxxx0';
const s = operand('S', 'Quelle', data), s1 = operand('S1', 'Quelle 1', data), s2 = operand('S2', 'Quelle 2', data), d = operand('D', 'Ziel', target, 'write');
const current = operand('D', 'Istwertregister', 'M000–M559 · exklusiv für diesen Zeit-/Zählbaustein', 'write');
const preset = operand('S', 'Sollwert', numeric);
const instructions = {};
function define(op, title, operands, description, section, options = {}) {
  const page = section >= 14 ? section + 122 : [0, 128, 128, 129, 129, 129, 130, 130, 131, 131, 132, 132, 133, 134][section];
  instructions[op] = { title, operands, description, section: '12.2.' + section, page, steps: 1, ...options };
}
for (const [op, title, description, section] of [
  ['STR', 'Schließer / Logikbeginn', 'Beginnt einen Logikzweig und speichert ein vorheriges Zwischenergebnis.', 1],
  ['STR-NOT', 'Öffner / Logikbeginn', 'Beginnt einen Logikzweig mit negiertem Kontakt.', 2],
  ['AND', 'Schließer in Reihe', 'Verknüpft das bisherige Ergebnis mit diesem Kontakt durch UND.', 3],
  ['AND-NOT', 'Öffner in Reihe', 'Verknüpft das bisherige Ergebnis mit dem negierten Kontakt durch UND.', 4],
  ['OR', 'Schließer parallel', 'Verknüpft das bisherige Ergebnis mit diesem Kontakt durch ODER.', 5],
  ['OR-NOT', 'Öffner parallel', 'Verknüpft das bisherige Ergebnis mit dem negierten Kontakt durch ODER.', 6]
]) define(op, title, [bit], description, section);
define('AND-STR', 'Zweige durch UND verbinden', [], 'Verknüpft zwei unabhängig berechnete Zwischenergebnisse durch UND.', 7);
define('OR-STR', 'Zweige durch ODER verbinden', [], 'Verknüpft zwei Zwischenergebnisse durch ODER.', 8);
define('OUT', 'Ausgangsspule', [out], 'Schreibt das logische Ergebnis auf ein Relais. Jedes Ausgangsrelais darf nur einmal beschrieben werden.', 9);
define('PART', 'Programmbereich', [operand('N', 'Bereich', '1: System · 2: Anwender')], 'PART 1 ist geschützt. PART 2 enthält die bearbeitbare Anwenderlogik.', 10);
define('END', 'Programmende', [], 'Schließt das Ladder-Programm ab. Nachfolgende Alarm- und Meldungstabellen sind keine Logik.', 11);
define('TMR', 'Einschaltverzögerung · 100 ms', [current, preset], 'Zählt den Istwert bei aktivem Eingang alle 100 ms abwärts. Bei 0 wird der Ausgang wahr; bei inaktivem Eingang wird der Sollwert geladen.', 12, { steps: 2, timeBaseMs: 100, defaults: ['M010', '10'] });
define('CNT', 'Abwärtszähler', [current, preset], 'C zählt bei positiver Flanke abwärts. R lädt den Sollwert und hat Vorrang vor C. Bei 0 wird der Ausgang wahr; weitere Zählimpulse werden bis zum Rücksetzen ignoriert.', 13, { steps: 2, defaults: ['M011', '10'] });
define('GSTR', 'Gruppenübertragung · Quelle', [operand('S', 'Quellbyte', '#xxxx0 · 8 Bit')], 'GSTR und GOUT bilden gemeinsam einen GRP-Block: Ein Byte wird unverändert übertragen.', 14);
define('GOUT', 'Gruppenübertragung · Ziel', [operand('D', 'Zielbyte', '#0xxx0, #3xxx0, #4xxx0 oder #7xxx0 · 8 Bit', 'write')], instructions.GSTR.description, 14);
define('PLS', 'Positive Flanke', [out], 'Schreibt beim Wechsel der Eingangsbedingung von AUS nach EIN einen Impuls für genau einen Scan.', 15, { defaults: ['#70010'] });
define('PLF', 'Negative Flanke', [out], 'Schreibt beim Wechsel der Eingangsbedingung von EIN nach AUS einen Impuls für genau einen Scan.', 16, { defaults: ['#70010'] });
for (const [op, title, description, section, flags] of [
  ['ADD', 'Addition', 'D = S1 + S2 als vorzeichenloser 16-Bit-Wert. Carry zeigt Überlauf, Zero das Ergebnis 0.', 17, 'C, Z; E = 0'],
  ['SUB', 'Subtraktion', 'D = S1 − S2 als vorzeichenloser 16-Bit-Wert. Carry zeigt ein negatives Ergebnis, Zero das Ergebnis 0.', 18, 'C, Z; E = 0'],
  ['MUL', 'Multiplikation', '32-Bit-Ergebnis: D enthält das Low-Word, das unmittelbar folgende Register D+1 das High-Word.', 19, 'C = Z = E = 0'],
  ['DIV', 'Division', 'D enthält den ganzzahligen Quotienten S1 / S2. Bei Division durch 0 bleibt D unverändert und Error wird gesetzt.', 20, 'E; C = Z = 0'],
  ['MOD', 'Divisionsrest', 'D enthält den Rest der Division S1 / S2. Bei Division durch 0 bleibt D unverändert und Error wird gesetzt.', 21, 'E; C = Z = 0']
]) define(op, title, [operand('S1', 'Quelle 1', numeric), operand('S2', 'Quelle 2', numeric), operand('D', op === 'MUL' ? 'Ziel · Low-Word' : 'Ziel', op === 'MUL' ? 'M000–M598 · D+1 enthält das High-Word' : 'M000–M599', 'write')], description, section, { steps: 2, flags, defaults: ['M100', '1', 'M110'] });
define('BIN', 'BCD nach Binär', [operand('S', 'BCD-Quelle', 'M000–M999, Byte #xxxx0 oder Word W#xxxx0'), d], 'Konvertiert BCD nach Binär. Ungültige BCD-Ziffern setzen Error; das Ziel bleibt dabei unverändert.', 22, { steps: 2, flags: 'C, E; Z = 0' });
define('BCD', 'Binär nach BCD', [operand('S', 'Binärquelle', 'M000–M599, Byte #xxxx0 oder Word W#xxxx0 (Tabelle 12-1)'), d], 'Konvertiert Binärwerte bis 9999 nach BCD. Größere Werte setzen Error. Die Registergrenze der Quelle ist im Handbuch widersprüchlich: Tabelle 12-1 nennt M599, Abschnitt 12.2.23 M999.', 23, { steps: 2, flags: 'C, E; Z = 0' });
define('MOV', 'Wert übertragen', [s, d], 'Überträgt einen 8-/16-Bit-Wert bei aktiver Eingangsbedingung. Bei einem Byteziel kann Carry einen Breitenverlust anzeigen.', 24, { steps: 2, flags: 'C; Z = E = 0', defaults: ['0', 'M100'] });
for (const [op, title, description, section] of [
  ['WAND', 'Bitweises UND', 'Verknüpft jedes korrespondierende Bit von S1 und S2 durch UND.', 25],
  ['WOR', 'Bitweises ODER', 'Verknüpft jedes korrespondierende Bit von S1 und S2 durch ODER.', 26],
  ['WXOR', 'Bitweises Exklusiv-ODER', 'Setzt ein Ergebnisbit, wenn die entsprechenden Quellbits verschieden sind.', 27]
]) define(op, title, [s1, s2, d], description, section, { steps: 2, defaults: ['M100', '1', 'M110'] });
define('WNOT', 'Bitweise Negation', [s, d], 'Invertiert die Bits der Quelle. Auch eine dezimale Konstante ist als Quelle zulässig.', 28, { steps: 2 });
for (const [op, title, description, section] of [
  ['SHL', 'Nach links schieben', 'Schiebt in Richtung MSB, füllt rechts mit 0 und übernimmt das zuletzt herausgeschobene Bit in Carry.', 29],
  ['SHR', 'Nach rechts schieben', 'Schiebt in Richtung LSB, füllt links mit 0 und übernimmt das zuletzt herausgeschobene Bit in Carry.', 30],
  ['ROL', 'Nach links rotieren', 'Rotiert das MSB ins LSB und nach Carry. Carry ist selbst kein Teil des Rotationsrings.', 31],
  ['ROR', 'Nach rechts rotieren', 'Rotiert das LSB ins MSB und nach Carry. Carry ist selbst kein Teil des Rotationsrings.', 32]
]) define(op, title, [s, operand('n', 'Anzahl Bits', '0–16'), d], description + ' Wird bei aktiver Bedingung in jedem Scan ausgeführt; für einmalige Ausführung einen PLS-/PLF-Ausgang als Bedingung verwenden.', section, { steps: 2, flags: 'C; Z = E = 0', defaults: ['M100', '1', 'M110'] });
define('BMOV', 'Blockübertragung', [operand('S', 'Quelle', 'M000–M999 oder Byte #xxxx0'), operand('n', 'Anzahl Bytes', '1–999 · ein Register enthält 2 Bytes'), operand('D', 'Ziel', 'M000–M599 oder Byte #xxxx0', 'write')], 'Kopiert n Bytes. Bei ungerader Anzahl wird nur das Low-Byte des letzten Registers geschrieben. Alle betroffenen Folgeadressen gehören zum Block.', 33, { steps: 2, defaults: ['M100', '5', 'M110'] });
define('CMP', 'Vergleich', [s1, s2], 'Vergleicht S1 und S2 ohne Zielregister. Gleich: C=0/Z=1; größer: C=0/Z=0; kleiner: C=1/Z=0. Das Ergebnis wird über die Rechenflags ausgewertet.', 34, { steps: 2, flags: 'C, Z; E = 0', defaults: ['M100', '0'] });
define('MLTMR', 'Einschaltverzögerung · 1 ms', [current, preset], 'Wie TMR, mit 1-ms-Zeitbasis: Der Istwert zählt abwärts; bei 0 wird der Ausgang wahr. 100 entspricht 100 ms.', 35, { steps: 2, timeBaseMs: 1, defaults: ['M012', '100'] });
const STATEFUL = new Set(['TMR', 'MLTMR', 'CNT']);
const FLAGS = { '#51400': 'Carry · Übertrag', '#51401': 'Zero · Null', '#51402': 'Error · Rechenfehler' };
const powerOn = 'Einschaltverhalten hängt von S2C488 ab: 0 lädt alle Sollwerte; 1 hält CNT; 2 hält TMR/MLTMR; 3 hält beide. Aktuelle Parameterwerte sind offline nicht bekannt (15.4).';
function instructionHelp(item) {
  const spec = instructions[item.op];
  if (!spec) return '';
  return [spec.description, spec.flags ? `Rechenflags: ${spec.flags}. C = #51400, Z = #51401, E = #51402. Flags gelten in Ausführungsreihenfolge und werden zu Scanbeginn gelöscht (12.3).` : '', STATEFUL.has(item.op) ? powerOn : ''].filter(Boolean).join(' ');
}
function blockRows(item) {
  const { op, args } = item;
  const spec = instructions[op];
  if (STATEFUL.has(op)) return { above: [{ label: 'S', value: args[1] }], below: [{ label: 'D', value: args[0] }] };
  if (op === 'PLS' || op === 'PLF') return { above: [], below: [{ label: 'D', value: args[0] }] };
  if (op === 'CMP') return { above: [{ label: 'S1', value: args[0] }], below: [{ label: 'S2', value: args[1] }] };
  const above = [], below = [];
  spec?.operands.forEach((param, i) => (param.access === 'write' ? below : above).push({ label: param.key, value: args[i] }));
  return { above, below };
}
function normalizeAddress(value) {
  return /^M\d{1,3}$/.test(value) ? 'M' + value.slice(1).padStart(3, '0') : value;
}
function addressSpan(address, bytes) {
  if (/^M\d{1,3}$/.test(address)) return Array.from({ length: Math.ceil((bytes || 2) / 2) }, (_, i) => 'M' + String(Number(address.slice(1)) + i).padStart(3, '0'));
  if (!/^W?#\d{4}[0-7]$/.test(address)) return [];
  const base = Number(address.replace(/^W?#/, ''));
  if (!bytes && !address.startsWith('W')) return [address];
  return Array.from({ length: (bytes || 2) * 8 }, (_, i) => '#' + String(base + Math.floor(i / 8) * 10 + i % 8).padStart(5, '0'));
}
function accesses(item) {
  const spec = instructions[item.op];
  if (!spec) return [];
  const result = [];
  spec.operands.forEach((param, i) => {
    const address = item.args[i];
    if (!/^(?:M\d|W?#)/.test(address || '')) return;
    let bytes;
    if (item.op === 'BMOV') bytes = Number(item.args[1]);
    else if (item.op === 'MUL' && i === 2) bytes = 4;
    else if (/^W?#/.test(address) && !['STR', 'STR-NOT', 'AND', 'AND-NOT', 'OR', 'OR-NOT', 'OUT', 'PLS', 'PLF'].includes(item.op)) bytes = address.startsWith('W') ? 2 : 1;
    for (const value of addressSpan(address, bytes)) result.push({ address: value, access: param.access, implicit: normalizeAddress(address) !== value, operand: i });
  });
  if (spec.flags) for (const address of Object.keys(FLAGS)) result.push({ address, access: 'write', implicit: true, flag: true });
  return result;
}
// These ranges describe this manual's micro profile, not every controller option.
const ranges = [
  [10, 5127, 'GP-Eingang · Eingang für INFORM-Jobs', true, '2'],
  [10010, 15127, 'GP-Ausgang · Ausgang aus INFORM-Jobs', false, '2'],
  [20010, 21287, 'Externer Eingang', false, '2'],
  [27010, 29567, 'Netzwerkeingang · optionale Zuordnung', false, '8'],
  [30010, 31287, 'Externer Ausgang', true, '2'],
  [37010, 39567, 'Netzwerkausgang · optionale Zuordnung', true, '8'],
  [40010, 42567, 'Spezifischer Eingang · Steuerbefehl an den Roboter', true, '4'],
  [50010, 55127, 'Spezifischer Ausgang · Roboterstatus', false, '4'],
  [60010, 60647, 'Interface-Panel-Eingang', false, '9'],
  [70010, 79997, 'Hilfsrelais · interne Logik', true, '5'],
  [80010, 85127, 'Interner Steuerungsstatus', false, '6'],
  [87010, 87207, 'Pseudo-Eingang · Parametereinstellung', false, '7']
];
// Chapter 2.1.1: a channel has eight relays; digits 8 and 9 are unused.
// Chapter 13.2 (PDF p. 171): OUT#0002 is logical relay #10011.
// Chapters 4.1/4.4 also list SIN#/SOUT#. No physical routing is inferred.
function sequentialIO(address) {
  if (!/^#[0145]\d{3}[0-7]$/.test(address)) return undefined;
  const channel = Number(address.slice(2, 5)), bit = Number(address.at(-1));
  const block = address[1], maxChannel = block === '4' ? 256 : 512;
  if (channel < 1 || channel > maxChannel) return undefined;
  const number = (channel - 1) * 8 + bit + 1;
  return ({ 0: 'IN#', 1: 'OUT#', 4: 'SIN#', 5: 'SOUT#' })[block] + String(number).padStart(block === '4' || block === '5' ? 3 : 4, '0');
}
function signalName(address, signals = {}) {
  return signals[address]?.title?.trim() || addressInfo(address)?.name || sequentialIO(address) || '';
}
function addressInfo(address) {
  address = normalizeAddress(address);
  if (/^M\d{3}$/.test(address)) {
    const n = Number(address.slice(1));
    const category = n < 560 ? 'GP-Register' : n < 600 ? 'Analogausgang' : n < 640 ? 'Analogeingang' : 'Systemregister';
    let persistence = n < 560 ? `Einschalten: S4C${835 + Math.floor(n / 16)} Bit ${n % 16} (0 halten, 1 löschen); TMR/CNT/MLTMR zusätzlich S2C488.` : 'Zuordnung und Funktion sind controllerabhängig.';
    return { category, width: 16, writable: n < 600, detail: '16 Bit · 0–65535. ' + persistence, section: '11, 15.4' };
  }
  if (!/^W?#\d{4}[0-7]$/.test(address)) return undefined;
  const n = Number(address.replace(/^W?#/, '')), range = ranges.find(([min, max]) => n >= min && n <= max);
  if (!range) return { category: 'Außerhalb der dokumentierten micro-Bereiche', detail: 'Die LST wird unverändert gelesen. Adressbereich anhand des konkreten Controllers prüfen.', section: '2' };
  const jobAddress = sequentialIO(address);
  let detail = `Bereich #${String(range[0]).padStart(5, '0')}–#${range[1]}. Kanal mit 8 Bits; W# umfasst zwei aufeinanderfolgende Kanäle.`;
  if (jobAddress) detail += ` Sequenzielle I/O-Nummer: ${jobAddress} (4, 13.2). Die physische Zuordnung erfolgt durch die Ladder-Logik (3).`;
  if (n >= 10010 && n <= 15127) detail += ' Einschalten: S2C235; Moduswechsel: S4C064–079 / S4C1164–1179.';
  if (n >= 60010 && n <= 60647) detail += ' Einschalten: S4C569–572 (0 halten, 1 löschen).';
  if (n >= 70010 && n <= 79997) detail += ' Einschalten: S4C080–095 (0 löschen, 1 halten).';
  if (FLAGS[address]) detail += ' Wird von Rechenanweisungen beeinflusst und zu Scanbeginn gelöscht (12.3).';
  const documented = !address.startsWith('W') && documentedSignals.get(address);
  if (documented) detail += ` Handbuch${documented.addresses.length > 1 ? '-Signalgruppe' : 'bezeichnung'}: ${documented.name}. Zuordnung abhängig von Anwendung, Softwarestand und Optionen.`;
  return { category: FLAGS[address] || range[2], writable: range[3], width: address.startsWith('W') ? 16 : undefined, detail, name: FLAGS[address] || documented?.name, jobAddress, page: documented?.page, section: range[4] };
}
module.exports = { MANUAL, instructions, STATEFUL, FLAGS, instructionHelp, blockRows, accesses, normalizeAddress, sequentialIO, signalName, addressInfo };
