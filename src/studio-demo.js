'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { StudioProject } = require('./studio-project');
const { template } = require('./studio-assistance');
const demoFiles = () => new Map([
  ['MAIN.JBI', Buffer.from(['/JOB', '//NAME MAIN', '//POS', '///NPOS 0,0,0,0,0,0', '//INST', '///ATTR SC,RW', 'NOP', 'CALL JOB:PATH', 'WAIT IN#(1)=ON', 'END', ''].join('\r\n'))],
  ['PATH.JBI', Buffer.from(['/JOB', '//NAME PATH', '//POS', '///NPOS 3,0,0,0,0,0', '///TOOL 1', '///POSTYPE BASE', '///RECTAN', '///RCONF 0,0,0,0,0,0,0,0', 'C00000=100.000,100.000,200.000,180.000,0.000,0.000', 'C00001=300.000,100.000,200.000,180.000,0.000,0.000', 'C00002=300.000,300.000,400.000,180.000,0.000,0.000', '//INST', '///ATTR SC,RW', '///GROUP1 RB1', 'NOP', 'MOVJ C00000 VJ=10.00', 'MOVL C00001 V=100.0', 'MOVL C00002 V=100.0', 'END', ''].join('\r\n'))],
  ['HANDSHAKE.JBI', Buffer.from(template('handshake', 'HANDSHAKE'))],
  ['TOOL.CND', Buffer.from('//TOOL 1\r\n///NAME DEMO TCP\r\n0.000,0.000,100.000,0.0000,0.0000,0.0000\r\n')]
]);
async function createDemo(destination) {
  await fs.mkdir(destination);
  const project = new StudioProject(); await project.create(destination, 'pidRoboStudio · Offline-Demo');
  await project.saveDevice({ id: 'demo', name: 'Demo-Controller', host: '127.0.0.1', port: 11441, monitorPort: 11440, profile: 'yrc1000micro', folder: 'robots/demo', readOnly: true, watches: ['B9', 'I0', 'IN#(1)', 'OT#(1)'] });
  for (const [name, bytes] of demoFiles()) await fs.writeFile(path.join(project.folder(), name), bytes, { flag: 'wx' });
  await fs.writeFile(path.join(project.folder(), '.inform-symbols.json'), JSON.stringify({ version: 1, globals: { B9: 'Demo counter', I0: 'Demo step' }, signals: { 'IN#(1)': 'Demo request', 'OT#(1)': 'Demo ready' } }, null, 2));
  await fs.mkdir(path.join(project.folder(), '.inform-help'));
  await fs.writeFile(path.join(project.folder(), '.inform-help', 'demo.md'), '# Offline-Demo\nSynthetische Quelldateien: nicht für einen realen Roboter freigegeben.\nOptional im Quellrepository: npm run studio:simulator. Danach Demo-Controller verbinden.\n');
  return project;
}
module.exports = { demoFiles, createDemo };
