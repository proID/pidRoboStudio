'use strict';

const crypto = require('node:crypto');
const path = require('node:path');
const { decodeNameFile, parseNameFile } = require('./name-file-import');
const { REQUIRED_FILES, SUPPORTED_FILES, encodeNameFile, exportNameFile, mappingLookups } = require('./name-file-export');

const SUPPORTED_SET = new Set(SUPPORTED_FILES);

function sha256(bytes) {
  return crypto.createHash('sha256').update(Buffer.from(bytes)).digest('hex');
}

function normalizedPath(value) {
  return String(value || '').replace(/\\/g, '/').replace(/^\.\//, '');
}

function jobName(text, relativePath) {
  const declared = /^\/\/NAME\s+([^\s\r\n]+)/im.exec(text)?.[1];
  return (declared || path.basename(relativePath, path.extname(relativePath))).trim().toUpperCase();
}

function analyzeStorageCard(files) {
  const inventory = [];
  const nameFileGroups = new Map(SUPPORTED_FILES.map(fileName => [fileName, []]));
  const jobsByName = new Map();
  const warnings = [];

  for (const input of files) {
    const relativePath = normalizedPath(input.relativePath);
    const fileName = path.basename(relativePath).toUpperCase();
    const bytes = Buffer.from(input.bytes);
    const item = { relativePath, fileName, size: bytes.length, sha256: sha256(bytes) };
    inventory.push(item);
    if (SUPPORTED_SET.has(fileName)) nameFileGroups.get(fileName).push({ ...input, relativePath, bytes, item });
    if (path.extname(fileName).toUpperCase() === '.JBI') {
      const decoded = decodeNameFile(bytes);
      const name = jobName(decoded.text, relativePath);
      const jobs = jobsByName.get(name) || [];
      jobs.push({ relativePath, name, encoding: decoded.encoding, sha256: item.sha256 });
      jobsByName.set(name, jobs);
    }
  }

  const missingNameFiles = REQUIRED_FILES.filter(fileName => nameFileGroups.get(fileName).length === 0);
  const duplicateNameFiles = [...nameFileGroups]
    .filter(([, matches]) => matches.length > 1)
    .map(([fileName, matches]) => ({ fileName, paths: matches.map(match => match.relativePath) }));
  const duplicateJobs = [...jobsByName]
    .filter(([, jobs]) => jobs.length > 1)
    .map(([name, jobs]) => ({ name, paths: jobs.map(job => job.relativePath) }));

  if (missingNameFiles.length) warnings.push(`Unvollständiges Backup: ${missingNameFiles.join(', ')} fehlt/fehlen.`);
  for (const duplicate of duplicateNameFiles) warnings.push(`${duplicate.fileName} ist mehrfach vorhanden: ${duplicate.paths.join(', ')}.`);
  for (const duplicate of duplicateJobs) warnings.push(`Job ${duplicate.name} ist mehrfach vorhanden: ${duplicate.paths.join(', ')}.`);

  const nameFiles = [];
  for (const [fileName, matches] of nameFileGroups) {
    if (matches.length !== 1) continue;
    const match = matches[0];
    try {
      const decoded = decodeNameFile(match.bytes);
      const parsed = parseNameFile(fileName, decoded.text);
      nameFiles.push({
        fileName,
        relativePath: match.relativePath,
        bytes: match.bytes,
        encoding: decoded.encoding,
        text: decoded.text,
        parsed,
        sha256: match.item.sha256
      });
      warnings.push(...parsed.warnings.map(message => `${fileName}: ${message}`));
    } catch (error) {
      warnings.push(`${fileName} konnte nicht gelesen werden: ${error.message}`);
    }
  }

  return {
    inventory,
    nameFiles,
    jobs: [...jobsByName.values()].flat(),
    missingNameFiles,
    duplicateNameFiles,
    duplicateJobs,
    warnings,
    complete: missingNameFiles.length === 0 && duplicateNameFiles.length === 0 && nameFiles.length === [...nameFileGroups.values()].filter(matches => matches.length === 1).length
  };
}

function entryMap(parsed) {
  return new Map(parsed.entries.map(entry => [entry.canonical, entry.name]));
}

function expectedName(entry, lookups) {
  return entry.kind === 'signal' ? lookups.signals.get(entry.canonical) : lookups.globals.get(entry.canonical);
}

function verifyRoundTrip(fileName, sourceText, exportedText, data, encodedBytes, encoding) {
  const source = parseNameFile(fileName, sourceText);
  const exported = parseNameFile(fileName, exportedText);
  const exportedEntries = entryMap(exported);
  const lookups = mappingLookups(data);
  const errors = [];
  for (const entry of source.entries) {
    const expected = expectedName(entry, lookups) ?? entry.name;
    if (exportedEntries.get(entry.canonical) !== expected) errors.push(`${entry.sourceVariable}: erwartet „${expected}“.`);
  }
  const sourceLines = sourceText.split(/\r?\n/).length;
  const exportedLines = exportedText.split(/\r?\n/).length;
  if (sourceLines !== exportedLines) errors.push(`Zeilenzahl änderte sich von ${sourceLines} auf ${exportedLines}.`);
  const decoded = decodeNameFile(encodedBytes);
  if (decoded.encoding !== encoding || decoded.text !== exportedText) errors.push('Kodierter Export lässt sich nicht verlustfrei zurücklesen.');
  return { ok: errors.length === 0, errors, namedSlots: source.entries.length };
}

function prepareStorageCardExport(analysis, data) {
  const files = [];
  const warnings = [...analysis.warnings];
  for (const source of analysis.nameFiles) {
    const exported = exportNameFile(source.fileName, source.text, data);
    const bytes = encodeNameFile(exported.text, source.encoding);
    const validation = verifyRoundTrip(source.fileName, source.text, exported.text, data, bytes, source.encoding);
    warnings.push(...exported.warnings.map(message => `${source.fileName}: ${message}`));
    if (!validation.ok) throw new Error(`${source.fileName}: Roundtrip-Prüfung fehlgeschlagen: ${validation.errors.join(' ')}`);
    files.push({
      fileName: source.fileName,
      relativePath: source.relativePath,
      bytes,
      encoding: source.encoding,
      changed: exported.changed,
      sourceSha256: source.sha256,
      outputSha256: sha256(bytes),
      validation
    });
  }
  return { files, warnings };
}

function createOperationReport(kind, analysis, details = {}) {
  return {
    format: 'yaskawa-inform-storage-card-operation',
    formatVersion: 1,
    operation: kind,
    createdAt: new Date().toISOString(),
    completeBackup: analysis.complete,
    inventory: analysis.inventory,
    supportedNameFiles: analysis.nameFiles.map(file => ({
      fileName: file.fileName,
      relativePath: file.relativePath,
      encoding: file.encoding,
      namedEntries: file.parsed.entries.length,
      sha256: file.sha256
    })),
    missingNameFiles: analysis.missingNameFiles,
    duplicateNameFiles: analysis.duplicateNameFiles,
    duplicateJobs: analysis.duplicateJobs,
    warnings: analysis.warnings,
    ...details
  };
}

function createExportManifest(prepared) {
  return {
    format: 'yaskawa-inform-name-file-export',
    formatVersion: 1,
    createdAt: new Date().toISOString(),
    hashAlgorithm: 'sha256',
    files: prepared.files.map(file => ({
      fileName: file.fileName,
      sourceRelativePath: file.relativePath,
      encoding: file.encoding,
      changes: file.changed,
      namedSlotsVerified: file.validation.namedSlots,
      sourceSha256: file.sourceSha256,
      outputSha256: file.outputSha256
    }))
  };
}

module.exports = {
  analyzeStorageCard,
  createExportManifest,
  createOperationReport,
  jobName,
  prepareStorageCardExport,
  sha256,
  verifyRoundTrip
};
