'use strict';

const assert = require('node:assert/strict');
const { encodeNameFile, exportNameFile } = require('../src/name-file-export');

const data = {
  globals: { B001: 'StartFlag', I002: { name: 'Counter' }, TM001: 'CycleTimer', FL001: 'CycleActive' },
  signals: { 'IN#(1)': 'StartButton', 'OT#(4)': 'ReadyLamp', 'MREG#(1)': 'TorqueS' }
};
const varname = ['//VARNAME', '///B', '0001 1,0,Old', '', '///I', '', ''].join('\r\n');
const varExport = exportNameFile('VARNAME.DAT', varname, data);
assert.ok(varExport.text.includes('0001 1,0,StartFlag'));
assert.ok(varExport.text.includes('0002 1,0,Counter'));
assert.equal(varExport.changed, 2);
assert.equal(varExport.text.split('\r\n').length, varname.split('\r\n').length);

const io = exportNameFile('IONAME.DAT', ['/IONAME', '//IN', 'Old,,,', '//OUT', ',,,'].join('\n'), data);
assert.ok(io.text.includes('StartButton,,,'));
assert.ok(io.text.includes(',,,ReadyLamp'));
const quotedIo = exportNameFile('IONAME.DAT', ['/IONAME', '//IN', 'Old,,,'].join('\n'), { signals: { 'IN#(1)': 'Start, "Auto"' } });
assert.ok(quotedIo.text.includes('"Start, ""Auto""",,,'));

const tm = exportNameFile('TMNAME.DAT', ['//TMNAME', '///TM', ',', 'Old,', '///TF', ','].join('\n'), data);
assert.ok(tm.text.includes('CycleTimer,'));
const iom = exportNameFile('IOMNAME.DAT', ['/IOMMAME', '//NAME', 'Reserve', 'Old'].join('\n'), data);
assert.equal(iom.text.split('\n')[3], 'TorqueS');
const fl = exportNameFile('FLNAME.DAT', ['//FLNAME', '', 'Old'].join('\n'), data);
assert.equal(fl.text.split('\n')[2], 'CycleActive');

assert.deepEqual([...encodeNameFile('abc', 'utf-8')], [97, 98, 99]);
assert.throws(() => encodeNameFile('ä', 'shift_jis'), /nicht verlustfrei/);
console.log('name-file export tests passed');
