'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { callAt, registerJobNavigation } = require('../src/job-navigation');

class Range {
  constructor(line, start, endLine, end) {
    this.start = { line, character: start }; this.end = { line: endLine, character: end };
    this.active = this.end;
    this.isEmpty = line === endLine && start === end;
  }
  isEqual(other) { return JSON.stringify(this.start) === JSON.stringify(other.start) && JSON.stringify(this.end) === JSON.stringify(other.end); }
}
function fixture() {
  const commands = new Map(), contexts = new Map(), documents = new Map(), shown = [], warnings = [];
  let selectionChanged, activeChanged, scopeKey = 'robot-one', find, failOpen;
  function add(name, text = 'CALL JOB:NEXT', robot = 'robot-one') {
    const fsPath = `/${robot}/${name}.JBI`, uri = { fsPath, scheme: 'file', toString: () => fsPath };
    const doc = { uri, languageId: 'yaskawa-inform', version: 1, text, isDirty: false,
      lineAt: () => ({ text: doc.text }),
      getWordRangeAtPosition: (pos, pattern = /[A-Za-z_$][A-Za-z0-9_$#:-]*/g) => {
        const match = [...doc.text.matchAll(new RegExp(pattern.source, 'g'))].find(m => m.index <= pos.character && m.index + m[0].length > pos.character);
        return match && new Range(pos.line, match.index, pos.line, match.index + match[0].length);
      }
    };
    documents.set(fsPath, doc); return doc;
  }
  const vscode = {
    Range, TextEditorSelectionChangeKind: { Mouse: 2 }, TextEditorRevealType: { AtTop: 3 },
    commands: {
      registerCommand: (id, fn) => { commands.set(id, fn); return {}; },
      executeCommand: async (id, name, value) => { if (id === 'setContext') contexts.set(name, value); else return commands.get(id)(); }
    },
    workspace: { openTextDocument: async uri => { if (failOpen) throw new Error('unreadable'); return documents.get(uri.fsPath); } },
    window: {
      onDidChangeActiveTextEditor: fn => { activeChanged = fn; return {}; },
      onDidChangeTextEditorSelection: fn => { selectionChanged = fn; return {}; },
      showWarningMessage: message => warnings.push(message),
      showTextDocument: async (document, options) => {
        shown.push({ document, options });
        if (vscode.window.activeTextEditor?.document === document) return vscode.window.activeTextEditor;
        return activate(document, options.selection);
      }
    }
  };
  function activate(document, selection = new Range(4, 9, 4, 13)) {
    const editor = { document, selection, viewColumn: 1, visibleRanges: [new Range(2, 0, 12, 0)], revealRange(range, type) { this.revealed = { range, type }; } };
    vscode.window.activeTextEditor = editor; activeChanged?.(); return editor;
  }
  registerJobNavigation({ subscriptions: [] }, vscode, {
    keyFor: () => scopeKey,
    findJobFiles: async (_, uri) => find ? find(uri) : [...documents.values()].filter(d => d.uri.fsPath.split('/')[1] === uri.fsPath.split('/')[1]).map(d => d.uri)
  });
  return { add, activate, vscode, shown, warnings, contexts,
    open: () => commands.get('inform.openCalledJob')(), back: () => commands.get('inform.jobNavigation.back')(),
    mouse: async (selection, kind = 2, extras = []) => {
      const editor = vscode.window.activeTextEditor; editor.selection = selection;
      selectionChanged({ textEditor: editor, kind, selections: [selection, ...extras] });
      await new Promise(resolve => setImmediate(resolve));
    },
    setScope: value => { scopeKey = value; activeChanged(); },
    setFind: value => { find = value; }, setFail: value => { failOpen = value; }
  };
}

test('recognizes static CALLs, including conditions, but not comments, strings or dynamic targets', () => {
  const f = fixture();
  for (const text of ['CALL JOB:NEXT', '  call job:next-1 IF B000=1', 'CALL JOB: $JOB_1']) {
    assert.ok(callAt(f.add('MAIN', text), { line: 0, character: 5 }), text);
  }
  for (const text of ["' CALL JOB:NEXT", 'MSG "CALL JOB:NEXT"', '///COMM CALL JOB:NEXT', 'CALL JOB:S000', 'JUMP JOB:NEXT']) {
    const document = f.add('MAIN', text);
    // S000 after JOB: is a literal job name; indirect CALL S000 is not.
    if (text === 'CALL JOB:S000') assert.equal(callAt(document, { line: 0, character: 10 }).name, 'S000');
    else assert.equal(callAt(document, { line: 0, character: 10 }), undefined);
  }
  assert.equal(callAt(f.add('MAIN', 'CALL S000'), { line: 0, character: 6 }), undefined);
  assert.equal(callAt(f.add('MAIN', 'CALL JOB:NEXT IF B000=1'), { line: 0, character: 18 }), undefined);
});

test('double-click sequence opens CALL, JOB:NAME or the job name; ordinary selections do not', async () => {
  for (const selection of [new Range(4, 0, 4, 4), new Range(4, 5, 4, 13), new Range(4, 9, 4, 13)]) {
    const f = fixture(); f.activate(f.add('MAIN')); f.add('NEXT');
    await f.mouse(new Range(4, selection.start.character + 1, 4, selection.start.character + 1));
    await f.mouse(selection);
    assert.match(f.vscode.window.activeTextEditor.document.uri.fsPath, /NEXT.JBI$/);
    assert.equal(f.contexts.get('inform.jobNavigation.canGoBack'), true);
  }
  const f = fixture(), main = f.add('MAIN'); f.activate(main); f.add('NEXT');
  for (const selection of [new Range(4, 8, 4, 8), new Range(4, 5, 4, 8), new Range(4, 0, 4, 13), new Range(4, 0, 5, 0)]) await f.mouse(selection);
  await f.mouse(new Range(4, 5, 4, 13), 1);
  await f.mouse(new Range(4, 5, 4, 13), 3);
  await f.mouse(new Range(4, 5, 4, 13), 2, [new Range(5, 0, 5, 0)]);
  assert.equal(f.shown.length, 0);
});

test('word-sized drags in either direction and interrupted clicks never navigate', async () => {
  for (const anchor of [5, 13]) {
    const f = fixture(); const main = f.add('MAIN'); f.activate(main); f.add('NEXT');
    await f.mouse(new Range(4, anchor, 4, anchor));
    await f.mouse(new Range(4, 5, 4, 13));
    assert.equal(f.shown.length, 0);
  }
  for (const interrupt of ['keyboard', 'command', 'drag', 'edit', 'editor', 'timeout']) {
    const f = fixture(); const main = f.add('MAIN'); f.activate(main); f.add('NEXT');
    await f.mouse(new Range(4, 10, 4, 10));
    if (interrupt === 'keyboard') await f.mouse(new Range(4, 10, 4, 10), 1);
    if (interrupt === 'command') await f.mouse(new Range(4, 10, 4, 10), 3);
    if (interrupt === 'drag') await f.mouse(new Range(4, 8, 4, 12));
    if (interrupt === 'edit') main.version++;
    if (interrupt === 'editor') { f.activate(f.add('OTHER')); f.activate(main); }
    const originalNow = Date.now;
    try {
      if (interrupt === 'timeout') { const now = originalNow(); Date.now = () => now + 1000; }
      await f.mouse(new Range(4, 5, 4, 13));
    } finally { Date.now = originalNow; }
    assert.equal(f.shown.length, 0, interrupt);
  }
});

test('eight nested calls return in order to the selection and viewport, preserving dirty buffers', async () => {
  const f = fixture(), docs = Array.from({ length: 9 }, (_, i) => f.add(`JOB${i}`, `CALL JOB:JOB${i + 1}`));
  f.activate(docs[0]); docs[0].isDirty = true;
  const selections = [], views = [];
  for (let i = 0; i < 8; i++) {
    const editor = f.vscode.window.activeTextEditor;
    editor.selection = new Range(i + 4, 9, i + 4, 13); selections.push(editor.selection); views.push(editor.visibleRanges[0]);
    await f.open(); assert.equal(f.vscode.window.activeTextEditor.document, docs[i + 1]);
  }
  for (let i = 7; i >= 0; i--) {
    await f.back(); const editor = f.vscode.window.activeTextEditor;
    assert.equal(editor.document, docs[i]); assert.deepEqual(editor.selection, selections[i]); assert.deepEqual(editor.revealed.range, views[i]);
  }
  assert.equal(docs[0].isDirty, true); assert.equal(docs[0].text, 'CALL JOB:JOB1');
  assert.ok(f.shown.every(item => item.options.preview === false));
  assert.equal(f.contexts.get('inform.jobNavigation.canGoBack'), false);
  await f.back(); assert.equal(f.vscode.window.activeTextEditor.document, docs[0]);
});

test('missing, ambiguous and failed targets do not add history; jobs stay within robot scope', async () => {
  const f = fixture(), main = f.add('MAIN'); f.activate(main); f.add('NEXT', '', 'robot-two');
  await f.open(); assert.equal(f.shown.length, 0); assert.match(f.warnings[0], /nicht vorhanden/);
  const next = f.add('next'); await f.open(); assert.equal(f.vscode.window.activeTextEditor.document, next);
  await f.back(); f.setFind(() => [next.uri, next.uri]); await f.open(); assert.match(f.warnings.at(-1), /mehrfach/);
  f.setFind(undefined); f.setFail(true); await f.open(); assert.equal(f.contexts.get('inform.jobNavigation.canGoBack'), false);
});

test('failed back keeps history; unrelated editors and changed scopes disable back', async () => {
  const f = fixture(), main = f.add('MAIN'), next = f.add('NEXT'); f.activate(main); await f.open();
  f.setFail(true); await f.back(); assert.equal(f.contexts.get('inform.jobNavigation.canGoBack'), true);
  f.setFail(false); f.activate(f.add('OTHER')); await f.back(); assert.equal(f.contexts.get('inform.jobNavigation.canGoBack'), false);
  f.activate(next); assert.equal(f.contexts.get('inform.jobNavigation.canGoBack'), true);
  f.setScope('another-project'); await f.back(); assert.equal(f.vscode.window.activeTextEditor.document, next);
});

test('slow lookups cannot steal focus after an editor switch or selection change; duplicate opens are serialized', async () => {
  const f = fixture(), main = f.add('MAIN'), next = f.add('NEXT'); f.activate(main);
  let resolve; f.setFind(() => new Promise(done => { resolve = done; }));
  const pending = f.open(); await f.open(); f.activate(f.add('OTHER')); resolve([next.uri]); await pending;
  assert.equal(f.shown.length, 0);
  const editor = f.activate(main), second = f.open(); editor.selection = new Range(0, 0, 0, 0); resolve([next.uri]); await second;
  assert.equal(f.shown.length, 0);
});
