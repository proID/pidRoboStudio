'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { IdeBridge } = require('./mcp-bridge');
const { TOOLS, validateCall } = require('./mcp-contract');
const { localFiles, atomicJson } = require('./studio-project');
const { hash } = require('./studio-service');
const { decodeVarname } = require('./varname-import');
const { semantics, dependencies } = require('./studio-analysis');
const { readModel } = require('./robot-model');
const { HsesRobot, CATALOG, encode } = require('./hses-robot');

function createMcpTools({ project, vscode, session, service, dirty, robotTools, plans, comparisons, requireOnline, pause, showTab, preview, viewerRequest }) {
  return async function invoke(input, signal) {
    if (input?.kind === 'resource') {
      const name = { 'pidrobostudio://project': 'project_info', 'pidrobostudio://hses/catalog': 'hses_catalog' }[input.uri];
      if (!name) throw new Error('Unbekannte MCP-Ressource.');
      input = { kind: 'tool', name, args: {} };
    }
    if (input?.kind !== 'tool') throw new Error('Ungültiger MCP-Auftrag.');
    const { name, args } = input;
    validateCall(name, args);
    const root = project.root, d = args.deviceId ? project.device(args.deviceId) : undefined;
    if (args.deviceId && !d) throw new Error('Gerät nicht im geöffneten Projekt.');
    const guard = () => {
      if (signal?.aborted) throw new Error('MCP-Auftrag abgebrochen.');
      if (!vscode.workspace.isTrusted || !root || project.root !== root || (d && project.device(d.id) !== d)) throw new Error('Projekt oder Gerät geändert; Auftrag verworfen.');
    };
    const writeGuard = () => { guard(); if (d.readOnly !== false) throw new Error('Gerät ist nur lesend freigegeben.'); if (project.device() !== d) throw new Error('Das Zielgerät muss in der IDE ausgewählt sein.'); };
    const confirm = async (title, detail) => {
      guard(); const answer = await vscode.window.showWarningMessage(`KI-Auftrag · ${title}`, { modal: true, detail }, 'Bestätigen'); guard(); return answer === 'Bestätigen';
    };
    const abort = () => { if (name.startsWith('viewer_')) return; pause(); if (d) session(d).cancel(); };
    signal?.addEventListener('abort', abort, { once: true });
    try {
      guard();
      if (name === 'project_info') return { name: project.data.name, root, activeId: project.activeId, devices: project.data.devices.map(device => ({ ...device, connection: session(device).snapshot() })), policy: 'Änderungen nur nach IDE-Bestätigung; readOnly sperrt Roboter-Schreiben.' };
      if (name === 'hses_catalog') return CATALOG;
      if (name.startsWith('viewer_')) {
        if (project.device() !== d) throw new Error('Das Zielgerät muss in der IDE ausgewählt sein.');
        if (!viewerRequest) throw new Error('3D-Anbindung nicht verfügbar.');
        const result = await viewerRequest(name, args, signal); guard(); return result;
      }
      const dir = project.folder(d), current = session(d), svc = service(d);
      const online = () => { guard(); requireOnline(current); };
      const run = (label, fn) => { online(); return current.run(label, (client, abortSignal) => { guard(); return fn(client, abortSignal); }); };
      const local = async () => {
        const file = (await localFiles(dir)).get(args.name); if (!file) throw new Error('Datei nicht im Geräteprojekt.');
        if ((await fs.stat(file)).size > 512000) throw new Error('Datei zu groß für MCP (500 KiB).');
        const bytes = await svc.readLocal(file); guard(); return { file, bytes };
      };
      switch (name) {
        case 'project_list_files': return { files: [...(await localFiles(dir, args.types)).keys()] };
        case 'project_read_file': { const { bytes } = await local(); return { name: args.name, sha256: hash(bytes), ...decodeVarname(bytes), bytes: bytes.length, source: 'saved-file' }; }
        case 'project_analyze_file': { const { bytes } = await local(); return { name: args.name, sha256: hash(bytes), analysis: semantics(args.name, bytes) }; }
        case 'project_edit_file': {
          const { file, bytes } = await local(); if (hash(bytes) !== args.expectedHash) throw new Error('Datei seit dem Lesen verändert. Neu lesen und Vorschlag erneuern.');
          let before; try { before = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { throw new Error('KI-Bearbeitung benötigt UTF-8/ASCII. Andere Codierung zuerst ausdrücklich in der IDE konvertieren.'); }
          if (bytes.includes(0) || args.text.includes('\0')) throw new Error('Binärdateien können nicht mit project_edit_file bearbeitet werden.');
          const bom = bytes.subarray(0, 3).equals(Buffer.from([239, 187, 191]));
          const after = Buffer.from((bom && !args.text.startsWith('\uFEFF') ? '\uFEFF' : '') + args.text);
          if (after.length > 512000) throw new Error('Vorschlag überschreitet 500 KiB.');
          await preview(`KI-Vorschlag · ${d.name} · ${args.name}`, before, args.text);
          if (!await confirm(`${args.name} lokal ersetzen?`, `Gerät: ${d.name} (${d.host})\nDatei: ${file}\nBisher: ${args.expectedHash}\nVorschlag: ${hash(after)}\nDie geöffnete Vergleichsansicht zeigt den vollständigen Inhalt. Es erfolgt kein Upload.`)) return { state: 'cancelled' };
          const check = async () => { guard(); if (dirty(file) || (await localFiles(dir)).get(args.name) !== file || hash(await fs.readFile(file)) !== args.expectedHash) throw new Error('Datei seit der Vorschau geändert oder ungespeichert.'); };
          await check();
          const backupDir = path.join(svc.storage, 'mcp-edits'); await fs.mkdir(backupDir, { recursive: true });
          const id = crypto.randomUUID(), backup = path.join(backupDir, `${id}.original`), temp = path.join(path.dirname(file), `.pid-mcp-${id}.tmp`);
          await fs.writeFile(backup, bytes, { flag: 'wx' });
          const record = { id, tool: name, name: args.name, deviceId: d.id, file, beforeHash: args.expectedHash, afterHash: hash(after), backup, at: new Date().toISOString(), state: 'approved' };
          await atomicJson(path.join(backupDir, `${id}.json`), record);
          try { await fs.writeFile(temp, after, { flag: 'wx' }); await check(); await fs.rename(temp, file); record.state = 'applied'; }
          catch (e) { record.state = 'failed'; record.error = e.message; throw e; }
          finally { await fs.unlink(temp).catch(e => { if (e.code !== 'ENOENT') throw e; }); await atomicJson(path.join(backupDir, `${id}.json`), record); }
          return { state: 'applied-local', name: args.name, sha256: hash(after), backup };
        }
        case 'robot_connect': if (vscode.env.remoteName) throw new Error('Lokales IDE-Fenster erforderlich.'); await current.connect(); guard(); return current.snapshot();
        case 'robot_disconnect': pause(); current.disconnect(); return current.snapshot();
        case 'robot_read': {
          const request = encode(args.operation, args.args, d.profile); if (request.write) throw new Error('robot_read erlaubt ausschließlich Leseoperationen.');
          return await run('MCP lesen', (_, abortSignal) => new HsesRobot({ ...d, readOnly: true }).execute(args.operation, args.args, { signal: abortSignal }));
        }
        case 'robot_list_files': return { names: [...await run('MCP Dateiliste', (client, abortSignal) => svc.list(client, args.types, abortSignal))] };
        case 'robot_compare': {
          const report = await run('MCP Vergleich', (client, abortSignal) => svc.compare(client, args.types, abortSignal)); comparisons.set(d.id, report); if (project.device() === d) showTab('compare'); return report;
        }
        case 'robot_download': return await run('MCP Download', async (client, abortSignal) => {
          const available = await svc.list(client, args.types, abortSignal), names = args.names || [...available];
          if (names.some(n => !available.has(n))) throw new Error('Datei außerhalb der Online-Auswahl.');
          const locals = await localFiles(dir), expected = new Map();
          for (const n of names) if (locals.has(n)) expected.set(n, hash(await svc.readLocal(locals.get(n))));
          if (!await confirm(`${names.length} Datei(en) vom Roboter laden?`, `Quelle: ${d.name} (${d.host}:${d.port})\nZiel: ${dir}\n${expected.size} vorhandene Dateien werden gesichert und ersetzt.\n${names.join('\n')}`)) return { state: 'cancelled' };
          guard(); const report = await svc.download(client, names, abortSignal, expected); comparisons.delete(d.id); return report;
        });
        case 'robot_prepare_upload': {
          plans.delete(d.id); const related = await dependencies(dir, args.names);
          const plan = await run('MCP Upload vorbereiten', (client, abortSignal) => svc.prepare(client, args.names, abortSignal)); plan.dependencies = related; plans.set(d.id, plan); if (project.device() === d) showTab('plan'); return plan;
        }
        case 'robot_apply_upload': {
          writeGuard(); online(); const plan = plans.get(d.id);
          if (!plan || plan.id !== args.planId || plan.state !== 'prepared') throw new Error('Kein passender aktueller Transferplan.');
          // Open every changed file as a read-only diff before the final modal.
          for (const item of plan.files) if (item.state !== 'unchanged') await preview(`KI-Upload · ${d.name} · ${item.name}`, item.existed ? decodeVarname(await fs.readFile(item.backup)).text : '', decodeVarname(await fs.readFile(item.payload)).text);
          const detail = `Ziel: ${d.name} (${d.host}:${d.port})\nPlan: ${plan.id}\n` + plan.files.map(f => `${f.name}: ${f.state} · ${f.check.summary} · ${f.check.diagnostics.length} Warnungen`).join('\n') + `\nFehlende Unterjobs: ${plan.dependencies?.missing.map(m => m.target).join(', ') || 'keine'}\nNicht ausgewählte Unterjobs: ${plan.dependencies?.added.join(', ') || 'keine'}`;
          if (!await confirm('Vorbereiteten Transfer auf Roboter ausführen?', detail)) return { state: 'cancelled', planId: plan.id };
          writeGuard(); const result = await run('MCP Upload', (client, abortSignal) => svc.apply(client, plan, abortSignal)); comparisons.delete(d.id); showTab('history'); return result || plan;
        }
        case 'robot_command':
        case 'robot_delete_job': {
          writeGuard(); online();
          if (name === 'robot_command' && !encode(args.operation, args.args, d.profile).write) throw new Error('Für Lesen robot_read verwenden.');
          const tab = await robotTools.handle({ action: name === 'robot_command' ? 'hsesExecute' : 'hsesDelete', operation: args.operation, args: args.args, name: args.name, source: 'mcp' }, d);
          guard(); showTab(tab); return robotTools.view(d).result || { state: 'cancelled' };
        }
        case 'robot_model': { const model = await readModel(dir); if (!model) return { imported: false }; const { assets, urdf, ...metadata } = model; return metadata; }
        default: throw new Error('Unbekanntes MCP-Werkzeug.');
      }
    } finally { signal?.removeEventListener('abort', abort); }
  };
}

function createStudioMcp(options) {
  const { project, vscode, context, publish, withOperation } = options;
  const invoke = createMcpTools(options);
  let bridge, boundRoot, closing = Promise.resolve();
  function view() { return { ...bridge?.view(), tools: TOOLS.map(t => ({ name: t.name, readOnly: t.annotations.readOnlyHint })) }; }
  async function stop() { const old = bridge; bridge = undefined; boundRoot = undefined; closing = closing.catch(() => {}).then(() => old?.stop()); await closing; publish(); }
  async function start() {
    await closing;
    if (!vscode.workspace.isTrusted || !project.root || vscode.env.remoteName) throw new Error('MCP benötigt ein geöffnetes, vertrauenswürdiges lokales Studio-Projekt.');
    if (bridge) return bridge.file;
    boundRoot = project.root;
    const file = path.join(context.globalStorageUri.fsPath, 'mcp', hash(Buffer.from(boundRoot)).slice(0, 24), 'connection.json');
    const candidate = new IdeBridge({ file, changed: () => publish(), invoke: (input, signal) => {
      if (boundRoot !== project.root) throw new Error('MCP-Projekt nicht mehr aktuell.');
      return withOperation(() => invoke(input, signal));
    } });
    bridge = candidate;
    try {
      await candidate.start();
      if (bridge !== candidate) { await candidate.stop(); throw new Error('MCP-Start abgebrochen.'); }
      publish(); return file;
    } catch (e) { if (bridge === candidate) { bridge = undefined; boundRoot = undefined; } throw e; }
  }
  async function config() {
    const file = await start();
    return { mcpServers: { pidRoboStudio: { command: process.execPath, args: [path.join(context.extensionUri.fsPath, 'src', 'vendor', 'mcp-server.cjs'), '--connection', file], env: { ELECTRON_RUN_AS_NODE: '1' } } } };
  }
  async function handle(input) {
    if (!input.action.startsWith('mcp')) return;
    if (input.action === 'mcpStart') await start();
    else if (input.action === 'mcpStop') await stop();
    else if (input.action === 'mcpConfig') { const doc = await vscode.workspace.openTextDocument({ language: 'json', content: JSON.stringify(await config(), null, 2) }); await vscode.window.showTextDocument(doc); }
    else throw new Error('Unbekannte MCP-Aktion.');
    return 'mcp';
  }
  return { view, start, stop, config, handle, cancel() { bridge?.cancel(); }, dispose() { stop().catch(() => {}); } };
}
module.exports = { createMcpTools, createStudioMcp };
