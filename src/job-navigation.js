'use strict';

const path = require('node:path');
const studioScope = require('./studio-scope');

function callAt(document, position) {
  if (document.languageId !== 'yaskawa-inform' || document.uri.scheme !== 'file') return undefined;
  const text = document.lineAt(position.line).text;
  const match = /^(\s*)CALL\s+JOB:\s*([A-Za-z0-9_$-]+)(?=\s|$)/i.exec(text);
  if (!match || position.character < match[1].length || position.character > match[0].length) return undefined;
  return { name: match[2], start: match[1].length, end: match[0].length };
}

function registerJobNavigation(context, vscode, scope = studioScope) {
  const history = [];
  let busy = false;
  let mouseCaret;
  const key = uri => scope.keyFor(vscode, uri);
  const sameUri = (a, b) => a?.toString() === b?.toString();
  function canGoBack(editor = vscode.window.activeTextEditor) {
    const entry = history.at(-1);
    return !!(entry && editor && sameUri(editor.document.uri, entry.target) && key(editor.document.uri) === entry.scope && key(entry.uri) === entry.scope);
  }
  function update() {
    void vscode.commands.executeCommand('setContext', 'inform.jobNavigation.canGoBack', !busy && canGoBack());
  }
  async function openCall(editor = vscode.window.activeTextEditor) {
    if (busy || !editor || editor !== vscode.window.activeTextEditor) return;
    const call = callAt(editor.document, editor.selection.active);
    if (!call) return;
    const selection = editor.selection;
    const entry = { uri: editor.document.uri, selection, visibleRange: editor.visibleRanges[0], scope: key(editor.document.uri) };
    const version = editor.document.version;
    const current = () => vscode.window.activeTextEditor === editor && editor.document.version === version && editor.selection.isEqual(selection) && key(entry.uri) === entry.scope;
    busy = true; update();
    try {
      const files = await scope.findJobFiles(vscode, entry.uri);
      if (!current()) return;
      const matches = files.filter(uri => path.basename(uri.fsPath, path.extname(uri.fsPath)).toUpperCase() === call.name.toUpperCase());
      if (matches.length !== 1) {
        void vscode.window.showWarningMessage(matches.length ? `Job ${call.name} ist mehrfach vorhanden. Bitte über den Explorer öffnen.` : `Job ${call.name} ist im lokalen Roboterprojekt nicht vorhanden.`);
        return;
      }
      const document = await vscode.workspace.openTextDocument(matches[0]);
      if (!current()) return;
      // Pin both tabs: navigation must never replace a source preview or discard edits.
      await vscode.window.showTextDocument(editor.document, { viewColumn: editor.viewColumn, preview: false });
      if (!current()) return;
      await vscode.window.showTextDocument(document, { viewColumn: editor.viewColumn, preview: false, selection: new vscode.Range(0, 0, 0, 0) });
      if (history.length && !canGoBack(editor)) history.length = 0;
      history.push({ ...entry, target: document.uri });
    } catch (error) {
      void vscode.window.showWarningMessage(`Job konnte nicht geöffnet werden: ${error.message}`);
    } finally { busy = false; update(); }
  }
  async function back() {
    if (busy || !canGoBack()) return;
    const editor = vscode.window.activeTextEditor, entry = history.at(-1);
    busy = true; update();
    try {
      const document = await vscode.workspace.openTextDocument(entry.uri);
      if (vscode.window.activeTextEditor !== editor || !canGoBack(editor)) return;
      const restored = await vscode.window.showTextDocument(document, { viewColumn: editor.viewColumn, preview: false, selection: entry.selection });
      restored.selection = entry.selection;
      if (entry.visibleRange) restored.revealRange(entry.visibleRange, vscode.TextEditorRevealType.AtTop);
      history.pop();
    } catch (error) {
      void vscode.window.showWarningMessage(`Rückkehr zum aufrufenden Job nicht möglich: ${error.message}`);
    } finally { busy = false; update(); }
  }
  context.subscriptions.push(
    vscode.commands.registerCommand('inform.openCalledJob', () => openCall()),
    vscode.commands.registerCommand('inform.jobNavigation.back', back),
    vscode.window.onDidChangeActiveTextEditor(() => { mouseCaret = undefined; update(); }),
    vscode.window.onDidChangeTextEditorSelection(event => {
      update();
      const previous = mouseCaret;
      mouseCaret = undefined;
      if (event.kind !== vscode.TextEditorSelectionChangeKind.Mouse || event.selections.length !== 1) return;
      const selection = event.selections[0], editor = event.textEditor;
      if (editor !== vscode.window.activeTextEditor) return;
      if (selection.isEmpty) {
        mouseCaret = { editor, position: selection.active, version: editor.document.version, at: Date.now() };
        return;
      }
      if (!previous || previous.editor !== editor || previous.version !== editor.document.version || Date.now() - previous.at > 500) return;
      if (selection.start.line !== selection.end.line || previous.position.line !== selection.start.line) return;
      // A double-click expands an interior caret to a word. A drag retains its
      // anchor at a selection boundary, even when it selects exactly one word.
      if (previous.position.character <= selection.start.character || previous.position.character >= selection.end.character) return;
      const call = callAt(editor.document, selection.start);
      if (!call || selection.end.character > call.end) return;
      // Mouse word selection also uses editor.wordSeparators; it can select
      // NAME alone although the INFORM language word range is JOB:NAME.
      const words = [
        editor.document.getWordRangeAtPosition(previous.position),
        editor.document.getWordRangeAtPosition(previous.position, /[A-Za-z0-9_$-]+/),
        editor.document.getWordRangeAtPosition(previous.position, /[A-Za-z0-9_$]+/)
      ];
      if (words.some(word => word?.isEqual(selection))) void openCall(editor);
    })
  );
  update();
}

module.exports = { callAt, registerJobNavigation };
