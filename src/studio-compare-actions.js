'use strict';
const fs = require('node:fs/promises');
const { hash } = require('./studio-service');
const { comparisonSkipReason } = require('./studio-file-policy');

// A row action is bound to the report visible when clicked, never to the current
// checkbox selection. The existing transfer service owns backups and wire writes.
async function transferComparedFile({ direction, report, reportId, name, device, service, session, checkCurrent }) {
  checkCurrent();
  if (comparisonSkipReason(device, name)) throw new Error('Datei ist vom Vergleich ausgenommen. Markierung zuerst aufheben.');
  const upload = direction === 'upload';
  if (!['upload', 'download'].includes(direction)) throw new Error('Ungültige Übertragungsrichtung.');
  if (upload && device.readOnly !== false) throw new Error('Dieses Geräteprofil ist schreibgeschützt.');
  if (!report || report.id !== reportId || report.kind !== 'compare' || !['complete', 'partial'].includes(report.state) || report.device.id !== device.id || report.device.host !== device.host || report.device.port !== device.port) throw new Error('Vergleich ist nicht mehr aktuell. Bitte erneut vergleichen.');
  const item = report.files.find(file => file.name === name);
  if (!item || item.error || !(upload ? ['equal', 'changed', 'offline-only'] : ['equal', 'changed', 'online-only']).includes(item.status) || !(upload ? item.offline : item.online)) throw new Error('Diese Datei kann in der gewählten Richtung nicht übernommen werden.');
  for (const side of ['online', 'offline']) if (item[side] && !/^[a-f0-9]{64}$/.test(item[side + 'Hash'] || '')) throw new Error('Vergleich unvollständig. Bitte erneut vergleichen.');
  let plan;
  if (upload) {
    plan = await session.run('Einzeldatei prüfen', (client, signal) => service.prepare(client, [name], signal));
    const prepared = plan.files[0];
    if (prepared.hash !== item.offlineHash || prepared.beforeHash !== item.onlineHash || prepared.existed !== item.online) return { report: plan, outcome: 'changed' };
    // An explicit row upload resends identical bytes with the usual backup and readback.
    if (prepared.state === 'unchanged') prepared.state = 'prepared';
  } else {
    for (const side of ['online', 'offline']) {
      const bytes = await fs.readFile(item[side + 'Snapshot']);
      if (item[side] ? hash(bytes) !== item[side + 'Hash'] : bytes.length !== 0) throw new Error('Vergleichsaufnahme wurde verändert. Bitte erneut vergleichen.');
    }
  }
  checkCurrent();
  return session.run(upload ? 'Einzeldatei übertragen' : 'Online-Datei übernehmen', async (client, signal) => {
    checkCurrent();
    try {
      if (upload) {
        if (device.readOnly !== false) throw new Error('Dieses Geräteprofil ist schreibgeschützt.');
        await service.apply(client, plan, signal);
        return { report: plan, outcome: 'transferred' };
      }
      const result = await service.download(client, [name], signal, new Map(item.offline ? [[name, item.offlineHash]] : []), new Map([[name, item.onlineHash]]));
      return { report: result, outcome: 'transferred' };
    } catch (error) {
      if (!signal.aborted && error.transferReport && (error.code === 'COMPARISON_CHANGED' || error.transferReport.files.some(file => file.state === 'verification-mismatch' && file.readback))) return { report: error.transferReport, outcome: error.code === 'COMPARISON_CHANGED' ? 'changed' : 'different' };
      throw error;
    }
  });
}
module.exports = { transferComparedFile };
