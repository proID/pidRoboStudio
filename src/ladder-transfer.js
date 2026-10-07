'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { preflight } = require('./transfer-preflight');
const { hash } = require('./studio-service');

const sameFile = (a, b) => a && b && path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

// The Studio service owns backups, preflight, stale-snapshot checks and readback.
class LadderTransfer {
  constructor({ document, target, dirty, confirm, showDiff, publish = () => {} }) {
    Object.assign(this, { document, target, dirty, confirm, showDiff, publish });
  }
  view() {
    const target = this.target();
    return { available: !!target?.connected && !!target.files, writable: target?.device?.readOnly === false,
      busy: !!this.busy, comparison: this.comparison?.key === target?.key && this.comparison?.revision === this.document.revision ? this.comparison : undefined };
  }
  cancel() { this.abort?.abort(); }
  dispose() { this.disposed = true; this.cancel(); }
  async perform(operation) {
    if (this.busy || this.disposed) throw new Error('Eine Ladder-Aktion läuft bereits.');
    this.busy = true; this.abort = new AbortController(); this.publish();
    try { return await operation(); }
    finally { this.busy = false; this.abort = undefined; this.publish(); }
  }
  async scope() {
    const target = this.target(), revision = this.document.revision;
    if (!target?.connected || !target.files) throw new Error('Zuerst den zugehörigen Roboter in Studio verbinden.');
    if (this.document.dirty || this.document.saving) throw new Error('Vor Online oder Übertragung die lokalen Änderungen speichern.');
    await this.document.assertUnchanged(this.dirty);
    const name = path.basename(this.document.file).toUpperCase();
    if (!/^(?:CIOPRG|COIPRG)\.LST$/.test(name)) throw new Error('Nur das geöffnete CIOPRG.LST oder COIPRG.LST kann übertragen werden.');
    const check = () => {
      this.abort?.signal.throwIfAborted();
      if (this.disposed || this.document.dirty || this.document.saving || this.document.revision !== revision || this.target()?.key !== target.key || !this.target()?.connected) throw new Error('Ladder-Datei oder Roboterzuordnung geändert. Aktion erneut starten.');
    };
    check();
    const service = target.files.service(), originalDirty = service.dirty;
    service.dirty = file => originalDirty(file) || (sameFile(file, this.document.file) && (this.document.revision !== revision || this.document.saving));
    return { target, revision, name, service, check, run: (label, operation) => {
      check();
      return target.files.run(label, (client, signal) => { check(); return operation(client, AbortSignal.any([signal, this.abort.signal])); });
    } };
  }
  record(scope, status) {
    this.comparison = { key: scope.target.key, revision: this.document.revision, status, target: scope.target.label, at: new Date().toISOString() };
    this.publish();
  }
  async compare(scope) {
    this.record(scope, 'checking');
    try {
      const report = await scope.run('Ladder Online/Offline vergleichen', (client, signal) => scope.service.compare(client, ['LST'], signal, [scope.name]));
      scope.check();
      const item = report.files.find(file => file.name === scope.name);
      if (!item || item.error) throw new Error(item?.error || 'Ladder-Datei ist vom Vergleich ausgeschlossen.');
      if (!sameFile(item.localPath, this.document.file)) throw new Error('Vergleich gehört nicht zur geöffneten Ladder-Datei.');
      await this.document.assertUnchanged(this.dirty); scope.check();
      this.record(scope, item.status);
      return item;
    } catch (error) { this.record(scope, 'error'); throw error; }
  }
  async startOnline(online) {
    const scope = await this.scope();
    const item = await this.compare(scope);
    if (item.status !== 'equal' && !await this.confirm('Ladder-Programm online und offline ist unterschiedlich.', `Datei: ${scope.name}\nRoboter: ${scope.target.label}\nLivewerte werden im lokalen Programm angezeigt.`, 'Trotzdem online')) return 'Online abgebrochen · Online/Offline unterschiedlich.';
    scope.check(); await this.document.assertUnchanged(this.dirty); scope.check();
    online.start();
    return item.status === 'equal' ? 'Online · Ladder-Programm online und offline ist gleich.' : 'Online · Achtung: Ladder-Programm online und offline ist unterschiedlich.';
  }
  async upload() {
    const scope = await this.scope();
    if (scope.target.device.readOnly !== false) throw new Error('Dieses Geräteprofil ist schreibgeschützt.');
    const plan = await scope.run('Ladder-Senden vorbereiten', (client, signal) => scope.service.prepare(client, [scope.name], signal));
    scope.check();
    const item = plan.files[0];
    if (!sameFile(item?.localPath, this.document.file)) throw new Error('Transferplan gehört nicht zur geöffneten Ladder-Datei.');
    await this.document.assertUnchanged(this.dirty); scope.check();
    if (item.state === 'unchanged') { this.record(scope, 'equal'); return 'Ladder-Programm ist auf dem Roboter bereits bytegleich.'; }
    await this.showDiff(item.backup, item.payload, `${scope.name}: Roboter ↔ Senden`);
    if (!await this.confirm(`${scope.name} an ${scope.target.label} senden?`, `${item.check.summary}\nDer Roboterstand wurde gesichert. Nur die LST-Datei wird gesendet.`, 'Senden')) return 'Senden abgebrochen.';
    scope.check(); await this.document.assertUnchanged(this.dirty); scope.check();
    this.comparison = undefined;
    await scope.run('Ladder senden und verifizieren', (client, signal) => scope.service.apply(client, plan, signal));
    scope.check(); this.record(scope, 'equal');
    return 'Ladder-Programm gesendet und bytegenau zurückgelesen.';
  }
  async download() {
    const scope = await this.scope(), item = await this.compare(scope);
    if (!item.online) throw new Error('Ladder-Datei ist auf dem Roboter nicht vorhanden.');
    if (item.status === 'equal') return 'Ladder-Programm ist lokal bereits bytegleich.';
    const bytes = await fs.readFile(item.onlineSnapshot);
    if (hash(bytes) !== item.onlineHash) throw new Error('Online-Aufnahme wurde verändert. Erneut laden.');
    preflight(scope.name, bytes, scope.target.device);
    await this.showDiff(item.offlineSnapshot, item.onlineSnapshot, `${scope.name}: Lokal ↔ Laden`);
    if (!await this.confirm(`${scope.name} von ${scope.target.label} laden?`, 'Die lokale LST-Datei wird mit Sicherung ersetzt. Die separate Kommentardatei bleibt erhalten.', 'Laden')) return 'Laden abgebrochen.';
    scope.check(); await this.document.assertUnchanged(this.dirty); scope.check();
    this.comparison = undefined;
    await scope.run('Ladder vom Roboter laden', (client, signal) => scope.service.download(client, [scope.name], signal, new Map([[scope.name, item.offlineHash]]), new Map([[scope.name, item.onlineHash]])));
    scope.check(); await this.document.revert();
    if (this.document.expectedSource !== item.onlineHash) throw new Error('Geladene Ladder-Datei konnte lokal nicht verifiziert werden. Sicherung und Transferbericht prüfen.');
    this.record(scope, 'equal');
    return 'Ladder-Programm geladen · lokaler Stand gesichert · Kommentare erhalten.';
  }
}
module.exports = { LadderTransfer };
