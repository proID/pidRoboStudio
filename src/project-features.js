'use strict';

const path = require('node:path');
const vscode = require('vscode');
const { analyzeJobGraph, buildProjectIndex } = require('./project-index');
const symbols = require('./symbol-map');
const { commentStart } = require('./language-service');
const controllerDiagnostics = require('./controller-diagnostics');
const documentation = require('./documentation');
const { buildDocumentationProject } = require('./documentation-project');
const { currentProjectUsages, referenceSearchCommand } = require('./reference-command');
const { RefreshState } = require('./refresh-state');
const { unnamedSymbolGroups } = require('./unnamed-symbols');
const { generateJobGraphHtml } = require('./job-graph-view');
const studioScope = require('./studio-scope');
const { visibleJobIndex } = require('./job-visibility');
const { currentProject: studioProject } = require('./studio-project');

const POSITION = /^(?:L?(?:P|BP)|PX|EX)/;

function mappedName(value) {
  const name = typeof value === 'string' ? value : value?.name;
  return typeof name === 'string' ? name.trim() : '';
}

class ProjectModel {
  constructor(resource) {
    this.resource = resource;
    this.changed = new vscode.EventEmitter();
    this.index = buildProjectIndex([]);
    this.graph = analyzeJobGraph(this.index);
    this.aliases = new Map();
    this.nameCoverage = { globalVariables: new Set(), jobVariables: new Map(), signals: new Set() };
    this.documentationDiagnostics = [];
    this.refreshState = new RefreshState();
  }
  refresh() { return this.refreshState.refresh(() => this.load()); }
  ensureReady() { return this.refreshState.ensureReady(() => this.load()); }
  async load() {
      const uris = await studioScope.findJobFiles(vscode, this.resource);
      const files = [];
      for (const uri of uris) files.push({ path: uri.fsPath, text: (await vscode.workspace.openTextDocument(uri)).getText() });
      this.index = buildProjectIndex(files, file => studioScope.deviceFor(vscode.Uri.file(file.path)) || {});
      this.documentationDiagnostics = [];
      this.aliases = new Map();
      this.nameCoverage = { globalVariables: new Set(), jobVariables: new Map(), signals: new Set() };
      const scopedFolder = studioScope.sourceFolder(vscode, this.resource);
      for (const folder of scopedFolder ? [scopedFolder] : studioProject.data ? [] : vscode.workspace.workspaceFolders || []) {
        try {
          const data = JSON.parse(Buffer.from(await vscode.workspace.fs.readFile(vscode.Uri.joinPath(folder.uri, '.inform-symbols.json'))).toString('utf8'));
          for (const [key, value] of Object.entries(data.globals || {})) {
            const canonical = symbols.canonicalVariable(key);
            this.addMappedSymbol(this.index.variables, canonical, key, value);
            if (mappedName(value)) this.nameCoverage.globalVariables.add(canonical);
          }
          for (const [jobName, entries] of Object.entries(data.jobs || {})) {
            const named = this.nameCoverage.jobVariables.get(jobName.toUpperCase()) || new Set();
            for (const [key, value] of Object.entries(entries || {})) {
              const canonical = symbols.canonicalVariable(key);
              this.addMappedSymbol(this.index.variables, canonical, key, value);
              if (mappedName(value)) named.add(canonical);
            }
            this.nameCoverage.jobVariables.set(jobName.toUpperCase(), named);
          }
          for (const [key, value] of Object.entries(data.signals || {})) {
            const canonical = symbols.canonicalSignal(key);
            this.addMappedSymbol(this.index.signals, canonical, key, value);
            if (mappedName(value)) this.nameCoverage.signals.add(canonical);
          }
        } catch { /* Missing or invalid maps are already surfaced by the language features. */ }
      }
      const entries = vscode.workspace.getConfiguration('inform').get('project.entryJobs', []);
      this.graph = analyzeJobGraph(this.index, entries);
      const config = vscode.workspace.getConfiguration('inform');
      const controllerOptions = { profile: config.get('controller.profile', 'yrc1000micro'), languageLevel: config.get('controller.languageLevel', 'expanded'), installedOptions: config.get('controller.installedOptions', []) };
      Object.assign(controllerOptions, studioScope.deviceFor(this.resource) || {});
      for (const file of files) {
        const job = symbols.jobNameFromText(file.text, file.path).toUpperCase();
        for (const item of this.index.jobs.get(job)?.diagnostics || []) this.documentationDiagnostics.push({ job, ...item });
        for (const item of controllerDiagnostics.analyzeController(file.text, controllerOptions).diagnostics) this.documentationDiagnostics.push({ job, ...item });
      }
      for (const item of this.index.missingJobs) this.documentationDiagnostics.push({ job: item.source, line: item.line, severity: 'error', code: 'missing-job', message: `Zieljob ${item.target} fehlt.` });
      for (const name of this.graph.unreachable) this.documentationDiagnostics.push({ job: name, line: 0, severity: 'warning', code: 'unreachable-job', message: `Job ${name} ist von keinem konfigurierten Einstieg erreichbar.` });
      for (const cycle of this.graph.cycles) this.documentationDiagnostics.push({ job: cycle[0], line: 0, severity: 'warning', code: 'recursive-job', message: `Rekursiver Jobzyklus: ${cycle.join(' -> ')}.` });
      this.changed.fire();
  }
  addMappedSymbol(map, canonical, spelling, value) {
    if (!map.has(canonical)) map.set(canonical, { key: canonical, spellings: new Set(), usages: [] });
    map.get(canonical).spellings.add(spelling);
    const name = mappedName(value);
    if (name) this.aliases.set(canonical, name);
  }
}

function locationCommand(usage) {
  return { command: 'inform.openIndexedLocation', title: 'Öffnen', arguments: [usage.path, usage.line, usage.start] };
}

function accessSummary(usages) {
  if (!usages.length) return 'unbenutzt';
  const kinds = [...new Set(usages.map(usage => usage.access))];
  return `${usages.length} Verwendung(en) · ${kinds.join('/')}`;
}

class ProjectTreeProvider {
  constructor(model) { this.model = model; this.onDidChangeTreeData = model.changed.event; }
  getTreeItem(node) {
    const item = new vscode.TreeItem(node.label, node.children ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None);
    item.description = node.description;
    item.contextValue = node.contextValue;
    item.command = node.command;
    item.tooltip = node.tooltip;
    if (node.uri) {
      item.id = 'document:' + node.uri.toString();
      item.resourceUri = node.uri;
      item.tooltip = node.uri.fsPath;
      if (node.children === 'documents') item.iconPath = new vscode.ThemeIcon('folder');
    }
    return item;
  }
  documentationRoots() {
    if (!studioProject.data) return [];
    const roots = [{ label: 'Doku', children: 'documents', uri: vscode.Uri.file(studioProject.documentationFolder()) }];
    const device = studioProject.device();
    if (device) roots.push({ label: 'Doks', description: device.name, children: 'documents', uri: vscode.Uri.file(studioProject.documentationFolder(device)) });
    return roots;
  }
  async documentChildren(node) {
    try {
      const entries = await vscode.workspace.fs.readDirectory(node.uri);
      return entries.filter(([, type]) => type === vscode.FileType.File || type === vscode.FileType.Directory)
        .sort(([left, leftType], [right, rightType]) => leftType === rightType ? left.localeCompare(right, undefined, { numeric: true }) : leftType === vscode.FileType.Directory ? -1 : 1)
        .map(([name, type]) => {
          const uri = vscode.Uri.joinPath(node.uri, name);
          return type === vscode.FileType.Directory
            ? { label: name, children: 'documents', uri }
            : { label: name, uri, command: { command: 'vscode.open', title: 'Öffnen', arguments: [uri] } };
        });
    } catch (error) {
      return [{ label: error.code === 'FileNotFound' || error.code === 'ENOENT' ? 'Ordner nicht mehr vorhanden' : 'Ordner konnte nicht gelesen werden', tooltip: error.message }];
    }
  }
  getChildren(node) {
    if (node?.children === 'documents') return this.documentChildren(node);
    const index = visibleJobIndex(this.model.index, studioProject);
    if (!node) return [
      { label: `Jobs (${index.jobs.size})`, children: 'jobs' },
      { label: `Variablen (${[...index.variables.keys()].filter(key => !POSITION.test(key)).length})`, children: 'variables' },
      { label: `Positionen (${[...index.variables.keys()].filter(key => POSITION.test(key)).length})`, children: 'positions' },
      { label: `I/O-Signale (${[...index.signals.keys()].filter(key => !key.startsWith('MREG#')).length})`, children: 'signals' },
      { label: `MREG (${[...index.signals.keys()].filter(key => key.startsWith('MREG#')).length})`, children: 'mreg' },
      ...this.documentationRoots()
    ];
    if (node.children === 'jobs') return [...index.jobs.values()].sort((a, b) => a.name.localeCompare(b.name)).map(job => ({ label: job.name, description: `${job.calls.length} Aufruf(e)`, command: locationCommand({ path: job.path, line: 0, start: 0 }) }));
    const source = node.children === 'signals' || node.children === 'mreg' ? index.signals : index.variables;
    if (['variables', 'positions', 'signals', 'mreg'].includes(node.children)) {
      const filter = vscode.workspace.getConfiguration('inform').get('project.accessFilter', 'all');
      return [...source.values()].filter(entry => {
        if (node.children === 'positions') return POSITION.test(entry.key);
        if (node.children === 'variables') return !POSITION.test(entry.key);
        if (node.children === 'mreg') return entry.key.startsWith('MREG#');
        return !entry.key.startsWith('MREG#');
      }).filter(entry => {
        if (filter === 'unused') return entry.usages.length === 0;
        if (filter === 'read-only') return entry.usages.length > 0 && entry.usages.every(usage => usage.access === 'read');
        if (filter === 'write-only') return entry.usages.length > 0 && entry.usages.every(usage => usage.access === 'write');
        if (filter === 'read-write') return entry.usages.some(usage => usage.access === 'readwrite') || new Set(entry.usages.map(usage => usage.access)).size > 1;
        return true;
      }).sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true })).map(entry => ({ label: this.model.aliases.has(entry.key) ? `${this.model.aliases.get(entry.key)} (${[...entry.spellings][0] || entry.key})` : [...entry.spellings][0] || entry.key, description: accessSummary(entry.usages), children: entry.usages }));
    }
    if (Array.isArray(node.children)) return node.children.map(usage => ({ label: `${usage.job}:${usage.line + 1}`, description: usage.access, command: locationCommand(usage) }));
    return [];
  }
}

class UnnamedSymbolsProvider {
  constructor(model) { this.model = model; this.onDidChangeTreeData = model.changed.event; }
  getTreeItem(node) {
    const hasChildren = node.kind === 'group' ? node.entries.length > 0 : node.kind === 'symbol' && node.usages.length > 0;
    const collapsibleState = hasChildren ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None;
    const item = new vscode.TreeItem(node.label, collapsibleState);
    item.description = node.description;
    item.command = node.command;
    item.tooltip = node.tooltip;
    item.contextValue = node.kind;
    if (node.kind === 'group') item.iconPath = new vscode.ThemeIcon(node.id === 'signals' || node.id === 'mreg' ? 'circuit-board' : 'symbol-variable');
    if (node.kind === 'symbol') item.iconPath = new vscode.ThemeIcon('warning');
    if (node.kind === 'usage') item.iconPath = new vscode.ThemeIcon('references');
    return item;
  }
  getChildren(node) {
    if (!node) return unnamedSymbolGroups(this.model.index, this.model.nameCoverage).map(group => ({
      kind: 'group', id: group.id, label: `${group.label} (${group.entries.length})`, entries: group.entries
    }));
    if (node.kind === 'group') return node.entries.map(entry => ({
      kind: 'symbol',
      label: [...entry.spellings][0] || entry.key,
      description: accessSummary(entry.usages),
      tooltip: `Kein Anzeigename in .inform-symbols.json · ${entry.usages.length} Verwendung(en)`,
      usages: entry.usages
    }));
    if (node.kind === 'symbol') return node.usages.map(usage => ({
      kind: 'usage',
      label: `${usage.job}:${usage.line + 1}`,
      description: usage.access,
      tooltip: usage.path,
      command: locationCommand(usage)
    }));
    return [];
  }
}

class JobGraphProvider {
  constructor(model) { this.model = model; this.onDidChangeTreeData = model.changed.event; }
  getTreeItem(node) {
    const item = new vscode.TreeItem(node.label, node.expandable ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None);
    item.description = node.description;
    item.command = node.command;
    item.iconPath = node.cycle ? new vscode.ThemeIcon('warning') : new vscode.ThemeIcon(node.kind === 'JUMP' ? 'debug-step-over' : 'references');
    return item;
  }
  getChildren(node) {
    const index = visibleJobIndex(this.model.index, studioProject);
    const graph = analyzeJobGraph(index, vscode.workspace.getConfiguration('inform').get('project.entryJobs', []));
    if (!node) {
      const roots = graph.entries.length ? graph.entries : [...index.jobs.keys()];
      return roots.map(name => this.jobNode(name, [], undefined, index, graph));
    }
    if (!node.expandable || node.cycle) return [];
    return (index.jobs.get(node.name)?.calls || []).map(call => {
      if (!index.jobs.has(call.target)) return { label: `${call.kind} ${call.target}`, description: 'fehlt', command: locationCommand({ path: index.jobs.get(node.name).path, ...call }) };
      return this.jobNode(call.target, [...node.ancestry, node.name], call.kind, index, graph);
    });
  }
  jobNode(name, ancestry, kind, index, graph) {
    const cycle = ancestry.includes(name);
    const job = index.jobs.get(name);
    return { name, label: kind ? `${kind} ${name}` : name, description: cycle ? 'Zyklus' : `${graph.callers.get(name)?.length || 0} Aufrufer`, ancestry, cycle, kind, expandable: !cycle && Boolean(job?.calls.length), command: job ? locationCommand({ path: job.path, line: 0, start: 0 }) : undefined };
  }
}

function usageLocations(usages) {
  return usages.map(usage => new vscode.Location(vscode.Uri.file(usage.path), new vscode.Range(usage.line, usage.start, usage.line, usage.end)));
}

function liveSymbolReferences(model, document, position) {
  const line = document.lineAt(position.line).text;
  const signal = symbols.findSignalAt(line, position.character);
  const variable = signal ? undefined : symbols.findVariableAt(line, position.character);
  const found = signal || variable;
  if (!found) return undefined;
  const currentIndex = buildProjectIndex([{ path: document.uri.fsPath, text: document.getText() }], studioScope.deviceFor(document.uri) || {});
  const currentMap = signal ? currentIndex.signals : currentIndex.variables;
  const indexedMap = signal ? model.index.signals : model.index.variables;
  const key = signal ? signal.signal : variable.variable;
  const current = currentMap.get(key)?.usages || [];
  const usages = currentProjectUsages(indexedMap.get(key)?.usages, current, document.uri.fsPath);
  return { usages, range: new vscode.Range(position.line, found.start, position.line, found.end) };
}

async function readJbiFiles(rootUri) {
  const files = [];
  async function visit(directory) {
    const entries = await vscode.workspace.fs.readDirectory(directory);
    entries.sort(([left], [right]) => left.localeCompare(right, undefined, { numeric: true }));
    for (const [name, type] of entries) {
      if (type === vscode.FileType.Directory) {
        if (!require('./studio-project').EXCLUDED.has(name.toLowerCase())) await visit(vscode.Uri.joinPath(directory, name));
      } else if (type === vscode.FileType.File && /\.jbi$/i.test(name)) {
        const uri = vscode.Uri.joinPath(directory, name);
        files.push({ path: uri.fsPath, text: (await vscode.workspace.openTextDocument(uri)).getText() });
      }
    }
  }
  await visit(rootUri);
  return files;
}

function registerProjectFeatures(context, selector) {
  const model = new ProjectModel();
  const documentModels = new Map();
  async function forDocument(document) {
    if (!studioProject.data) { await model.ensureReady(); return model; }
    const key = studioScope.keyFor(vscode, document.uri);
    if (!documentModels.has(key)) { const scoped = new ProjectModel(document.uri); documentModels.set(key, scoped); context.subscriptions.push(scoped.changed); }
    const scoped = documentModels.get(key); await scoped.ensureReady(); return scoped;
  }
  const projectDiagnostics = vscode.languages.createDiagnosticCollection('yaskawa-inform-project');
  const projectTree = new ProjectTreeProvider(model);
  const graphTree = new JobGraphProvider(model);
  const unnamedSymbolsTree = new UnnamedSymbolsProvider(model);
  context.subscriptions.push(model.changed, projectDiagnostics, vscode.window.registerTreeDataProvider('inform.projectExplorer', projectTree), vscode.window.registerTreeDataProvider('inform.unnamedSymbols', unnamedSymbolsTree), vscode.window.registerTreeDataProvider('inform.jobGraph', graphTree));
  context.subscriptions.push(vscode.commands.registerCommand('inform.refreshProjectIndex', async () => {
    await model.refresh();
    vscode.window.showInformationMessage(`INFORM-Projektindex aktualisiert: ${model.index.jobs.size} Jobs, ${model.index.variables.size} Variablen/Positionen und ${model.index.signals.size} Signale/Register.`);
  }));
  context.subscriptions.push(vscode.commands.registerCommand('inform.showUnnamedSymbols', async () => {
    await model.ensureReady();
    await vscode.commands.executeCommand('workbench.view.extension.inform');
    await vscode.commands.executeCommand('inform.unnamedSymbols.focus');
  }));
  context.subscriptions.push(vscode.commands.registerCommand('inform.showSymbolReferences', async (uriValue, line, character) => {
    const uri = vscode.Uri.parse(String(uriValue));
    const document = await vscode.workspace.openTextDocument(uri);
    const model = await forDocument(document);
    const position = new vscode.Position(Number(line), Number(character));
    const references = liveSymbolReferences(model, document, position);
    if (!references) return;
    const command = referenceSearchCommand(uri, references.range.start, usageLocations(references.usages));
    await vscode.commands.executeCommand(command.command, ...command.arguments);
  }));
  context.subscriptions.push(vscode.commands.registerCommand('inform.openIndexedLocation', async (filePath, line, character) => {
    const document = await vscode.workspace.openTextDocument(vscode.Uri.file(filePath));
    const editor = await vscode.window.showTextDocument(document);
    editor.selection = new vscode.Selection(line, character, line, character);
    editor.revealRange(new vscode.Range(line, character, line, character));
  }));
  context.subscriptions.push(vscode.commands.registerCommand('inform.showJobGraph', async sourceUri => {
    const workspaceFolder = studioScope.sourceFolder(vscode) || vscode.workspace.workspaceFolders?.[0];
    if (!workspaceFolder) { vscode.window.showWarningMessage('Öffne zuerst ein INFORM-Projekt.'); return; }
    const sourceSelection = sourceUri ? [sourceUri] : await vscode.window.showOpenDialog({ title: 'Quellordner für den INFORM Job-Abhängigkeitsgraph', defaultUri: workspaceFolder.uri, canSelectFolders: true, canSelectFiles: false, canSelectMany: false });
    if (!sourceSelection?.[0]) return;
    const source = sourceSelection[0];
    let files;
    try { files = await readJbiFiles(source); }
    catch (error) { vscode.window.showErrorMessage(`INFORM-Quellordner konnte nicht gelesen werden: ${error.message}`); return; }
    if (!files.length) { vscode.window.showWarningMessage('Im gewählten Quellordner wurden keine JBI-Dateien gefunden.'); return; }
    const index = visibleJobIndex(buildProjectIndex(files, file => studioScope.deviceFor(vscode.Uri.file(file.path)) || {}), studioProject);
    const graph = analyzeJobGraph(index, vscode.workspace.getConfiguration('inform').get('project.entryJobs', []));
    const panel = vscode.window.createWebviewPanel('informJobGraph', `INFORM Jobgraph · ${path.basename(source.fsPath)}`, vscode.ViewColumn.Beside, { enableScripts: true });
    const nonce = Math.random().toString(36).slice(2);
    panel.webview.html = generateJobGraphHtml(index, graph, nonce, source.fsPath);
    panel.webview.onDidReceiveMessage(async message => {
      const job = index.jobs.get(String(message?.name || '').toUpperCase());
      if (job) await vscode.commands.executeCommand('inform.openIndexedLocation', job.path, 0, 0);
    }, undefined, context.subscriptions);
  }));
  context.subscriptions.push(vscode.commands.registerCommand('inform.generateDocumentation', async () => {
    const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
    if (!workspaceFolder) { vscode.window.showWarningMessage('Öffne zuerst ein INFORM-Projekt.'); return; }
    const sourceSelection = await vscode.window.showOpenDialog({ title: 'Quellordner mit den zu dokumentierenden INFORM-Jobs', defaultUri: workspaceFolder.uri, canSelectFolders: true, canSelectFiles: false, canSelectMany: false });
    if (!sourceSelection?.[0]) return;
    const source = sourceSelection[0];
    let files;
    try { files = await readJbiFiles(source); }
    catch (error) { vscode.window.showErrorMessage(`INFORM-Quellordner konnte nicht gelesen werden: ${error.message}`); return; }
    if (!files.length) { vscode.window.showWarningMessage('Im gewählten Quellordner wurden keine JBI-Dateien gefunden.'); return; }
    await model.refresh();
    const config = vscode.workspace.getConfiguration('inform');
    const project = buildDocumentationProject(files, model.aliases, {
      entryJobs: config.get('project.entryJobs', []),
      profile: config.get('controller.profile', 'yrc1000micro'),
      languageLevel: config.get('controller.languageLevel', 'expanded'),
      installedOptions: config.get('controller.installedOptions', []),
      instructionOptions: file => studioScope.deviceFor(vscode.Uri.file(file.path)) || {},
      nameCoverage: model.nameCoverage
    });
    const targetSelection = await vscode.window.showOpenDialog({ title: 'Zielordner für INFORM-Projektdokumentation', defaultUri: source, canSelectFolders: true, canSelectFiles: false, canSelectMany: false });
    if (!targetSelection?.[0]) return;
    const target = targetSelection[0];
    const modelData = project.model;
    const outputs = [
      { name: 'inform-project.md', bytes: Buffer.from(documentation.generateMarkdown(modelData) + '\n', 'utf8') },
      { name: 'inform-project.html', bytes: Buffer.from(documentation.generateHtml(modelData), 'utf8') },
      { name: 'inform-project.pdf', bytes: documentation.generatePdf(modelData) }
    ];
    const existing = [];
    for (const output of outputs) try { await vscode.workspace.fs.stat(vscode.Uri.joinPath(target, output.name)); existing.push(output.name); } catch (error) { if (error?.code !== 'FileNotFound') { vscode.window.showErrorMessage(`Dokumentationsziel konnte nicht geprüft werden: ${error.message}`); return; } }
    const summary = `${files.length} JBI-Dateien aus ${source.fsPath}: ${modelData.jobs.length} Jobs, ${modelData.variables.length} Variablen, ${modelData.positions.length} Positionen, ${modelData.diagnostics.length} Diagnosen`;
    const action = existing.length ? await vscode.window.showWarningMessage(`${summary}. ${existing.join(', ')} existieren bereits. Dokumentation überschreiben?`, { modal: true }, 'Überschreiben') : await vscode.window.showInformationMessage(`${summary}. Markdown, HTML und PDF erzeugen?`, { modal: true }, 'Erzeugen');
    if (!['Überschreiben', 'Erzeugen'].includes(action)) return;
    try {
      await vscode.workspace.fs.createDirectory(target);
      for (const output of outputs) await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(target, output.name), output.bytes);
    } catch (error) { vscode.window.showErrorMessage(`Dokumentation konnte nicht vollständig geschrieben werden: ${error.message}`); return; }
    vscode.window.showInformationMessage(`INFORM-Projektdokumentation erzeugt: ${outputs.map(output => output.name).join(', ')}.`);
  }));

  const updateDiagnostics = () => {
    projectDiagnostics.clear();
    const grouped = new Map();
    const controllerConfig = vscode.workspace.getConfiguration('inform').get('controller', {});
    const profileLabel = String(controllerConfig.profile || 'yrc1000micro').toLowerCase() === 'yrc1000' ? 'YRC1000' : 'YRC1000micro';
    const contextLabel = `[${profileLabel}/${String(controllerConfig.languageLevel || 'expanded').toUpperCase()}]`;
    const ruleConfig = vscode.workspace.getConfiguration('inform').get('diagnostics.rules', {});
    const severityMap = { error: vscode.DiagnosticSeverity.Error, warning: vscode.DiagnosticSeverity.Warning, info: vscode.DiagnosticSeverity.Information };
    const add = (job, line, start, end, message, severity, code) => {
      if (ruleConfig?.[code] === 'off') return;
      const target = model.index.jobs.get(job); if (!target) return;
      const uri = vscode.Uri.file(target.path); const list = grouped.get(uri.toString()) || { uri, diagnostics: [] };
      const configuredSeverity = severityMap[ruleConfig?.[code]] ?? severity;
      const diagnostic = new vscode.Diagnostic(new vscode.Range(line, start, line, end), `${contextLabel} ${message}`, configuredSeverity); diagnostic.source = 'INFORM Project'; diagnostic.code = code; list.diagnostics.push(diagnostic); grouped.set(uri.toString(), list);
    };
    for (const missing of model.index.missingJobs) add(missing.source, missing.line, missing.start, missing.end, `Zieljob ${missing.target} fehlt.`, vscode.DiagnosticSeverity.Error, 'missing-job');
    for (const name of model.graph.unreachable) add(name, 0, 0, 1, `Job ${name} ist von keinem konfigurierten Einstieg erreichbar.`, vscode.DiagnosticSeverity.Warning, 'unreachable-job');
    for (const cycle of model.graph.cycles) add(cycle[0], 0, 0, 1, `Rekursiver Jobzyklus: ${cycle.join(' → ')}.`, vscode.DiagnosticSeverity.Warning, 'recursive-job');
    for (const entry of grouped.values()) projectDiagnostics.set(entry.uri, entry.diagnostics);
  };
  context.subscriptions.push(model.changed.event(updateDiagnostics));

  const watcher = vscode.workspace.createFileSystemWatcher('**/*.{jbi,JBI}');
  const symbolMapWatcher = vscode.workspace.createFileSystemWatcher('**/.inform-symbols.json');
  const documentationWatcher = vscode.workspace.createFileSystemWatcher('**/{[Dd][Oo][Kk][Uu],[Dd][Oo][Kk][Ss]}/**');
  const refreshDocuments = () => model.changed.fire();
  context.subscriptions.push(documentationWatcher, documentationWatcher.onDidCreate(refreshDocuments), documentationWatcher.onDidDelete(refreshDocuments));
  const refresh = async () => {
    for (const scoped of documentModels.values()) scoped.refreshState.initialized = false;
    const key = studioScope.keyFor(vscode);
    try { await model.refresh(); if (key !== studioScope.keyFor(vscode)) await model.refresh(); }
    catch (error) { vscode.window.showErrorMessage(`Projektindex: ${error.message}`); }
  };
  studioProject.on('change', refresh);
  context.subscriptions.push({ dispose: () => studioProject.off('change', refresh) });
  context.subscriptions.push(watcher, watcher.onDidCreate(refresh), watcher.onDidChange(refresh), watcher.onDidDelete(refresh), symbolMapWatcher, symbolMapWatcher.onDidCreate(refresh), symbolMapWatcher.onDidChange(refresh), symbolMapWatcher.onDidDelete(refresh), vscode.workspace.onDidChangeConfiguration(event => { if (event.affectsConfiguration('inform.project') || event.affectsConfiguration('inform.controller') || event.affectsConfiguration('inform.diagnostics.rules')) refresh(); }));

  context.subscriptions.push(vscode.languages.registerReferenceProvider(selector, {
    async provideReferences(document, position) {
      const comment = commentStart(document.lineAt(position.line).text);
      if (comment >= 0 && position.character >= comment) return [];
      const model = await forDocument(document);
      const references = liveSymbolReferences(model, document, position);
      if (references) return usageLocations(references.usages);
      const range = document.getWordRangeAtPosition(position, /[A-Za-z0-9_$-]+/);
      const name = range && document.getText(range).toUpperCase();
      if (name && model.index.jobs.has(name)) return (model.graph.callers.get(name) || []).map(call => {
        const source = model.index.jobs.get(call.source); return new vscode.Location(vscode.Uri.file(source.path), new vscode.Range(call.line, call.start, call.line, call.end));
      });
      return [];
    }
  }));

  context.subscriptions.push(vscode.languages.registerCodeLensProvider(selector, {
    onDidChangeCodeLenses: model.changed.event,
    async provideCodeLenses(document) {
      const model = await forDocument(document);
      const name = symbols.jobNameFromText(document.getText(), document.uri.fsPath).toUpperCase();
      const job = model.index.jobs.get(name); if (!job) return [];
      return [new vscode.CodeLens(new vscode.Range(0, 0, 0, 0), { title: `${model.graph.callers.get(name)?.length || 0} Aufrufer · ${job.calls.length} Aufrufe`, command: 'inform.showJobGraph' })];
    }
  }));

  context.subscriptions.push(vscode.languages.registerHoverProvider(selector, {
    async provideHover(document, position) {
      const model = await forDocument(document);
      const references = liveSymbolReferences(model, document, position);
      if (!references) return undefined;
      const count = references.usages.length;
      const argumentsJson = encodeURIComponent(JSON.stringify([document.uri.toString(), position.line, references.range.start.character]));
      const markdown = new vscode.MarkdownString(`**Projektverweise:** [${count} Verweis${count === 1 ? '' : 'e'} anzeigen](command:inform.showSymbolReferences?${argumentsJson})`);
      markdown.isTrusted = true;
      return new vscode.Hover(markdown, references.range);
    }
  }));

  refresh();
}

module.exports = { registerProjectFeatures };
