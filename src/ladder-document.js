'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const ladder = require('./ladder');
const { readLadderSymbols, displaySignals } = require('./ladder-symbols');
const { ensureDirectory } = require('./studio-project');
const active = new Map();
const key = file => path.resolve(file).toLowerCase();
const sidecarPath = file => file + '.comments.json';
const metadataBytes = model => Buffer.from(JSON.stringify(ladder.metadataFor(model), null, 2) + '\n');

async function readRegular(file, optional = false) {
  try {
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Datei ist keine reguläre lokale Datei: ' + file);
    if (stat.size > 8 * 1024 * 1024) throw new Error('Ladder-Datei oder Kommentare sind zu groß.');
    return await fs.readFile(file);
  } catch (error) { if (optional && error.code === 'ENOENT') return null; throw error; }
}
const digest = bytes => bytes === null ? null : ladder.hash(bytes);

class LadderDocument {
  constructor(uri, original, comments, model) {
    this.uri = uri; this.file = uri.fsPath; this.original = original; this.comments = comments;
    this.model = model; this.revision = 0; this.savedState = this.snapshot(); this.saving = false;
    this.expectedSource = digest(original); this.expectedComments = digest(comments);
    active.set(key(this.file), this);
  }
  static async open(uri, backup, symbolRoot) {
    const original = await readRegular(uri.fsPath), comments = await readRegular(sidecarPath(uri.fsPath), true);
    const model = ladder.attachMetadata(ladder.parse(original), comments ? JSON.parse(comments.toString('utf8').replace(/^\uFEFF/, '')) : undefined);
    const document = new LadderDocument(uri, original, comments, model);
    if (backup) {
      const saved = JSON.parse((await readRegular(backup)).toString('utf8'));
      if (saved.version !== 1 || typeof saved.content !== 'string' || !/^[a-f0-9]{64}$/.test(saved.expectedSource)) throw new Error('Ungültige Ladder-Wiederherstellung.');
      document.model = ladder.attachMetadata(ladder.parse(Buffer.from(saved.content, 'base64')), saved.metadata);
      document.expectedSource = saved.expectedSource; document.expectedComments = saved.expectedComments;
    }
    document.symbolRoot = symbolRoot || path.dirname(uri.fsPath);
    await document.reloadSymbols();
    return document;
  }
  async reloadSymbols() {
    const generation = this.symbolGeneration = (this.symbolGeneration || 0) + 1;
    const loaded = await readLadderSymbols(this.file, this.symbolRoot);
    if (generation === this.symbolGeneration) this.symbolData = loaded;
  }
  snapshot() { return JSON.stringify({ content: ladder.serialize(this.model).toString('base64'), metadata: ladder.metadataFor(this.model) }); }
  restore(snapshot) {
    const value = JSON.parse(snapshot);
    this.model = ladder.attachMetadata(ladder.parse(Buffer.from(value.content, 'base64')), value.metadata); this.revision++;
  }
  get dirty() { return this.snapshot() !== this.savedState; }
  edit(operation, revision) {
    // A save writes its captured snapshot. Later edits stay in the model and
    // remain dirty when that older snapshot becomes savedState.
    if (revision !== this.revision) throw new Error('Ansicht ist nicht mehr aktuell. Bitte erneut bearbeiten.');
    const before = this.snapshot();
    this.model = ladder.applyOperation(this.model, operation); this.revision++;
    return { before, after: this.snapshot() };
  }
  view() {
    let line = 1;
    const items = this.model.parts.flatMap(part => {
      const item = part.kind === 'network' ? [{ ...part, line, editable: part.part === 2 && !part.error && !this.model.diagnostics.length }] : [];
      line += (part.raw.match(/\r\n|\n|\r/g) || []).length; return item;
    });
    return { filename: path.basename(this.file), sidecar: path.basename(sidecarPath(this.file)), revision: this.revision, dirty: this.dirty, saving: this.saving, networks: items, signals: this.model.signals, symbolSignals: this.symbolData?.signals || {}, displaySignals: displaySignals(this.model.signals, this.symbolData?.signals || {}), symbolFile: this.symbolData?.symbolFile, diagnostics: [...ladder.diagnostics(this.model), ...(this.symbolData?.warnings || []).map(message => ({ severity: 'warning', message }))], statistics: ladder.programStatistics(this.model), orphans: this.model.orphans || [], structureValid: !this.model.diagnostics.length };
  }
  async assertUnchanged(dirty = () => false) {
    if (dirty(this.file) || dirty(sidecarPath(this.file))) throw new Error('LST oder Kommentare sind in einem Texteditor ungespeichert.');
    const source = await readRegular(this.file), comments = await readRegular(sidecarPath(this.file), true);
    if (digest(source) !== this.expectedSource || digest(comments) !== this.expectedComments) throw new Error('LST oder Kommentardatei wurde außerhalb des KOP-Editors geändert. Neu öffnen und Änderungen abgleichen.');
  }
  async save({ dirty, cancelled = () => false } = {}) {
    if (this.saving) throw new Error('Speichern läuft bereits.');
    this.saving = true;
    const source = ladder.serialize(this.model), comments = metadataBytes(this.model), snapshot = this.snapshot();
    const sourceChanged = digest(source) !== this.expectedSource;
    const tempSource = this.file + '.' + crypto.randomUUID() + '.tmp', tempComments = sidecarPath(this.file) + '.' + crypto.randomUUID() + '.tmp';
    let wroteSource = false, wroteComments = false;
    try {
      if (sourceChanged) {
        const errors = ladder.diagnostics(this.model).filter(d => d.severity === 'error');
        if (errors.length) throw new Error('Speichern der Logik gesperrt: ' + errors.map(d => d.message).join(' '));
      }
      await this.assertUnchanged(dirty);
      if (cancelled()) throw new Error('Speichern abgebrochen.');
      const backup = path.join(path.dirname(this.file), '.inform-studio', 'ladder-backups', Date.now() + '-' + crypto.randomUUID());
      await ensureDirectory(path.dirname(this.file), backup);
      await fs.writeFile(path.join(backup, 'source.bin'), this.original, { flag: 'wx' });
      if (this.comments !== null) await fs.writeFile(path.join(backup, 'comments.json'), this.comments, { flag: 'wx' });
      await fs.writeFile(path.join(backup, 'manifest.json'), JSON.stringify({ file: path.basename(this.file), sourceHash: this.expectedSource, commentsHash: this.expectedComments }, null, 2), { flag: 'wx' });
      if (sourceChanged) await fs.writeFile(tempSource, source, { flag: 'wx' });
      await fs.writeFile(tempComments, comments, { flag: 'wx' });
      await this.assertUnchanged(dirty);
      if (cancelled()) throw new Error('Speichern abgebrochen.');
      if (sourceChanged) { await fs.rename(tempSource, this.file); wroteSource = true; }
      // Recheck the sidecar immediately before the second commit.
      if (digest(await readRegular(sidecarPath(this.file), true)) !== this.expectedComments) throw new Error('Kommentardatei während des Speicherns geändert.');
      await fs.rename(tempComments, sidecarPath(this.file)); wroteComments = true;
      if (digest(await readRegular(this.file)) !== digest(source) || digest(await readRegular(sidecarPath(this.file))) !== digest(comments)) throw new Error('Gespeicherte Dateien konnten nicht verifiziert werden. Sicherung: ' + backup);
      this.original = source; this.comments = comments; this.expectedSource = digest(source); this.expectedComments = digest(comments); this.savedState = snapshot;
      return backup;
    } catch (error) {
      // Roll back only our own writes, never a newer external revision.
      if (wroteComments && digest(await readRegular(sidecarPath(this.file), true)) === digest(comments)) {
        if (this.comments === null) await fs.unlink(sidecarPath(this.file)); else await fs.writeFile(sidecarPath(this.file), this.comments);
      }
      if (wroteSource && digest(await readRegular(this.file)) === digest(source)) await fs.writeFile(this.file, this.original);
      throw error;
    } finally {
      await fs.unlink(tempSource).catch(() => {}); await fs.unlink(tempComments).catch(() => {}); this.saving = false;
    }
  }
  async revert() {
    const original = await readRegular(this.file), comments = await readRegular(sidecarPath(this.file), true);
    const model = ladder.attachMetadata(ladder.parse(original), comments ? JSON.parse(comments.toString('utf8').replace(/^\uFEFF/, '')) : undefined);
    this.model = model; this.original = original; this.comments = comments;
    this.expectedSource = digest(original); this.expectedComments = digest(comments); this.savedState = this.snapshot(); this.revision++;
  }
  async saveAs(destination, { dirty = () => false, cancelled = () => false } = {}) {
    if (key(destination) === key(this.file)) return this.save({ dirty, cancelled });
    if (!/\.lst$/i.test(destination)) throw new Error('Die Kopie muss die Endung .LST behalten.');
    if (dirty(destination) || dirty(sidecarPath(destination))) throw new Error('Zieldatei hat ungespeicherte Änderungen.');
    const errors = ladder.diagnostics(this.model).filter(d => d.severity === 'error');
    if (errors.length) throw new Error(errors.map(d => d.message).join(' '));
    const source = ladder.serialize(this.model), comments = metadataBytes(this.model);
    if (await readRegular(destination, true) !== null || await readRegular(sidecarPath(destination), true) !== null) throw new Error('LST oder Kommentardatei existiert am Ziel bereits. Für die Kopie einen freien Namen wählen.');
    if (cancelled()) throw new Error('Speichern abgebrochen.');
    let createdSource = false, createdComments = false;
    try {
      await fs.writeFile(destination, source, { flag: 'wx' }); createdSource = true;
      await fs.writeFile(sidecarPath(destination), comments, { flag: 'wx' }); createdComments = true;
      if (digest(await readRegular(destination)) !== digest(source) || digest(await readRegular(sidecarPath(destination))) !== digest(comments)) throw new Error('Kopie konnte nicht verifiziert werden.');
    } catch (error) {
      if (createdComments && digest(await readRegular(sidecarPath(destination), true)) === digest(comments)) await fs.unlink(sidecarPath(destination));
      if (createdSource && digest(await readRegular(destination, true)) === digest(source)) await fs.unlink(destination);
      throw error;
    }
  }
  async backup(destination) {
    await fs.writeFile(destination, JSON.stringify({ version: 1, content: ladder.serialize(this.model).toString('base64'), metadata: ladder.metadataFor(this.model), expectedSource: this.expectedSource, expectedComments: this.expectedComments }));
  }
  dispose() { if (active.get(key(this.file)) === this) active.delete(key(this.file)); }
}
const isLadderDirty = file => active.get(key(file))?.dirty === true;
module.exports = { LadderDocument, sidecarPath, isLadderDirty };
