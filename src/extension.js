'use strict';

const path = require('node:path');
const vscode = require('vscode');
const { completionEntries, instructionSource, isInstruction } = require('./inform-catalog');
const { systemJobFlags } = require('./job-context');
const { computeFoldingRanges } = require('./folding');
const service = require('./language-service');
const symbolMap = require('./symbol-map');
const varnameImport = require('./varname-import');
const nameFileImport = require('./name-file-import');
const nameFileExport = require('./name-file-export');
const storageCard = require('./storage-card');
const { registerProjectFeatures } = require('./project-features');
const controllerDiagnostics = require('./controller-diagnostics');
const { updatedCommLine } = require('./comm-metadata');
const { generatePositionHeader } = require('./position-header-command');
const { syntaxHelp } = require('./inform-syntax-help');
const studioScope = require('./studio-scope');
const nameSync = require('./name-sync');
const { currentProject } = require('./studio-project');
const dirtyNameFile = file => vscode.workspace.textDocuments.some(doc => doc.uri.scheme === 'file' && path.resolve(doc.uri.fsPath).toLowerCase() === path.resolve(file).toLowerCase() && doc.isDirty);

const reference = {
  IFTHEN: ['Bedingter Block', 'Teach-Pendant-Form eines IF-Blocks. Gespeicherte externe JBI-Dateien verwenden für Ausdrücke häufig `IFTHENEXP`.'],
  IFTHENEXP: ['Bedingter Ausdruck', 'Öffnet einen Ausdrucksblock. Abschluss mit `ENDIF`; mögliche Zweige: `ELSEIFEXP` und `ELSE`.'],
  ELSEIF: ['Alternativer IF-Zweig', 'Weiterer bedingter Zweig innerhalb eines IFTHEN-Blocks.'],
  ELSEIFEXP: ['Alternativer Ausdruckszweig', 'Weiterer bedingter Zweig in der externen JBI-Darstellung.'],
  ELSE: ['Alternativzweig', 'Unbedingter letzter Zweig eines IFTHEN-Blocks.'],
  ENDIF: ['IF-Abschluss', 'Schließt `IFTHEN` oder `IFTHENEXP`.'],
  SWITCH: ['Auswahlblock', 'Öffnet eine Auswahl mit `CASE`, optional `DEFAULT`, und `ENDSWITCH`.'],
  CASE: ['Auswahlzweig', 'Definiert einen Wertzweig innerhalb von `SWITCH`.'],
  DEFAULT: ['Standardzweig', 'Optionaler letzter Zweig eines `SWITCH`-Blocks.'],
  ENDSWITCH: ['SWITCH-Abschluss', 'Schließt einen `SWITCH`-Block.'],
  FOR: ['Zählschleife', 'Öffnet eine Schleife der Form `FOR I000=1 TO 10`; Abschluss mit `NEXT I000`.'],
  NEXT: ['FOR-Abschluss', 'Schließt die aktuelle `FOR`-Schleife. Die angegebene Variable sollte der FOR-Variablen entsprechen.'],
  WHILE: ['Bedingte Schleife', 'Teach-Pendant-Form einer Schleife; Abschluss mit `ENDWHILE`.'],
  WHILEEXP: ['Ausdrucksschleife', 'Externe JBI-Darstellung einer bedingten Schleife; Abschluss mit `ENDWHILE`.'],
  ENDWHILE: ['WHILE-Abschluss', 'Schließt `WHILE` oder `WHILEEXP`.'],
  ANDEXP: ['Logisches UND', 'Verknüpft Bedingungen in der gespeicherten Ausdrucksdarstellung.'],
  OREXP: ['Logisches ODER', 'Verknüpft Bedingungen in der gespeicherten Ausdrucksdarstellung.'],
  MOVJ: ['Gelenkbewegung', 'Führt eine Bewegung in Gelenkinterpolation aus, typischerweise mit einer Position und `VJ=`.'],
  MOVL: ['Linearbewegung', 'Führt eine lineare Bewegung aus, typischerweise mit einer Position und `V=`.'],
  DOUT: ['Digitalausgang', 'Setzt einen Ausgang, beispielsweise `DOUT OT#(1) ON`.'],
  WAIT: ['Wartebedingung', 'Hält die Jobausführung an, bis die angegebene Bedingung erfüllt ist.'],
  TIMER: ['Zeitverzögerung', 'Wartet die angegebene Zeit. Die Einheit des Zahlenwerts wird vom jeweiligen TIMER-Parameter bestimmt.'],
  CALL: ['Jobaufruf', 'Ruft einen anderen Job auf, beispielsweise `CALL JOB:HANDLING`.'],
  JUMP: ['Sprung', 'Springt zu einem lokalen `*LABEL` oder zu einem Jobziel.'],
  SET: ['Variablenzuweisung', 'Setzt eine INFORM-Variable auf den angegebenen Wert.'],
  SETE: ['Positionselement setzen', 'Setzt ein Element einer Positionsvariablen.']
};

function wordAt(document, position) {
  const range = document.getWordRangeAtPosition(position, /[A-Za-z0-9_$-]+/);
  return range ? { range, word: document.getText(range) } : null;
}

function optionsFromConfig(document) {
  const config = vscode.workspace.getConfiguration('inform', document.uri);
  return {
    maxLabelLength: config.get('diagnostics.maxLabelLength', 8),
    maxCommentLength: config.get('diagnostics.maxCommentLength', 32),
    profile: studioScope.deviceFor(document.uri)?.profile || config.get('controller.profile', 'yrc1000micro'),
    languageLevel: studioScope.deviceFor(document.uri)?.languageLevel || config.get('controller.languageLevel', 'expanded'),
    installedOptions: studioScope.deviceFor(document.uri)?.installedOptions || config.get('controller.installedOptions', []),
    customInstructions: studioScope.deviceFor(document.uri)?.customInstructions || [],
    diagnosticRules: config.get('diagnostics.rules', {})
  };
}

function folderForDocument(document) {
  const source = studioScope.sourceFolder(vscode, document.uri);
  if (source) return source;
  // An unbound virtual preview has no known name table. Never borrow names
  // from an unrelated workspace or the currently selected robot.
  if (document.uri.scheme !== 'file') return undefined;
  return vscode.workspace.getWorkspaceFolder(document.uri) || vscode.workspace.workspaceFolders?.[0];
}

function mapUriForDocument(document) {
  const folder = folderForDocument(document);
  return folder ? vscode.Uri.joinPath(folder.uri, '.inform-symbols.json') : undefined;
}

async function readStorageCardFiles(rootUri) {
  const files = [];
  async function visit(folderUri, prefix) {
    for (const [name, type] of await vscode.workspace.fs.readDirectory(folderUri)) {
      const uri = vscode.Uri.joinPath(folderUri, name);
      const relativePath = prefix ? `${prefix}/${name}` : name;
      if (type & vscode.FileType.Directory) await visit(uri, relativePath);
      else if (type & vscode.FileType.File) {
        const upper = name.toUpperCase();
        if (upper.endsWith('.JBI') || nameFileExport.SUPPORTED_FILES.includes(upper)) {
          files.push({ relativePath, bytes: await vscode.workspace.fs.readFile(uri) });
        }
      }
    }
  }
  await visit(rootUri, '');
  return files;
}

async function readProjectSymbolMap(folder) {
  const uri = vscode.Uri.joinPath(folder.uri, '.inform-symbols.json');
  try {
    const data = JSON.parse(Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8'));
    return { uri, data: data && typeof data === 'object' && !Array.isArray(data) ? data : {} };
  } catch (error) {
    if (error instanceof SyntaxError || error?.code !== 'FileNotFound') throw error;
    return { uri, data: { globals: {}, signals: {}, jobs: {} } };
  }
}

async function writeProjectReport(folder, operation, report) {
  const reportsUri = vscode.Uri.joinPath(folder.uri, '.inform-reports');
  await vscode.workspace.fs.createDirectory(reportsUri);
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const uri = vscode.Uri.joinPath(reportsUri, `storage-card-${operation}-${timestamp}.json`);
  await vscode.workspace.fs.writeFile(uri, Buffer.from(JSON.stringify(report, null, 2) + '\n', 'utf8'));
  return uri;
}

async function readSymbolData(document) {
  const uri = mapUriForDocument(document);
  if (!uri) return { uri: undefined, data: {} };
  let bytes;
  try {
    bytes = await vscode.workspace.fs.readFile(uri);
  } catch {
    return { uri, data: {} };
  }
  try {
    return { uri, data: JSON.parse(Buffer.from(bytes).toString('utf8')) };
  } catch (error) {
    return { uri, data: {}, error: `Die Datei .inform-symbols.json enthält ungültiges JSON: ${error.message}` };
  }
}

async function resolvedSymbols(document) {
  const loaded = await readSymbolData(document);
  return { ...loaded, ...symbolMap.resolveSymbols(loaded.data, document.getText(), document.uri.fsPath) };
}

async function preferredWorkspaceSpellings() {
  const files = await studioScope.findJobFiles(vscode, vscode.window.activeTextEditor?.document.uri);
  const counts = new Map();
  for (const uri of files) {
    const document = await vscode.workspace.openTextDocument(uri);
    for (let line = 0; line < document.lineCount; line++) {
      for (const variable of symbolMap.findVariables(document.lineAt(line).text)) {
        const spelling = variable.text.replace(/^[-+]/, '').toUpperCase();
        if (!counts.has(variable.variable)) counts.set(variable.variable, new Map());
        const spellings = counts.get(variable.variable);
        spellings.set(spelling, (spellings.get(spelling) || 0) + 1);
      }
    }
  }
  const preferred = new Map();
  for (const [canonical, spellings] of counts) {
    const best = [...spellings].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0];
    if (best) preferred.set(canonical, best[0]);
  }
  return preferred;
}

function activate(context) {
  const studio = require('./studio').registerStudio(context, vscode);
  require('./ladder-editor').registerLadderEditor(context, vscode, { target: uri => studio.ladderTarget(uri) });
  require('./job-navigation').registerJobNavigation(context, vscode);
  require('./file-explorer').registerFileExplorer(context, vscode, currentProject);
  require('./hses-commands').registerHsesCommands(context, vscode);
  const selector = { language: 'yaskawa-inform' };
  registerProjectFeatures(context, selector);
  const diagnostics = vscode.languages.createDiagnosticCollection('yaskawa-inform');
  const timers = new Map();
  const inlayChangeEmitter = new vscode.EventEmitter();
  context.subscriptions.push(diagnostics, inlayChangeEmitter);

  function refresh(document) {
    if (document.languageId !== 'yaskawa-inform') return;
    const config = vscode.workspace.getConfiguration('inform', document.uri);
    if (!config.get('diagnostics.enable', true)) { diagnostics.delete(document.uri); return; }
    const options = optionsFromConfig(document);
    const result = service.analyze(document.getText(), options);
    const controllerResult = controllerDiagnostics.analyzeController(document.getText(), options);
    const severityMap = { error: vscode.DiagnosticSeverity.Error, warning: vscode.DiagnosticSeverity.Warning, info: vscode.DiagnosticSeverity.Information };
    const items = [...result.diagnostics, ...controllerResult.diagnostics].filter(item => options.diagnosticRules?.[item.code] !== 'off');
    diagnostics.set(document.uri, items.map(item => {
      const configured = options.diagnosticRules?.[item.code];
      const severity = severityMap[configured] ?? severityMap[item.severity] ?? vscode.DiagnosticSeverity.Error;
      const contextLabel = `[${controllerResult.profile.label}/${controllerResult.languageLevel.toUpperCase()}]`;
      const message = item.profile ? item.message : `${contextLabel} ${item.message}`;
      const diagnostic = new vscode.Diagnostic(new vscode.Range(item.line, item.start, item.line, item.end), message, severity);
      diagnostic.source = 'INFORM';
      diagnostic.code = item.code;
      return diagnostic;
    }));
  }

  function schedule(document) {
    const key = document.uri.toString();
    clearTimeout(timers.get(key));
    timers.set(key, setTimeout(() => { timers.delete(key); refresh(document); }, 200));
  }

  context.subscriptions.push(vscode.commands.registerCommand('inform.generateJobHeader', async () => {
    const editor = vscode.window.activeTextEditor;
    const document = editor?.document;
    if (!document || document.languageId !== 'yaskawa-inform' || document.uri.scheme !== 'file' || document.isUntitled) return;
    const version = document.version, original = document.getText();
    try {
      const text = await generatePositionHeader(vscode, document, original, studioScope, keys => studio.positionHeaderValues(document.uri, keys));
      if (document.isClosed || document.version !== version) {
        vscode.window.showWarningMessage('Job wurde während der Header-Erstellung geändert. Bitte den Kontextmenübefehl erneut ausführen.');
        return;
      }
      if (text !== original) await editor.edit(builder => builder.replace(new vscode.Range(document.positionAt(0), document.positionAt(original.length)), text));
    } catch (error) {
      vscode.window.showErrorMessage(`Job-Header konnte nicht generiert werden: ${error.message}`);
    }
  }));

  async function jobSaveEdits(document) {
    if (document.languageId !== 'yaskawa-inform' || !document.isDirty || document.isUntitled) return [];
    const version = document.version, original = document.getText();
    let text = original;
    if (vscode.workspace.getConfiguration('inform', document.uri).get('metadata.updateCommOnSave', true)) {
      let savedText;
      try {
        savedText = varnameImport.decodeVarname(await vscode.workspace.fs.readFile(document.uri)).text;
      } catch (error) {
        if (error?.code !== 'FileNotFound') throw error;
      }
      const update = updatedCommLine(text, savedText);
      if (update) {
        const lines = text.split(/\r\n|\n|\r/);
        lines[update.line] = update.text;
        text = lines.join(text.match(/\r\n|\n|\r/)?.[0] || '\r\n');
      }
    }
    if (document.version !== version || text === original) return [];
    return [vscode.TextEdit.replace(new vscode.Range(document.positionAt(0), document.positionAt(original.length)), text)];
  }

  context.subscriptions.push(
    vscode.workspace.onWillSaveTextDocument(event => {
      event.waitUntil(jobSaveEdits(event.document).catch(error => {
        vscode.window.showErrorMessage(`Job-Header konnte nicht aktualisiert werden: ${error.message}`);
        return [];
      }));
    }),
    vscode.workspace.onDidOpenTextDocument(refresh),
    vscode.workspace.onDidSaveTextDocument(refresh),
    vscode.workspace.onDidChangeTextDocument(event => schedule(event.document)),
    vscode.workspace.onDidCloseTextDocument(document => diagnostics.delete(document.uri)),
    vscode.workspace.onDidChangeConfiguration(event => {
      if (event.affectsConfiguration('inform')) vscode.workspace.textDocuments.forEach(refresh);
    })
  );
  vscode.workspace.textDocuments.forEach(refresh);
  const projectChanged = () => vscode.workspace.textDocuments.forEach(refresh);
  currentProject.on('change', projectChanged);
  context.subscriptions.push({ dispose: () => currentProject.off('change', projectChanged) });

  const symbolWatcher = vscode.workspace.createFileSystemWatcher('**/.inform-symbols.json');
  const symbolsChanged = () => inlayChangeEmitter.fire();
  context.subscriptions.push(symbolWatcher, symbolWatcher.onDidCreate(symbolsChanged), symbolWatcher.onDidChange(symbolsChanged), symbolWatcher.onDidDelete(symbolsChanged));

  context.subscriptions.push(vscode.languages.registerFoldingRangeProvider(selector, {
    provideFoldingRanges(document) {
      const lines = Array.from({ length: document.lineCount }, (_, index) => document.lineAt(index).text);
      return computeFoldingRanges(lines).map(range => new vscode.FoldingRange(range.start, range.end));
    }
  }));

  const completionItem = ({ word, kind }) => {
    const item = new vscode.CompletionItem(word, ['instruction', 'custom'].includes(kind) ? vscode.CompletionItemKind.Function : vscode.CompletionItemKind.Keyword);
    item.detail = kind === 'custom' ? 'Eigener INFORM-Befehl dieses Roboters' : kind === 'operand' ? 'INFORM-Zusatz / Tag' : kind === 'control' ? 'INFORM-Steuerwort' : 'INFORM-Befehl';
    if (kind === 'custom') item.documentation = new vscode.MarkdownString('In den Roboter-Eigenschaften als zusätzlicher Befehl hinterlegt. Die Parametersyntax ist nicht definiert.');
    if (reference[word]) item.documentation = new vscode.MarkdownString(`**${reference[word][0]}**\n\n${reference[word][1]}`);
    const source = instructionSource(word);
    if (source) item.documentation = new vscode.MarkdownString(`**${source.title}**\n\n${source.description}\n\n${source.url ? `[Quelle: Yaskawa](${source.url})` : source.evidence}${source.syntaxSource ? ` · [Syntax-Handbuch](${source.syntaxSource})` : ''}`);
    return item;
  };

  context.subscriptions.push(vscode.languages.registerCompletionItemProvider(selector, {
    async provideCompletionItems(document, position) {
      const prefix = document.lineAt(position.line).text.slice(0, position.character);
      if (service.commentStart(prefix) >= 0) return [];
      if (/\bJUMP\s+\*[A-Za-z0-9_$-]*$/i.test(prefix)) {
        const result = service.analyze(document.getText(), optionsFromConfig(document));
        return [...result.labels.keys()].map(name => new vscode.CompletionItem(name, vscode.CompletionItemKind.Reference));
      }
      if (/\b(?:CALL|JUMP)\s+JOB:[A-Za-z0-9_$-]*$/i.test(prefix)) {
        const files = await studioScope.findJobFiles(vscode, document.uri);
        return files.map(uri => new vscode.CompletionItem(path.basename(uri.fsPath, path.extname(uri.fsPath)), vscode.CompletionItemKind.File));
      }
      const resolved = await resolvedSymbols(document);
      const aliases = [...resolved.symbols.values(), ...resolved.signals.values()].map(entry => {
        const item = new vscode.CompletionItem(entry.name, vscode.CompletionItemKind.Variable);
        item.insertText = entry.variable;
        item.filterText = `${entry.name} ${entry.variable}`;
        item.detail = `${entry.variable} — virtueller INFORM-Name`;
        item.documentation = new vscode.MarkdownString(entry.description || `Fügt die echte JBI-Variable \`${entry.variable}\` ein.`);
        item.sortText = `0_${entry.name}`;
        return item;
      });
      const systemJob = systemJobFlags(document.getText().split(/\r?\n/))[position.line];
      return [...aliases, ...completionEntries(prefix, optionsFromConfig(document).customInstructions, { systemJob }).map(completionItem)];
    }
  }, '*', ':'));

  context.subscriptions.push(vscode.languages.registerHoverProvider(selector, {
    async provideHover(document, position) {
      const signal = symbolMap.findSignalAt(document.lineAt(position.line).text, position.character);
      if (signal) {
        const resolved = await resolvedSymbols(document);
        const mapped = resolved.signals.get(signal.signal);
        if (mapped) {
          const kind = mapped.variable.startsWith('MREG#') ? 'Yaskawa-Register' : 'Yaskawa-Signal';
          const markdown = new vscode.MarkdownString(`### ${mapped.name}\n\n**Echtes ${kind}:** \`${mapped.variable}\`${mapped.description ? `\n\n${mapped.description}` : ''}`);
          return new vscode.Hover(markdown, new vscode.Range(position.line, signal.start, position.line, signal.end));
        }
      }
      const variable = symbolMap.findVariableAt(document.lineAt(position.line).text, position.character);
      if (variable) {
        const resolved = await resolvedSymbols(document);
        const mapped = resolved.symbols.get(variable.variable);
        if (mapped) {
          const scope = mapped.scope === 'global' ? 'projektweit' : `lokal in ${resolved.jobName}`;
          const markdown = new vscode.MarkdownString(`### ${mapped.name}\n\n**Echte JBI-Variable:** \`${mapped.variable}\`  \n**Gültigkeit:** ${scope}${mapped.description ? `\n\n${mapped.description}` : ''}`);
          return new vscode.Hover(markdown, new vscode.Range(position.line, variable.start, position.line, variable.end));
        }
      }
      const found = wordAt(document, position);
      if (!found) return undefined;
      const source = instructionSource(found.word);
      const entry = reference[found.word.toUpperCase()];
      const help = syntaxHelp(found.word);
      const custom = optionsFromConfig(document).customInstructions?.includes(found.word.toUpperCase());
      if (!source && !entry && !help && !custom && !isInstruction(found.word)) return undefined;
      const title = source?.title || entry?.[0];
      const markdown = new vscode.MarkdownString(`### ${found.word.toUpperCase()}${title ? ` — ${title}` : ''}\n\n`);
      if (help) {
        markdown.appendMarkdown(`**${help.title}**\n\n`);
        markdown.appendCodeblock(help.syntax, 'yaskawa-inform');
        markdown.appendMarkdown('\n\n`[...]` = optional, `|` = Alternative; Variablenfamilien und Platzhalter durch passende Werte ersetzen.\n\n');
      } else {
        markdown.appendMarkdown('Keine vollständige Parametersyntax hinterlegt.\n\n');
      }
      markdown.appendMarkdown(source?.description || entry?.[1] || '');
      if (source) markdown.appendMarkdown(`\n\n${source.url ? `[Quelle: Yaskawa](${source.url})` : source.evidence}${source.syntaxSource ? ` · [Syntax-Handbuch](${source.syntaxSource})` : ''}`);
      else if (!custom) markdown.appendMarkdown('\n\n_Quelle für Sprachformen: Yaskawa 181276-1CD._');
      return new vscode.Hover(markdown, found.range);
    }
  }));

  context.subscriptions.push(vscode.languages.registerInlayHintsProvider(selector, {
    onDidChangeInlayHints: inlayChangeEmitter.event,
    async provideInlayHints(document, range) {
      if (!vscode.workspace.getConfiguration('inform', document.uri).get('variableNames.enabled', true)) return [];
      const resolved = await resolvedSymbols(document);
      const hints = [];
      for (let line = range.start.line; line <= Math.min(range.end.line, document.lineCount - 1); line++) {
        for (const signal of symbolMap.findSignals(document.lineAt(line).text)) {
          const mapped = resolved.signals.get(signal.signal);
          if (!mapped) continue;
          const hint = new vscode.InlayHint(new vscode.Position(line, signal.end), mapped.name, vscode.InlayHintKind.Parameter);
          hint.paddingLeft = true;
          hint.tooltip = new vscode.MarkdownString(`\`${mapped.variable}\` — **${mapped.name}**${mapped.description ? `\n\n${mapped.description}` : ''}`);
          hints.push(hint);
        }
        for (const variable of symbolMap.findVariables(document.lineAt(line).text)) {
          const mapped = resolved.symbols.get(variable.variable);
          if (!mapped) continue;
          const hint = new vscode.InlayHint(new vscode.Position(line, variable.end), mapped.name, vscode.InlayHintKind.Type);
          hint.paddingLeft = true;
          hint.tooltip = new vscode.MarkdownString(`\`${mapped.variable}\` — **${mapped.name}**${mapped.description ? `\n\n${mapped.description}` : ''}`);
          hints.push(hint);
        }
      }
      return hints;
    }
  }));

  context.subscriptions.push(vscode.languages.registerDefinitionProvider(selector, {
    async provideDefinition(document, position) {
      const comment = service.commentStart(document.lineAt(position.line).text);
      if (comment >= 0 && position.character >= comment) return undefined;
      const found = wordAt(document, position);
      if (!found) return undefined;
      const name = found.word.toUpperCase();
      const before = document.lineAt(position.line).text.slice(0, found.range.start.character);
      if (/\*\s*$/.test(before)) {
        const label = service.analyze(document.getText(), optionsFromConfig(document)).labels.get(name);
        if (label) return new vscode.Location(document.uri, new vscode.Range(label.line, label.start, label.line, label.end));
      }
      if (/\bJOB:\s*$/i.test(before)) {
        const files = await studioScope.findJobFiles(vscode, document.uri);
        const target = files.find(uri => path.basename(uri.fsPath, path.extname(uri.fsPath)).toUpperCase() === name);
        if (target) return new vscode.Location(target, new vscode.Position(0, 0));
      }
      return undefined;
    }
  }));

  context.subscriptions.push(vscode.languages.registerReferenceProvider(selector, {
    provideReferences(document, position, contextInfo) {
      const comment = service.commentStart(document.lineAt(position.line).text);
      if (comment >= 0 && position.character >= comment) return [];
      const found = wordAt(document, position);
      if (!found) return [];
      const result = service.analyze(document.getText(), optionsFromConfig(document));
      const name = found.word.toUpperCase();
      const locations = result.labelReferences.filter(item => item.name === name).map(item => new vscode.Location(document.uri, new vscode.Range(item.line, item.start, item.line, item.end)));
      if (contextInfo.includeDeclaration && result.labels.has(name)) {
        const item = result.labels.get(name);
        locations.unshift(new vscode.Location(document.uri, new vscode.Range(item.line, item.start, item.line, item.end)));
      }
      return locations;
    }
  }));

  context.subscriptions.push(vscode.languages.registerRenameProvider(selector, {
    prepareRename(document, position) {
      const found = wordAt(document, position);
      if (!found) throw new Error('Kein INFORM-Label ausgewählt.');
      const result = service.analyze(document.getText(), optionsFromConfig(document));
      const name = found.word.toUpperCase();
      const definition = result.labels.get(name);
      const onDefinition = definition && definition.line === position.line && position.character >= definition.start && position.character <= definition.end;
      const onReference = result.labelReferences.some(item => item.name === name && item.line === position.line && position.character >= item.start && position.character <= item.end);
      if (!onDefinition && !onReference) throw new Error('Nur lokale *LABEL-Namen können umbenannt werden.');
      return { range: found.range, placeholder: found.word };
    },
    provideRenameEdits(document, position, newName) {
      if (!/^[A-Za-z0-9_$-]{1,8}$/.test(newName)) throw new Error('Ein INFORM-Label muss 1 bis 8 gültige Zeichen enthalten.');
      const found = wordAt(document, position);
      const result = service.analyze(document.getText(), optionsFromConfig(document));
      const oldName = found.word.toUpperCase();
      const edit = new vscode.WorkspaceEdit();
      const definition = result.labels.get(oldName);
      if (definition) edit.replace(document.uri, new vscode.Range(definition.line, definition.start, definition.line, definition.end), newName);
      for (const item of result.labelReferences.filter(referenceItem => referenceItem.name === oldName)) {
        edit.replace(document.uri, new vscode.Range(item.line, item.start, item.line, item.end), newName);
      }
      return edit;
    }
  }));

  context.subscriptions.push(vscode.languages.registerDocumentSymbolProvider(selector, {
    provideDocumentSymbols(document) {
      const result = service.analyze(document.getText(), optionsFromConfig(document));
      const symbols = [];
      const nameMatch = /^\s*\/{1,3}NAME\s+([^\s]+)/im.exec(document.getText());
      if (nameMatch) symbols.push(new vscode.DocumentSymbol(nameMatch[1], 'INFORM Job', vscode.SymbolKind.Module, new vscode.Range(0, 0, document.lineCount - 1, document.lineAt(document.lineCount - 1).text.length), new vscode.Range(0, 0, 0, 0)));
      for (const [name, item] of result.labels) {
        const range = new vscode.Range(item.line, item.start, item.line, item.end);
        symbols.push(new vscode.DocumentSymbol(`*${name}`, 'Label', vscode.SymbolKind.Key, range, range));
      }
      return symbols;
    }
  }));

  context.subscriptions.push(vscode.languages.registerDocumentFormattingEditProvider(selector, {
    provideDocumentFormattingEdits(document, formattingOptions) {
      const formatted = service.format(document.getText(), formattingOptions);
      if (formatted === document.getText()) return [];
      const lastLine = document.lineAt(document.lineCount - 1);
      return [
        vscode.TextEdit.replace(new vscode.Range(0, 0, lastLine.lineNumber, lastLine.text.length), formatted),
        vscode.TextEdit.setEndOfLine(vscode.EndOfLine.CRLF)
      ];
    }
  }));

  context.subscriptions.push(vscode.commands.registerCommand('inform.openSymbolMap', async () => {
    const editor = vscode.window.activeTextEditor;
    const folder = editor ? folderForDocument(editor.document) : vscode.workspace.workspaceFolders?.[0];
    if (!folder) { vscode.window.showWarningMessage('Öffne zuerst einen VS-Code-Projektordner.'); return; }
    const uri = vscode.Uri.joinPath(folder.uri, '.inform-symbols.json');
    try {
      await vscode.workspace.fs.stat(uri);
    } catch {
      await vscode.workspace.fs.writeFile(uri, Buffer.from(JSON.stringify({ globals: {}, jobs: {} }, null, 2) + '\n', 'utf8'));
    }
    const mapDocument = await vscode.workspace.openTextDocument(uri);
    await vscode.window.showTextDocument(mapDocument);
  }));

  context.subscriptions.push(vscode.commands.registerCommand('inform.setVariableAlias', async () => {
    try {
      if (!vscode.workspace.isTrusted) throw new Error('Namensänderungen benötigen einen vertrauenswürdigen Workspace.');
      const editor = vscode.window.activeTextEditor;
      if (!editor || editor.document.languageId !== 'yaskawa-inform') throw new Error('Setze den Cursor in einer JBI-Datei auf eine Variable oder ein Signal.');
      const document = editor.document, line = document.lineAt(editor.selection.active.line).text;
      if (currentProject.data && !studioScope.deviceFor(document.uri)) throw new Error('Der Job gehört keinem konfigurierten Roboterordner an.');
      const signal = symbolMap.findSignalAt(line, editor.selection.active.character);
      const variable = signal || symbolMap.findVariableAt(line, editor.selection.active.character);
      if (!variable) throw new Error('Keine Variable oder kein Signal unter dem Cursor.');
      const folder = folderForDocument(document);
      if (!folder || folder.uri.scheme !== 'file') throw new Error('Lokalen Geräteordner öffnen.');
      const key = variable.text.replace(/^[-+]/, '').toUpperCase(), canonical = signal ? symbolMap.canonicalSignal(key) : symbolMap.canonicalVariable(key);
      const loaded = await readSymbolData(document); if (loaded.error) throw new Error(loaded.error);
      const resolved = symbolMap.resolveSymbols(loaded.data, document.getText(), document.uri.fsPath);
      const current = (signal ? resolved.signals : resolved.symbols).get(canonical);
      const name = await vscode.window.showInputBox({ title: 'Name für ' + key, prompt: 'Roboterweite Namen werden auch in der passenden lokalen *NAME.DAT gespeichert.', value: current?.name || '', validateInput: value => /^[\p{L}_][\p{L}\p{N}_-]*$/u.test(value) ? undefined : 'Mit Buchstabe oder Unterstrich beginnen; danach Buchstaben, Ziffern, _ oder -.' });
      if (!name) return;
      const filename = nameSync.nameFileFor(key), job = symbolMap.jobNameFromText(document.getText(), document.uri.fsPath);
      const choices = [{ label: 'Nur Job ' + job, description: 'Nur Anzeigename in diesem Job; keine DAT-Änderung', job }];
      if (filename) choices.unshift({ label: 'Roboterweit: ' + folder.name, description: filename + ' direkt aktualisieren' });
      // Signal mappings are controller-wide; the symbol format has no job-local signals.
      const scope = signal ? (filename ? choices[0] : undefined) : await vscode.window.showQuickPick(choices, { title: 'Gültigkeitsbereich des Namens' });
      if (!scope) { if (signal) throw new Error('Für dieses Signal ist keine Namensdatei-Zuordnung verfügbar.'); return; }
      const result = await nameSync.setAlias(folder.uri.fsPath, key, name, { job: scope.job, dirty: dirtyNameFile });
      inlayChangeEmitter.fire();
      void vscode.window.showInformationMessage(key + ' heißt „' + name + '“.' + (result.filename ? ' ' + result.filename + ' lokal aktualisiert.' : ' Jobbezogener Anzeigename gespeichert.'));
    } catch (error) { void vscode.window.showErrorMessage(error.message); }
  }));

  async function importNames(targetUri, onlyVarname = false) {
    try {
      if (!vscode.workspace.isTrusted) throw new Error('Namensimport benötigt einen vertrauenswürdigen Workspace.');
      const editor = vscode.window.activeTextEditor;
      const folder = targetUri ? studioScope.sourceFolder(vscode, targetUri) || (!currentProject.data && vscode.workspace.getWorkspaceFolder(targetUri)) : studioScope.sourceFolder(vscode, editor?.document.uri) || studioScope.sourceFolder(vscode) || (!currentProject.data && (editor ? folderForDocument(editor.document) : vscode.workspace.workspaceFolders?.[0]));
      if (!folder || folder.uri.scheme !== 'file') throw new Error('Zuerst einen lokalen Roboter-/Projektordner öffnen.');
      const selected = await vscode.window.showOpenDialog({ title: 'Namensdateien importieren für ' + folder.name, defaultUri: folder.uri, canSelectMany: !onlyVarname, canSelectFiles: true, canSelectFolders: false, filters: { 'Yaskawa-Namensdateien': ['DAT','dat'] } });
      if (!selected?.length) return;
      const files = [];
      for (const uri of selected) {
        const name = path.basename(uri.fsPath).toUpperCase();
        if (uri.scheme !== 'file' || !nameSync.isNameFile(name) || (onlyVarname && name !== 'VARNAME.DAT')) throw new Error(onlyVarname ? 'VARNAME.DAT wählen.' : 'Unterstützte Namensdatei wählen: '+nameFileExport.SUPPORTED_FILES.join(', ')+'.');
        files.push({ name, bytes: await vscode.workspace.fs.readFile(uri) });
      }
      let count = 0;
      for (const file of files) { const result = await nameSync.installNameFile(folder.uri.fsPath, file.name, file.bytes, { dirty: dirtyNameFile }); count += result.count; }
      inlayChangeEmitter.fire();
      void vscode.window.showInformationMessage(folder.name + ': ' + files.length + ' Namensdatei(en) übernommen, ' + count + ' Namen aktualisiert. Vorherige Stände unter .inform-reports gesichert.');
      return { files: files.length, count };
    } catch (error) { void vscode.window.showErrorMessage(error.message); }
  }
  context.subscriptions.push(vscode.commands.registerCommand('inform.importNameFiles', uri => importNames(uri)));
  context.subscriptions.push(vscode.commands.registerCommand('inform.importVarname', uri => importNames(uri, true)));

  context.subscriptions.push(vscode.commands.registerCommand('inform.importStorageCard', async () => {
    const editor = vscode.window.activeTextEditor;
    const folder = editor ? folderForDocument(editor.document) : vscode.workspace.workspaceFolders?.[0];
    if (!folder) { vscode.window.showWarningMessage('Öffne zuerst den Projektordner für die .inform-symbols.json.'); return; }
    const selection = await vscode.window.showOpenDialog({
      title: 'Vollständigen Yaskawa Storage-Card-Ordner importieren',
      defaultUri: folder.uri,
      canSelectFolders: true,
      canSelectFiles: false,
      canSelectMany: false
    });
    if (!selection?.[0]) return;

    let analysis;
    try {
      const files = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: 'Storage Card wird vollständig geprüft…' },
        async () => readStorageCardFiles(selection[0])
      );
      analysis = storageCard.analyzeStorageCard(files);
    } catch (error) {
      vscode.window.showErrorMessage(`Storage Card konnte nicht gelesen werden: ${error.message}`);
      return;
    }
    if (analysis.duplicateNameFiles.length) {
      vscode.window.showErrorMessage(`Import abgebrochen: Namensdateien sind mehrdeutig (${analysis.duplicateNameFiles.map(item => item.fileName).join(', ')}).`);
      return;
    }
    if (!analysis.nameFiles.length) {
      vscode.window.showErrorMessage('Im gewählten Ordner wurden keine unterstützten Yaskawa-Namensdateien gefunden.');
      return;
    }
    const strategy = await vscode.window.showQuickPick([
      { label: 'Nur fehlende Namen importieren', description: 'Vorhandene manuelle Zuordnungen bleiben erhalten', overwrite: false },
      { label: 'Controller-Namen bevorzugen', description: 'Vorhandene Namen werden überschrieben; Beschreibungen bleiben erhalten', overwrite: true }
    ], { title: 'Konfliktbehandlung für den Storage-Card-Import' });
    if (!strategy) return;

    let loaded;
    try { loaded = await readProjectSymbolMap(folder); }
    catch (error) {
      vscode.window.showErrorMessage(`Import abgebrochen: .inform-symbols.json konnte nicht sicher gelesen werden (${error.message}).`);
      return;
    }
    const preferredSpellings = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: 'INFORM-Schreibweisen im Projekt ermitteln…' },
      preferredWorkspaceSpellings
    );
    const dryRunData = JSON.parse(JSON.stringify(loaded.data));
    const result = nameFileImport.importParsedFiles(dryRunData, analysis.nameFiles.map(file => file.parsed), {
      overwrite: strategy.overwrite,
      preferredSpellings
    });
    const missing = analysis.missingNameFiles.length ? ` Fehlend: ${analysis.missingNameFiles.join(', ')}.` : '';
    const duplicateJobs = analysis.duplicateJobs.length ? ` Doppelte Jobnamen: ${analysis.duplicateJobs.length}.` : '';
    const warningText = analysis.warnings.length ? ` Warnungen: ${analysis.warnings.length}.` : '';
    const confirmation = await vscode.window.showInformationMessage(
      `Dry Run: ${analysis.jobs.length} JBI-Jobs, ${analysis.nameFiles.length}/6 Namensdateien, ${result.variableCount} Variablen- und ${result.signalCount} Signal-/Registernamen; ${result.imported} neu, ${result.overwritten} überschrieben, ${result.skipped} beibehalten.${missing}${duplicateJobs}${warningText} .inform-symbols.json jetzt aktualisieren?`,
      { modal: true },
      'Importieren'
    );
    if (confirmation !== 'Importieren') return;

    try {
      await vscode.workspace.fs.writeFile(loaded.uri, Buffer.from(JSON.stringify(result.data, null, 2) + '\n', 'utf8'));
      const report = storageCard.createOperationReport('import', analysis, {
        sourceFolder: selection[0].toString(),
        conflictStrategy: strategy.overwrite ? 'controller-names' : 'missing-only',
        result: {
          variablesFound: result.variableCount,
          signalsFound: result.signalCount,
          imported: result.imported,
          overwritten: result.overwritten,
          skipped: result.skipped
        }
      });
      await writeProjectReport(folder, 'import', report);
    } catch (error) {
      vscode.window.showErrorMessage(`Storage-Card-Import konnte nicht vollständig gespeichert werden: ${error.message}`);
      return;
    }
    inlayChangeEmitter.fire();
    vscode.window.showInformationMessage(`Storage Card importiert: ${result.imported} neu, ${result.overwritten} überschrieben, ${result.skipped} beibehalten. Maschinenlesbarer Bericht unter .inform-reports/.`);
  }));

  context.subscriptions.push(vscode.commands.registerCommand('inform.exportNameFiles', async () => {
    const editor = vscode.window.activeTextEditor;
    const folder = editor ? folderForDocument(editor.document) : vscode.workspace.workspaceFolders?.[0];
    if (!folder) { vscode.window.showWarningMessage('Öffne zuerst den Projektordner mit .inform-symbols.json.'); return; }
    const mapUri = vscode.Uri.joinPath(folder.uri, '.inform-symbols.json');
    let data;
    try {
      data = JSON.parse(Buffer.from(await vscode.workspace.fs.readFile(mapUri)).toString('utf8'));
    } catch (error) {
      vscode.window.showErrorMessage(`Export abgebrochen: .inform-symbols.json konnte nicht gelesen werden (${error.message}).`);
      return;
    }
    const candidates = await vscode.workspace.findFiles('**/{VARNAME,IONAME,EXIONAME,TMNAME,IOMNAME,FLNAME}.DAT', '**/{node_modules,.git}/**');
    const sourceSelection = await vscode.window.showOpenDialog({
      title: 'Storage-Card-Ordner mit originalen Namensdateien auswählen',
      defaultUri: candidates[0] ? vscode.Uri.file(path.dirname(candidates[0].fsPath)) : folder.uri,
      canSelectFolders: true,
      canSelectFiles: false,
      canSelectMany: false
    });
    if (!sourceSelection?.[0]) return;
    const targetSelection = await vscode.window.showOpenDialog({
      title: 'Separaten Zielordner für exportierte Namensdateien auswählen',
      defaultUri: folder.uri,
      canSelectFolders: true,
      canSelectFiles: false,
      canSelectMany: false
    });
    if (!targetSelection?.[0]) return;
    const sourceFolder = sourceSelection[0];
    const targetFolder = targetSelection[0];
    if (sourceFolder.toString().toLocaleLowerCase() === targetFolder.toString().toLocaleLowerCase()) {
      vscode.window.showErrorMessage('Quell- und Zielordner müssen verschieden sein. Der Export überschreibt keine originale Storage Card.');
      return;
    }

    let analysis;
    let preparedResult;
    try {
      analysis = storageCard.analyzeStorageCard(await readStorageCardFiles(sourceFolder));
      if (analysis.duplicateNameFiles.length) throw new Error(`Mehrdeutige Namensdateien: ${analysis.duplicateNameFiles.map(item => item.fileName).join(', ')}.`);
      preparedResult = storageCard.prepareStorageCardExport(analysis, data);
    } catch (error) {
      vscode.window.showErrorMessage(`Namensdateien konnten nicht vorbereitet werden: ${error.message}`);
      return;
    }
    const prepared = preparedResult.files;
    const warnings = preparedResult.warnings;
    if (!prepared.length) { vscode.window.showErrorMessage('Im gewählten Quellordner wurden keine unterstützten Namensdateien gefunden.'); return; }
    const changed = prepared.reduce((sum, file) => sum + file.changed, 0);
    const filesSummary = prepared.map(file => `${file.fileName}: ${file.changed}`).join(', ');
    const confirmation = await vscode.window.showInformationMessage(
      `${prepared.length} Datei(en), ${changed} Namensänderungen. ${filesSummary}${warnings.length ? `; ${warnings.length} Warnung(en)` : ''}. Jetzt in den Zielordner schreiben?`,
      { modal: true },
      'Exportieren'
    );
    if (confirmation !== 'Exportieren') return;
    const existing = [];
    const targetNames = [...prepared.map(file => file.fileName), 'inform-export-manifest.json', 'inform-export-report.json'];
    for (const fileName of targetNames) {
      try { await vscode.workspace.fs.stat(vscode.Uri.joinPath(targetFolder, fileName)); existing.push(fileName); }
      catch (error) {
        if (error?.code !== 'FileNotFound') { vscode.window.showErrorMessage(`Ziel konnte nicht geprüft werden: ${error.message}`); return; }
      }
    }
    if (existing.length) {
      const overwrite = await vscode.window.showWarningMessage(`Im Ziel existieren bereits: ${existing.join(', ')}. Wirklich überschreiben?`, { modal: true }, 'Überschreiben');
      if (overwrite !== 'Überschreiben') return;
    }
    try {
      for (const file of prepared) await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(targetFolder, file.fileName), file.bytes);
      const manifest = storageCard.createExportManifest(preparedResult);
      const report = storageCard.createOperationReport('export', analysis, {
        sourceFolder: sourceFolder.toString(),
        targetFolder: targetFolder.toString(),
        manifest,
        warnings
      });
      await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(targetFolder, 'inform-export-manifest.json'), Buffer.from(JSON.stringify(manifest, null, 2) + '\n', 'utf8'));
      await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(targetFolder, 'inform-export-report.json'), Buffer.from(JSON.stringify(report, null, 2) + '\n', 'utf8'));
    } catch (error) {
      vscode.window.showErrorMessage(`Export nicht vollständig: ${error.message}`);
      return;
    }
    vscode.window.showInformationMessage(`${prepared.length} Yaskawa-Namensdateien mit ${changed} Änderungen exportiert und per Roundtrip geprüft. Manifest und Bericht wurden mitgeschrieben.${warnings.length ? ` ${warnings.length} Warnung(en).` : ''}`);
  }));
}

function deactivate() {}

module.exports = { activate, deactivate };
