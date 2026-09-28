'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { localFiles, inside, validateProject, PROJECT_FILE } = require('./studio-project');
const { withDeviceLock, nameFileFor } = require('./name-sync');
const { decodeNameFile, parseNameFile } = require('./name-file-import');
const { encodeNameFile, exportNameFile } = require('./name-file-export');
const { canonicalVariable, canonicalSignal, standardVariableSpelling, maskStringsAndComment } = require('./symbol-map');
const { profileFor } = require('./controller-diagnostics');
const plans = new WeakMap();
const hash = bytes => bytes === undefined ? null : crypto.createHash('sha256').update(bytes).digest('hex');
const canonical = key => key.includes('#') ? canonicalSignal(key) : canonicalVariable(key);

function address(value, profile) {
  const text = String(value || '').trim().toUpperCase();
  const match = /^(B|I|D|R|S|P|BP|EX|TM|TF|FL)(\d+)$/.exec(text) || /^(IN|OT|EXIN|EXOUT|MREG|IOM)#\((\d+)\)$/.exec(text);
  if (!match) throw new Error('Direkte globale Adresse eingeben, z. B. B010 oder OT#(12). Lokale, System- und indirekte Adressen sind nicht roboterweit umverdrahtbar.');
  const family = match[1] === 'IOM' ? 'MREG' : match[1], number = Number(match[2]);
  const signal = text.includes('#'), minimum = signal && family !== 'MREG' ? 1 : 0;
  const limits = profileFor(profile);
  const maximum = ['P', 'BP', 'EX'].includes(family) ? limits.positionMax : ['TM', 'TF'].includes(family) ? limits.timerMax : family === 'MREG' ? limits.mregWriteMax : ['IN', 'OT'].includes(family) ? 4096 : 65535;
  if (!Number.isInteger(number) || number < minimum || number > maximum) throw new Error(`${family}: Adresse muss zwischen ${minimum} und ${maximum} liegen.`);
  const key = signal ? `${family}#(${number})` : family + number;
  return { key, family, number, signal, spelling: signal ? key : standardVariableSpelling(key) };
}
function pair(from, to, profile) {
  from = address(from, profile); to = address(to, profile);
  if (from.family !== to.family) throw new Error('Quell- und Zieladresse müssen denselben Typ haben (z. B. B → B oder OT → OT).');
  if (from.key === to.key) throw new Error('Quell- und Zieladresse sind identisch.');
  return { from, to };
}
function targetAddress(source, value, profile) {
  const from = address(source, profile), input = String(value ?? '').trim();
  const target = /^\d+$/.test(input) ? (from.signal ? from.family + '#(' + input + ')' : from.family + input) : input;
  return pair(source, target, profile).to.spelling;
}
function decode(bytes, file) {
  const decoded = decodeNameFile(bytes);
  const encoded = encode(decoded.text, decoded, bytes);
  if (!bytes.equals(encoded)) throw new Error(`${path.basename(file)}: Codierung nicht verlustfrei lesbar.`);
  return decoded;
}
function encode(text, decoded, original) {
  const bytes = encodeNameFile(text, decoded.encoding);
  return decoded.encoding === 'utf-8' && original.subarray(0, 3).equals(Buffer.from([239, 187, 191])) ? Buffer.concat([Buffer.from([239, 187, 191]), bytes]) : bytes;
}
function rewriteJob(text, from, to) {
  if (!/^\/\/INST\s*$/m.test(text)) throw new Error('Job ohne //INST-Abschnitt kann nicht vollständig geprüft werden.');
  let instructions = false, count = 0, targetCount = 0;
  const warnings = [];
  const lines = text.split(/(?<=\n)/);
  const result = lines.map((line, index) => {
    if (/^\/\/INST\s*$/.test(line)) { instructions = true; return line; }
    if (!instructions || /^\s*(?:\/|\*)/.test(line)) return line;
    let code = maskStringsAndComment(line);
    // Job identifiers and label references can themselves look like addresses.
    code = code.replace(/\bJOB:[A-Za-z0-9_$-]+|\b(?:JUMP|CALL)\s+\*[A-Za-z0-9_$-]+/gi, value => ' '.repeat(value.length));
    const family = from.family;
    const indirect = from.signal ? new RegExp(`\\b${family === 'MREG' ? '(?:MREG|IOM)' : family}#\\(\\s*[^\\d\\s]`, 'i') : new RegExp(`(?<![A-Za-z0-9_$])${family}\\[`, 'i');
    if (indirect.test(code)) warnings.push(`Zeile ${index + 1}: indirekter Zugriff auf ${family}; Zieladresse zur Laufzeit manuell prüfen.`);
    if (from.signal && ['IN', 'OT'].includes(family) && new RegExp(`\\b${family === 'IN' ? 'IG' : 'OG'}(?:H|U)?#\\(`, 'i').test(code)) warnings.push(`Zeile ${index + 1}: gruppierter I/O-Zugriff kann die alte oder neue Bitadresse enthalten; unverändert prüfen.`);
    const pattern = from.signal ? /(?<![A-Za-z0-9_$])(?:EXIN|EXOUT|IN|OT|MREG|IOM)#\(\d+\)(?![A-Za-z0-9_$])/gi : /(?<![A-Za-z0-9_$])(?:BP|EX|TM|TF|FL|B|I|D|R|S|P)\d+(?![A-Za-z0-9_$])/gi;
    const matches = [...code.matchAll(pattern)];
    if (/^\s*CLEAR\b/i.test(code) && matches.some(match => canonical(match[0]).replace(/\d+$/, '') === from.family)) {
      if (matches.some(match => canonical(match[0]) === from.key)) throw new Error('Zeile ' + (index + 1) + ': CLEAR verwendet die Quelladresse als Bereich. Bereichsoperation vor dem Umverdrahten manuell auflösen.');
      warnings.push('Zeile ' + (index + 1) + ': CLEAR-Bereich kann Quell- oder Zieladresse enthalten; Bereich manuell prüfen.');
    }
    let output = line;
    for (const match of matches.reverse()) {
      const key = canonical(match[0]);
      if (key === to.key) targetCount++;
      if (key !== from.key) continue;
      count++;
      output = output.slice(0, match.index) + to.spelling + output.slice(match.index + match[0].length);
    }
    return output;
  }).join('');
  return { text: result, count, targetCount, warnings };
}
const aliasName = value => typeof value === 'string' ? value : value?.name || '';
function moveMap(data, from, to, options = {}, conflicts = []) {
  let count = 0;
  const object = (value, label) => { if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Ungültige Namenszuordnung: ' + label); return value; };
  object(data, '.inform-symbols.json');
  const move = (entries, scope) => {
    if (!entries) return;
    object(entries, 'Adressen');
    const source = Object.keys(entries).filter(key => canonical(key) === from.key);
    const targets = Object.keys(entries).filter(key => canonical(key) === to.key);
    if (targets.length && !options.allowNameOverwrite) throw new Error(to.spelling + ': Zieladresse hat bereits einen Anzeigenamen.');
    for (const key of targets) {
      conflicts.push({ scope, oldName: aliasName(entries[key]), newName: source.length ? aliasName(entries[source[0]]) : '', address: to.spelling });
      delete entries[key]; count++;
    }
    if (source.length > 1) throw new Error(from.spelling + ': mehrdeutige Anzeigenamen.');
    if (source.length) { const value = entries[source[0]]; delete entries[source[0]]; entries[to.spelling] = value; count++; }
  };
  move(data[from.signal ? 'signals' : 'globals'], 'Roboterweiter Anzeigename');
  if (!from.signal && data.jobs) for (const [job, entries] of Object.entries(object(data.jobs, 'jobs'))) move(entries, 'Job ' + job);
  return count;
}
function moveNames(filename, text, from, to, fallback, options = {}, conflicts = []) {
  const parsed = parseNameFile(filename, text);
  if (parsed.warnings.length) throw new Error(filename + ': ' + parsed.warnings.join(' '));
  const source = parsed.entries.find(entry => entry.canonical === from.key);
  const target = parsed.entries.find(entry => entry.canonical === to.key);
  if (target && !options.allowNameOverwrite) throw new Error(to.spelling + ': Zieladresse hat bereits einen Namen in ' + filename + '.');
  if (target) conflicts.push({ scope: filename, oldName: target.name, newName: source?.name || fallback || '', address: to.spelling });
  const field = from.signal ? 'signals' : 'globals';
  // Probe both slots against the actual controller template, including empty slots.
  for (const key of [from.key, to.key]) {
    const probe = exportNameFile(filename, text, { [field]: { [key]: '__REWIRE_SLOT__' } });
    if (probe.warnings.length || !parseNameFile(filename, probe.text).entries.some(entry => entry.canonical === key && entry.name === '__REWIRE_SLOT__')) throw new Error(filename + ': Namensplatz fehlt für ' + key + '. Vollständige Controllerdatei laden.');
  }
  const name = source?.name || fallback || '';
  if (!name && !target) return { text, count: 0 };
  if (source?.name && fallback && source.name !== fallback) throw new Error(from.spelling + ': Anzeigename und Controllername widersprechen sich. Zuerst Namen synchronisieren.');
  const output = exportNameFile(filename, text, { [field]: { [from.key]: '', [to.key]: name } }, { allowEmptyNames: true });
  const verified = parseNameFile(filename, output.text);
  if (output.warnings.length || verified.warnings.length || verified.entries.some(entry => entry.canonical === from.key) || (verified.entries.find(entry => entry.canonical === to.key)?.name || '') !== name) throw new Error(filename + ': Namensverschiebung konnte nicht verifiziert werden.');
  for (const entry of parsed.entries.filter(entry => entry.canonical !== from.key && entry.canonical !== to.key)) if (verified.entries.find(item => item.canonical === entry.canonical)?.name !== entry.name) throw new Error(filename + ': Unbeteiligter Name würde verändert.');
  return { text: output.text, count: 1 };
}
async function read(file, root, dirty) {
  if (dirty?.(file)) throw new Error(path.basename(file) + ': ungespeicherte Änderungen. Zuerst speichern.');
  try {
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 16 * 1024 * 1024 || !inside(root, await fs.realpath(file))) throw new Error('Ungültige Projektdatei: ' + file);
    return await fs.readFile(file);
  } catch (error) { if (error.code === 'ENOENT') return undefined; throw error; }
}
async function inventory(root) {
  // Do not silently omit linked jobs from a robot-wide refactor.
  const { EXCLUDED } = require('./studio-project');
  async function check(directory) {
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
      if (EXCLUDED.has(entry.name.toLowerCase())) continue;
      if (entry.isSymbolicLink()) throw new Error('Verknüpfung im Geräteordner verhindert vollständige Prüfung: ' + entry.name);
      if (entry.isDirectory()) await check(path.join(directory, entry.name));
    }
  }
  await check(root);
  return localFiles(root);
}
async function prepareRewire(root, source, target, options = {}) {
  return withDeviceLock(root, async root => {
    const { from, to } = pair(source, target, options.profile);
    const files = await inventory(root), original = new Map(), changes = [], warnings = [], nameConflicts = [], targetUsages = [];
    const take = async (file, boundary = root) => { const bytes = await read(file, boundary, options.dirty); original.set(file, { bytes, boundary }); return bytes; };
    const change = (file, before, bytes, count, kind) => { if (hash(before) !== hash(bytes)) changes.push({ file, before, bytes, count, kind }); };
    const mapFile = path.join(root, '.inform-symbols.json'), mapBefore = await take(mapFile);
    const mapDecoded = mapBefore ? decode(mapBefore, mapFile) : undefined;
    const map = mapBefore ? JSON.parse(mapDecoded.text) : { globals: {}, signals: {}, jobs: {} };
    const aliases = map[from.signal ? 'signals' : 'globals'];
    const sourceAlias = aliases && Object.entries(aliases).find(([key]) => canonical(key) === from.key)?.[1];
    const fallback = typeof sourceAlias === 'string' ? sourceAlias : sourceAlias?.name;
    const sourceScopes = [map[from.signal ? 'signals' : 'globals'], ...(!from.signal && map.jobs && typeof map.jobs === 'object' ? Object.values(map.jobs) : [])];
    const hadSourceAlias = sourceScopes.some(scope => scope && Object.keys(scope).some(key => canonical(key) === from.key));
    let hadControllerName = false;
    const mapCount = moveMap(map, from, to, options, nameConflicts);
    const filename = nameFileFor(from.key), namesPath = files.get(filename);
    if (!namesPath) throw new Error(filename + ' fehlt. Vor dem roboterweiten Umverdrahten die Namensdatei dieses Roboters laden.');
    let references = 0, names = mapCount;
    for (const [name, file] of files) {
      options.signal?.throwIfAborted();
      const before = await take(file);
      if (!before) throw new Error(name + ': Datei während der Prüfung verschwunden.');
      if (name.endsWith('.JBI')) {
        const decoded = decode(before, file);
        let result;
        try { result = rewriteJob(decoded.text, from, to); } catch (error) { throw new Error(name + ': ' + error.message); }
        if (result.targetCount) {
          if (!options.allowUsedTarget) throw new Error(to.spelling + ': Zieladresse wird bereits in ' + name + ' verwendet.');
          targetUsages.push({ file: name, count: result.targetCount });
        }
        references += result.count;
        warnings.push(...result.warnings.map(warning => name + ': ' + warning));
        change(file, before, encode(result.text, decoded, before), result.count, 'Job');
      } else if (name === filename) {
        const decoded = decode(before, file), result = moveNames(filename, decoded.text, from, to, fallback, options, nameConflicts);
        const controllerSource = parseNameFile(filename, decoded.text).entries.find(entry => entry.canonical === from.key);
        hadControllerName = !!controllerSource;
        if (!fallback && controllerSource && nameConflicts.some(c => c.scope === 'Roboterweiter Anzeigename')) {
          const field = from.signal ? 'signals' : 'globals';
          map[field][to.spelling] = { ...map[field][to.spelling], name: controllerSource.name };
          for (const conflict of nameConflicts.filter(c => c.scope === 'Roboterweiter Anzeigename')) conflict.newName = controllerSource.name;
        }
        names += result.count;
        change(file, before, encode(result.text, decoded, before), result.count, 'Controllername');
      }
    }
    if (mapCount) {
      const eol = mapDecoded.text.includes('\r\n') ? '\r\n' : '\n';
      change(mapFile, mapBefore, encode(JSON.stringify(map, null, 2).replace(/\n/g, eol) + eol, mapDecoded, mapBefore), mapCount, 'Anzeigenamen');
    }
    if (options.projectRoot && options.deviceId) {
      const projectRoot = await fs.realpath(options.projectRoot), file = path.join(projectRoot, PROJECT_FILE), before = await take(file, projectRoot);
      if (!before) throw new Error('Projektdatei fehlt.');
      const decoded = decode(before, file), data = JSON.parse(decoded.text), validated = validateProject(data);
      const device = validated.devices.find(device => device.id === options.deviceId);
      if (!device || await fs.realpath(path.resolve(projectRoot, device.folder)) !== root) throw new Error('Roboterzuordnung wurde geändert.');
      const raw = data.devices.find(device => device.id === options.deviceId);
      if (device.watches.some(key => canonical(key) === from.key)) {
        raw.watches = [...new Set(device.watches.map(key => canonical(key) === from.key ? to.key : key))];
        validateProject(data);
        change(file, before, encode(JSON.stringify(data, null, 2) + '\n', decoded, before), 1, 'Watchliste');
      }
    }
    if (!references && !hadSourceAlias && !hadControllerName) throw new Error(from.spelling + ': Keine Verwendungen oder Namen im Roboterprojekt gefunden.');
    const plan = { from: from.spelling, to: to.spelling, root, references, names, nameConflicts, targetUsages, warnings: [...new Set(warnings)], changes: changes.map(c => ({ path: c.file, name: path.relative(root, c.file), count: c.count, kind: c.kind, before: decode(c.before, c.file).text, after: decode(c.bytes, c.file).text })) };
    plans.set(plan, { root, files: [...files.entries()], original, changes, overwriteRequired: nameConflicts.length > 0, usedTargetRequired: targetUsages.length > 0 });
    return plan;
  });
}
async function applyRewire(plan, options = {}) {
  const saved = plans.get(plan);
  if (!saved) throw new Error('Vorschau ist abgelaufen. Umverdrahten neu starten.');
  if (saved.usedTargetRequired && options.useOccupiedTarget !== true) throw new Error('Verwendung der bereits belegten Zieladresse wurde nicht bestätigt.');
  if (saved.overwriteRequired && options.overwriteNames !== true) throw new Error('Überschreiben der Zielnamen wurde nicht bestätigt.');
  return withDeviceLock(saved.root, async root => {
    const verify = async () => {
      options.signal?.throwIfAborted(); options.checkCurrent?.();
      if (JSON.stringify([...(await inventory(root)).entries()]) !== JSON.stringify(saved.files)) throw new Error('Dateiliste seit der Vorschau geändert. Umverdrahten neu starten.');
      for (const [file, entry] of saved.original) if (hash(await read(file, entry.boundary, options.dirty)) !== hash(entry.bytes)) throw new Error(path.basename(file) + ': seit der Vorschau geändert. Umverdrahten neu starten.');
    };
    await verify();
    const parent = path.join(root, '.inform-reports');
    await fs.mkdir(parent, { recursive: true });
    if ((await fs.lstat(parent)).isSymbolicLink() || !inside(root, await fs.realpath(parent))) throw new Error('Ungültiger Sicherungsordner.');
    const backup = path.join(parent, 'rewire-' + Date.now() + '-' + crypto.randomBytes(4).toString('hex'));
    await fs.mkdir(backup);
    for (const [i, c] of saved.changes.entries()) await fs.writeFile(path.join(backup, String(i) + '-' + path.basename(c.file)), c.before, { flag: 'wx' });
    await fs.writeFile(path.join(backup, 'manifest.json'), JSON.stringify({ from: plan.from, to: plan.to, files: saved.changes.map((c, i) => ({ path: c.file, backup: String(i) + '-' + path.basename(c.file), beforeHash: hash(c.before), afterHash: hash(c.bytes) })) }, null, 2), { flag: 'wx' });
    await verify();
    const written = [];
    async function replace(file, bytes) {
      const temp = file + '.rewire-' + crypto.randomUUID() + '.tmp';
      await fs.writeFile(temp, bytes, { flag: 'wx' });
      try { await fs.rename(temp, file); } finally { await fs.unlink(temp).catch(() => {}); }
    }
    try {
      for (const c of saved.changes) {
        options.signal?.throwIfAborted(); options.checkCurrent?.();
        if (hash(await read(c.file, saved.original.get(c.file).boundary, options.dirty)) !== hash(c.before)) throw new Error(path.basename(c.file) + ': während der Übernahme geändert.');
        await replace(c.file, c.bytes); written.push(c);
      }
      if (JSON.stringify([...(await inventory(root)).entries()]) !== JSON.stringify(saved.files)) throw new Error('Dateiliste während der Übernahme geändert.');
      for (const [file, entry] of saved.original) {
        const expected = saved.changes.find(c => c.file === file)?.bytes || entry.bytes;
        if (hash(await read(file, entry.boundary, options.dirty)) !== hash(expected)) throw new Error('Rückleseprüfung fehlgeschlagen: ' + path.basename(file));
      }
      plans.delete(plan);
      return { backup, files: saved.changes.map(c => c.file), references: plan.references };
    } catch (error) {
      const failed = [];
      for (const c of written.reverse()) {
        try {
          if (hash(await read(c.file, saved.original.get(c.file).boundary, options.dirty)) !== hash(c.bytes)) throw new Error('extern geändert');
          await replace(c.file, c.before);
        } catch { failed.push(path.basename(c.file)); }
      }
      plans.delete(plan);
      throw new Error(error.message + (failed.length ? ' Nicht automatisch zurückgesetzt: ' + failed.join(', ') + '.' : ' Bereits geschriebene Dateien zurückgesetzt.') + ' Sicherung: ' + backup);
    }
  });
}
module.exports = { address, pair, targetAddress, rewriteJob, moveNames, prepareRewire, applyRewire };
