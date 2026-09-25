'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { localFiles, inside } = require('./studio-project');
const { decodeVarname } = require('./varname-import');
const { parseJob } = require('./studio-analysis');
const { importParsedFiles, parseNameFile } = require('./name-file-import');

const help = [
  { title: 'WAIT und Handshakes', text: 'WAIT wartet auf die programmierte Bedingung. Die Watchliste zeigt beobachtete Operanden mit Zeitstempel. Dynamische Adressen benötigen Laufzeitkontext; fehlende oder veraltete Werte sind unbekannt.', source: 'https://knowledge.motoman.com/hc/en-us/articles/33634309555730-Programming-Languages-Developer-Tools' },
  { title: 'MOVJ / MOVL / MOVC / MOVS', text: 'MOVJ bewegt gelenkbezogen; MOVL beschreibt eine lineare Bewegung. Gespeicherte Zielpunkte allein beschreiben weder die tatsächliche MOVJ-Kurve noch eine vollständige MOVC/MOVS-Interpolation. Tool, Frame und Laufzeitzweige berücksichtigen.', source: 'https://knowledge.motoman.com/hc/en-us/articles/33634309555730-Programming-Languages-Developer-Tools' },
  { title: 'CALL / JUMP und Abhängigkeiten', text: 'Statische JOB-Ziele lassen sich rekursiv in den Transfer aufnehmen. Variablenbasierte Aufrufe bleiben ungeklärt. Vor der Übertragung fehlende Unterjobs und gleiche //NAME-Deklarationen prüfen.', source: 'pidRoboStudio · src/studio-analysis.js' },
  { title: 'Positionen, Tool und User Frame', text: 'RECTAN-Werte bleiben im deklarierten Koordinatensystem. PULSE-Werte werden ohne bestätigte Kinematik nicht in XYZ umgerechnet. Der Inspektor zeigt gespeicherte Momentaufnahmen und Verwendungen; Änderungen im Job können Laufzeitwerte verändern.', source: 'pidRoboStudio · Positionsinspektor' },
  { title: 'Drei-Wege-Vergleich', text: 'Der Basisstand ist ein gespeicherter Onlinevergleich. Hat nur eine Seite davon abweichende Bytes, ist die Änderungsrichtung eindeutig. Weichen beide Seiten voneinander und von der Basis ab, liegt ein Konflikt vor. Unbekannte Dateitypen werden nicht stillschweigend als semantisch gleich bewertet.', source: 'pidRoboStudio · src/studio-store.js' }
];

async function searchHelp(root, query) {
  const needle = String(query || '').trim().toLowerCase().slice(0, 100);
  const results = help.filter(item => !needle || `${item.title} ${item.text}`.toLowerCase().includes(needle));
  const directory = path.join(root, '.inform-help');
  const real = await fs.realpath(directory).catch(error => { if (error.code === 'ENOENT') return; throw error; });
  if (real && !inside(await fs.realpath(root), real)) throw new Error('Hilfedokumente außerhalb des Geräteordners.');
  const entries = await fs.readdir(directory, { withFileTypes: true }).catch(error => { if (error.code === 'ENOENT') return []; throw error; });
  for (const entry of entries.slice(0, 100)) {
    if (!entry.isFile() || !/\.(md|txt)$/i.test(entry.name)) continue;
    const file = path.join(directory, entry.name); if ((await fs.stat(file)).size > 1024 * 1024) continue;
    const text = await fs.readFile(file, 'utf8'); const lines = text.split(/\r?\n/);
    for (const [index, line] of lines.entries()) if ((!needle || line.toLowerCase().includes(needle)) && line.trim()) { results.push({ title: entry.name, text: line.slice(0, 500), source: `${entry.name}:${index + 1}` }); if (results.length >= 50) return results; }
  }
  return results;
}

function template(kind, name, { input = 1, output = 1 } = {}) {
  if (!/^[A-Z][A-Z0-9_-]{0,31}$/.test(name)) throw new Error('Jobname: 1–32 Großbuchstaben/Ziffern/_/-, beginnend mit Buchstabe.');
  if (!['blank', 'handshake'].includes(kind)) throw new Error('Unbekannte Vorlage.');
  if (![input, output].every(value => Number.isInteger(value) && value >= 1 && value <= 4096)) throw new Error('Signalnummern müssen zwischen 1 und 4096 liegen.');
  const body = kind === 'handshake' ? [`'Review I/O mapping before use`, `WAIT IN#(${input})=ON`, `DOUT OT#(${output}) ON`, `WAIT IN#(${input})=OFF`, `DOUT OT#(${output}) OFF`] : ["'Offline job template"];
  return ['/JOB', `//NAME ${name}`, '//POS', '///NPOS 0,0,0,0,0,0', '//INST', '///ATTR SC,RW', 'NOP', ...body, 'END', ''].join('\r\n');
}

async function importPreview(source) {
  const files = await localFiles(source); const jobs = [], names = [], duplicates = [], ids = new Set();
  for (const [name, file] of files) {
    const text = decodeVarname(await fs.readFile(file)).text;
    if (name.endsWith('.JBI')) { const job = parseJob(text, name); if (ids.has(job.name)) duplicates.push(job.name); ids.add(job.name); jobs.push({ name, job: job.name, positions: job.positions.length }); }
    if (/^(VAR|IO|EXIO|TM|IOM|FL)NAME\.DAT$/.test(name)) names.push(parseNameFile(name, text));
  }
  return { source, files: [...files.keys()], jobs, duplicates, names: importParsedFiles({}, names).data, warnings: names.flatMap(item => item.warnings || []) };
}

async function simulationBundle(root, destination) {
  const files = await localFiles(root);
  await fs.mkdir(destination);
  const crypto = require('node:crypto'), manifest = { format: 'pidRoboStudio-simulation-input', version: 1, created: new Date().toISOString(), files: [], note: 'Dateiübergabe zur manuellen Einrichtung im Hersteller-Simulator. Kein virtueller Controller, keine getestete automatische MotoSim-API.' };
  for (const [name, file] of files) { const bytes = await fs.readFile(file); await fs.writeFile(path.join(destination, name), bytes, { flag: 'wx' }); manifest.files.push({ name, sha256: crypto.createHash('sha256').update(bytes).digest('hex') }); }
  await fs.writeFile(path.join(destination, 'manifest.json'), JSON.stringify(manifest, null, 2));
  await fs.writeFile(path.join(destination, 'README.txt'), manifest.note + '\nControllerstand, Roboter-/Tool-/Frame-/Lastdaten im Simulator abgleichen. HSES-Dateien sind kein vollständiges CMOS-Backup.\n');
  return manifest;
}
module.exports = { searchHelp, template, importPreview, simulationBundle };
