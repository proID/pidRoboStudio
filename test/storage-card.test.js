'use strict';

const assert = require('node:assert/strict');
const {
  analyzeStorageCard,
  createExportManifest,
  createOperationReport,
  prepareStorageCardExport,
  sha256
} = require('../src/storage-card');

const utf8 = text => Buffer.from(text, 'utf8');
const files = [
  { relativePath: 'jobs/ONE.JBI', bytes: utf8('/JOB\r\n//NAME SHARED\r\n//INST\r\nNOP\r\nEND\r\n') },
  { relativePath: 'jobs/TWO.JBI', bytes: utf8('/JOB\r\n//NAME SHARED\r\n//INST\r\nNOP\r\nEND\r\n') },
  { relativePath: 'VARNAME.DAT', bytes: utf8('//VARNAME\r\n///B\r\n0001 1,0,Start\r\n\r\n') },
  { relativePath: 'IONAME.DAT', bytes: utf8('/IONAME\r\n//IN\r\nStartButton,,,\r\n//OUT\r\n,,,,\r\n') },
  { relativePath: 'EXIONAME.DAT', bytes: utf8('/EXIONAME\r\n//EXIN\r\n,,,,\r\n//EXOUT\r\n,,,,\r\n') },
  { relativePath: 'TMNAME.DAT', bytes: utf8('//TMNAME\r\n///TM\r\n,\r\nCycleTimer,\r\n///TF\r\n,\r\n') },
  { relativePath: 'IOMNAME.DAT', bytes: utf8('/IOMMAME\r\n//NAME\r\nReserve\r\nTorque\r\n') },
  { relativePath: 'FLNAME.DAT', bytes: utf8('//FLNAME\r\n\r\nCycleActive\r\n') }
];

const analysis = analyzeStorageCard(files);
assert.equal(analysis.complete, true);
assert.equal(analysis.nameFiles.length, 6);
assert.deepEqual(analysis.duplicateJobs, [{ name: 'SHARED', paths: ['jobs/ONE.JBI', 'jobs/TWO.JBI'] }]);
assert.equal(analysis.missingNameFiles.length, 0);
assert.equal(analysis.inventory[0].sha256, sha256(files[0].bytes));

const imported = { globals: {}, signals: {}, jobs: {} };
const { importParsedFiles } = require('../src/name-file-import');
importParsedFiles(imported, analysis.nameFiles.map(file => file.parsed), { overwrite: true });
assert.equal(imported.globals.B0001.name, 'Start');
assert.equal(imported.globals.TM001.name, 'CycleTimer');
assert.equal(imported.signals['MREG#(1)'].name, 'Torque');

const prepared = prepareStorageCardExport(analysis, imported);
assert.equal(prepared.files.length, 6);
assert.ok(prepared.files.every(file => file.validation.ok));
assert.deepEqual(prepared.files.map(file => file.bytes), analysis.nameFiles.map(file => file.bytes));

const manifest = createExportManifest(prepared);
assert.equal(manifest.files.length, 6);
assert.ok(manifest.files.every(file => file.sourceSha256 === file.outputSha256));
const report = createOperationReport('import', analysis, { imported: 4 });
assert.equal(report.operation, 'import');
assert.equal(report.completeBackup, true);

const incomplete = analyzeStorageCard(files.filter(file => file.relativePath !== 'FLNAME.DAT'));
assert.equal(incomplete.complete, false);
assert.deepEqual(incomplete.missingNameFiles, ['FLNAME.DAT']);

const duplicateDat = analyzeStorageCard([...files, { relativePath: 'copy/VARNAME.DAT', bytes: files[2].bytes }]);
assert.equal(duplicateDat.complete, false);
assert.equal(duplicateDat.duplicateNameFiles[0].fileName, 'VARNAME.DAT');

console.log('storage-card tests passed');
