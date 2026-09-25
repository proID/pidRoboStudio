'use strict';

// Explicitly read-only hardware check. No upload/control API is exposed to services.
const fs = require('node:fs/promises');
const path = require('node:path');
const { HsesClient } = require('../src/hses-client');
const { StudioProject, TYPES } = require('../src/studio-project');
const { StudioService } = require('../src/studio-service');

async function main() {
  const args = process.argv.slice(2);
  const host = args[args.indexOf('--host') + 1];
  const out = args[args.indexOf('--out') + 1];
  if (!args.includes('--host') || !args.includes('--out') || !path.isAbsolute(out)) throw new Error('--host IPv4 --out <neuer absoluter Ordner> erforderlich.');
  const source = new HsesClient({ host });
  const client = Object.freeze({ list: (type, signal) => source.list(type, signal), download: (name, signal) => source.download(name, signal) });
  await fs.mkdir(out); // Fail rather than reuse an existing result directory.
  const project = new StudioProject(); await project.create(out, 'Hardwareprüfung · Nur lesend');
  const device = { id: 'test-robot', name: 'YRC1000micro · Testroboter', host, port: 10041, profile: 'yrc1000micro', folder: 'robots/test-robot', readOnly: true };
  await project.saveDevice(device);
  const service = new StudioService({ device, root: project.folder(), storage: path.join(out, '.inform-studio') });
  const summary = { host, started: new Date().toISOString(), access: 'read-only', profileSource: 'user-configured, not queried', types: {}, uploads: 0 };
  for (const type of TYPES) {
    try { summary.types[type] = { count: (await client.list(type)).length }; }
    catch (error) { summary.types[type] = { error: error.message }; }
  }
  const jobs = await client.list('JBI');
  if (!jobs.length) throw new Error('Keine Jobs für die Downloadprüfung.');
  const downloaded = await service.download(client, jobs.slice(0, 2));
  summary.downloads = downloaded.files.map(({ name, hash }) => ({ name, hash }));
  const compared = await service.compare(client, ['JBI']);
  summary.comparison = Object.fromEntries(['equal', 'changed', 'online-only', 'offline-only', 'error'].map(status => [status, compared.files.filter(item => item.status === status).length]));
  summary.finished = new Date().toISOString();
  await fs.writeFile(path.join(out, 'hardware-result.json'), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify({ ...summary, project: path.join(out, 'proinform.project.json') }, null, 2));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
