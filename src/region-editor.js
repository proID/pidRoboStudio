'use strict';
const fs = require('node:fs');
const crypto = require('node:crypto');
const core = require('./regions');
const { computeFoldingRanges } = require('./folding');

function registerRegions(context, vscode, selector) {
  const states = new Map(), emitter = new vscode.EventEmitter();
  const diagnostics = vscode.languages.createDiagnosticCollection('inform-regions');
  const decoration = vscode.window.createTextEditorDecorationType({ after: { margin: '0 0 0 2em', color: new vscode.ThemeColor('editorCodeLens.foreground') } });
  const eligible = doc => doc?.uri.scheme === 'file' && /\.jbi$/i.test(doc.uri.fsPath) && doc.languageId === 'yaskawa-inform';
  const read = file => { try { return fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };
  function load(doc) {
    const key = doc.uri.toString();
    if (!states.has(key)) {
      const raw = read(core.sidecar(doc.uri.fsPath));
      const data = raw === null ? core.serialize([], doc.getText()) : core.validate(JSON.parse(raw));
      states.set(key, { raw, regions: core.resolve(data, doc.getText()), changed: false, text: doc.getText(), history: new Map() });
    }
    return states.get(key);
  }
  function refresh(doc) {
    if (!eligible(doc)) return;
    try {
      const state = load(doc), stale = state.regions.filter(r => r.stale);
      diagnostics.set(doc.uri, stale.map(r => new vscode.Diagnostic(new vscode.Range(0,0,0,0), `Region „${r.name}“ muss neu zugeordnet werden (Kontextmenü: Region neu zuordnen).`, vscode.DiagnosticSeverity.Warning)));
      for (const editor of vscode.window.visibleTextEditors.filter(e => e.document === doc)) editor.setDecorations(decoration, state.regions.filter(r => !r.stale && r.start < doc.lineCount).map(r => ({ range: new vscode.Range(r.start,0,r.start,0), renderOptions: { after: { contentText: `Region: ${r.name}` } } })));
    } catch (e) {
      diagnostics.set(doc.uri, [new vscode.Diagnostic(new vscode.Range(0,0,0,0), `Regionsdatei: ${e.message}`, vscode.DiagnosticSeverity.Warning)]);
    }
    emitter.fire();
  }
  function persist(doc, state) {
    const file = core.sidecar(doc.uri.fsPath);
    if (vscode.workspace.textDocuments.some(d => d.uri.fsPath === file && d.isDirty)) throw new Error('Regionsdatei hat ungespeicherte Änderungen.');
    if (read(file) !== state.raw) throw new Error('Regionsdatei wurde extern geändert. Job schließen und erneut öffnen.');
    const raw = JSON.stringify(core.validate(core.serialize(state.regions, doc.getText())), null, 2) + '\n';
    const temp = `${file}.${crypto.randomUUID()}.tmp`;
    fs.writeFileSync(temp, raw, { flag: 'wx' });
    try { fs.renameSync(temp, file); } finally { if (fs.existsSync(temp)) fs.unlinkSync(temp); }
    state.raw = raw; state.changed = false;
  }
  function selected(editor) {
    const { start, end } = editor.selection;
    const range = { start: start.line, end: end.line - (end.character === 0 && end.line > start.line ? 1 : 0) };
    if (range.end <= range.start) throw new Error('Bitte mindestens zwei Zeilen markieren.');
    return range;
  }
  async function command(action) {
    const editor = vscode.window.activeTextEditor, doc = editor?.document;
    if (!eligible(doc)) return;
    try {
      if (!vscode.workspace.isTrusted) throw new Error('Regions können nur in vertrauenswürdigen Arbeitsbereichen geändert werden.');
      if (doc.isDirty) throw new Error('Bitte den Job zuerst speichern. Danach Regions bearbeiten.');
      const state = load(doc), version = doc.version;
      let region, range;
      if (action === 'add' || action === 'reassign') range = selected(editor);
      if (action !== 'add') {
        const options = state.regions.map(r => ({ label: r.name, description: r.stale ? 'Zuordnung prüfen' : `Zeilen ${r.start + 1}–${r.end + 1}`, region: r }));
        if (!options.length) { await vscode.window.showInformationMessage('Dieser Job hat noch keine Regions.'); return; }
        region = (await vscode.window.showQuickPick(options, { placeHolder: 'Region auswählen' }))?.region;
        if (!region) return;
      }
      let name = region?.name;
      if (action === 'add' || action === 'rename') {
        name = await vscode.window.showInputBox({ prompt: 'Name der Region', value: name || '', validateInput: value => !value.trim() || value.trim().length > 100 ? '1–100 Zeichen eingeben.' : undefined });
        if (name === undefined) return;
        name = name.trim();
      }
      if (doc.isClosed || doc.version !== version || doc.isDirty || states.get(doc.uri.toString()) !== state) throw new Error('Job wurde inzwischen geändert. Bitte erneut ausführen.');
      const next = state.regions.filter(r => r !== region);
      if (action !== 'remove') {
        const candidate = { ...(region || { id: crypto.randomUUID() }), ...(range || {}), name, stale: action === 'rename' ? region.stale : false };
        if (!candidate.stale && next.some(r => !r.stale && core.conflicts(candidate, r))) throw new Error('Regions dürfen verschachtelt sein, aber sich nicht überschneiden oder in derselben Zeile beginnen.');
        next.push(candidate);
      }
      if (next.length > 2000) throw new Error('Maximal 2000 Regions pro Job.');
      const updated = { ...state, regions: next, history: new Map() };
      persist(doc, updated); states.set(doc.uri.toString(), updated); refresh(doc);
    } catch (e) { await vscode.window.showErrorMessage(`Region: ${e.message}`); }
  }
  for (const action of ['add','rename','remove','reassign']) context.subscriptions.push(vscode.commands.registerCommand(`inform.regions.${action}`, () => command(action)));
  context.subscriptions.push(emitter, diagnostics, decoration,
    vscode.languages.registerFoldingRangeProvider(selector, {
      onDidChangeFoldingRanges: emitter.event,
      provideFoldingRanges(doc) {
        let regions = [];
        if (eligible(doc)) { try { regions = load(doc).regions; } catch { /* Diagnostics keep malformed metadata visible. */ } }
        return core.mergedRanges(computeFoldingRanges(core.normalized(doc.getText()).split('\n')), regions).map(r => new vscode.FoldingRange(r.start, r.end, r.custom ? vscode.FoldingRangeKind.Region : undefined));
      }
    }),
    vscode.workspace.onDidOpenTextDocument(refresh),
    vscode.workspace.onDidChangeTextDocument(event => {
      const doc = event.document, state = states.get(doc.uri.toString());
      if (!eligible(doc) || !state || !event.contentChanges.length) return;
      // VS Code can deliver content before the dirty flag. Compare disk contents
      // to distinguish an external reload/revert from that first local edit.
      if (!doc.isDirty) {
        try {
          const saved = require('./varname-import').decodeVarname(fs.readFileSync(doc.uri.fsPath)).text;
          if (core.normalized(saved) === core.normalized(doc.getText())) { states.delete(doc.uri.toString()); refresh(doc); return; }
        } catch { /* A temporarily absent file must not discard live ranges. */ }
      }
      const nextText = doc.getText();
      state.history.set(core.digest(state.text), state.regions.map(r => ({ ...r })));
      state.regions = state.history.get(core.digest(nextText))?.map(r => ({ ...r })) || core.track(state.regions, core.effectiveChanges(state.text, nextText, event.contentChanges), nextText);
      if (state.history.size > 50) state.history.delete(state.history.keys().next().value);
      state.text = nextText; state.changed = true; refresh(doc);
    }),
    vscode.workspace.onDidSaveTextDocument(doc => {
      const state = states.get(doc.uri.toString());
      if (!vscode.workspace.isTrusted || !eligible(doc) || !state?.changed || (!state.regions.length && state.raw === null)) return;
      try { persist(doc, state); } catch (e) { vscode.window.showErrorMessage(`Regions konnten nicht gespeichert werden: ${e.message}`); }
      refresh(doc);
    }),
    vscode.workspace.onDidCloseTextDocument(doc => { states.delete(doc.uri.toString()); diagnostics.delete(doc.uri); }),
    vscode.window.onDidChangeVisibleTextEditors(editors => editors.forEach(e => refresh(e.document)))
  );
  const watcher = vscode.workspace.createFileSystemWatcher('**/*.{JBI,jbi}.regions.json');
  function metadataChanged(uri) {
    for (const doc of vscode.workspace.textDocuments.filter(eligible)) if (core.sidecar(doc.uri.fsPath).toLowerCase() === uri.fsPath.toLowerCase()) {
      const state = states.get(doc.uri.toString());
      if (!state?.changed && (!state || read(uri.fsPath) !== state.raw)) states.delete(doc.uri.toString());
      refresh(doc);
    }
  }
  context.subscriptions.push(watcher, watcher.onDidChange(metadataChanged), watcher.onDidCreate(metadataChanged), watcher.onDidDelete(metadataChanged));
  vscode.workspace.textDocuments.forEach(refresh);
}
module.exports = { registerRegions };
