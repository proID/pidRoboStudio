'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { HsesRobot, encode } = require('./hses-robot');
const { symbolAddress, symbolWrite, readSymbol } = require('./symbol-values');
const { writableWatches, prepareWatchWrites } = require('./watch-write');
const { atomicJson } = require('./studio-project');
const { randomUUID } = require('node:crypto');
const {readViewerJob}=require('./viewer-job');
const {SIGNAL_LAMPS}=require('./robot-signal-lamps');
const { HsesMonitor, watchList } = require('./hses-monitor');
const { StudioStore, exportArchive, importArchive, restoreArchiveBaselines } = require('./studio-store');
const { inspectProject, pathPreview, semanticDiff } = require('./studio-analysis');
const { SignalTrace, readTrace, waitHelp } = require('./studio-trace');
const { searchHelp, template, importPreview, simulationBundle } = require('./studio-assistance');
const { localFiles, dataFile } = require('./studio-project');
const { hash } = require('./studio-service');
const { canonicalVariable } = require('./symbol-map');
const { format } = require('./language-service');
const { LivePoller, pollInterval } = require('./studio-polling');

function createEngineering({ project, vscode, context, service, session, dirty, publish, busy, foregroundBusy = () => false, requireOnline, comparison, refreshProject, snapshot, robotFactory = device => new HsesRobot(device), monitorFactory = device => new HsesMonitor(device), poller, monitorInterval = () => 1000, now = Date.now }) {
  const states = new Map(); let epoch = 0;
  const ownPoller = !poller; poller ||= new LivePoller({ busy });
  let lastEditor = vscode.window.activeTextEditor;
  const editorSubscription = vscode.window.onDidChangeActiveTextEditor?.(editor => { if (editor?.document.languageId === 'yaskawa-inform') lastEditor = editor; });
  const get = device => { if (!states.has(device.id)) states.set(device.id, { device, generation: 0, enabled: false, watches: device.watches || [], monitor: monitorFactory(device), sample: { quality: 'unknown', values: [] } }); return states.get(device.id); };
  const unknown = reason => ({ at: new Date().toISOString(), quality: 'unknown', values: [], errors: { connection: reason } });
  function pauseDiagnostics(device) { if (!device) epoch++; for (const [id, state] of states) { if (device && id !== device.id) continue; state.generation++; state.enabled = false; state.sample = unknown('Diagnose angehalten'); state.waits = []; state.trace?.stop(); } }
  function stopCatalog(state) { state.catalogGeneration = (state.catalogGeneration || 0) + 1; state.catalogVisible = false; state.catalogKeys = []; state.symbolValues = {}; }
  function pause(device) { pauseDiagnostics(device); for (const [id, state] of states) if (!device || id === device.id) stopCatalog(state); }
  function reset() { pause(); states.clear(); }
  function setVisible(device, visible, {signalLamps=false} = {}) {
    if (!visible) { pauseDiagnostics(); return; }
    const devices = (Array.isArray(device) ? device : [device]).filter(d => d && session(d).connected);
    const ids = new Set(devices.map(d => d.id));
    for (const [id, state] of states) if (state.enabled && !ids.has(id)) pauseDiagnostics(state.device);
    for (const d of devices) { const state = get(d);state.signalLamps=signalLamps; if (!state.enabled) { state.enabled = true; state.next = 0; } }
  }
  function setCatalogVisible(device, visible, tab) {
    for (const [id, state] of states) if ((!visible || id !== device?.id) && state.catalogVisible) stopCatalog(state);
    if (visible && device) { const state = get(device); if (state.catalogTab !== tab || state.catalogRoot !== project.root || state.catalogDevice !== device) { stopCatalog(state); state.catalogTab = tab; state.catalogRoot = project.root; state.catalogDevice = device; } state.catalogVisible = true; }
  }
  function setVisibleSymbols(device, { keys, tab }) {
    if (!device || project.device() !== device || !['variables', 'ios'].includes(tab) || !Array.isArray(keys) || keys.length > 256 || keys.some(key => typeof key !== 'string')) return false;
    const state = get(device); if (!state.catalogVisible || state.catalogRoot !== project.root || state.catalogDevice !== device) return false;
    if (state.catalogTab && state.catalogTab !== tab) return false;
    const variableTypes = new Set(['B', 'I', 'D', 'R', 'S', 'P', 'BP', 'EX']);
    const allowed = new Set((state.symbols?.rows || []).filter(row => row.readable && variableTypes.has(row.type) === (tab === 'variables')).map(row => row.key));
    const next = [...new Set(keys)].filter(key => allowed.has(key));
    if (JSON.stringify(next) === JSON.stringify(state.catalogKeys || [])) return false;
    state.catalogGeneration = (state.catalogGeneration || 0) + 1;
    state.catalogKeys = next; state.catalogNext = 0; state.catalogCursor = 0;
    state.symbolValues = Object.fromEntries(Object.entries(state.symbolValues || {}).filter(([key]) => next.includes(key)));
    return true;
  }
  function view(device) {
    if (!device) return {};
    const state = get(device); const sample = state.sample?.finished && Date.now() - Date.parse(state.sample.finished) > Math.max(5000, pollInterval(monitorInterval(),1000)*3) ? unknown('Werte veraltet') : state.sample;
    const intervalMs = pollInterval(monitorInterval(), 1000);
    const symbolValues = Object.fromEntries(Object.entries(state.symbolValues || {}).map(([key, value]) => [key, now() - Date.parse(value.at) > Math.max(5000, intervalMs * 3) ? { ...value, quality: 'unknown', reason: 'Wert veraltet' } : value]));
    return { signalLampDefinitions:SIGNAL_LAMPS, enabled: state.enabled, watches: state.watches, writableWatches: writableWatches(state.watches, device.profile), writeResult: state.writeResult, sample, activeJob: state.activeJob, trace: state.trace?.summary(), playback: state.playback, symbolValues, symbolPolling: { enabled: !!state.catalogVisible && !!session(device).connected, count: state.catalogKeys?.length || 0, intervalMs }, symbols: state.symbols, inspection: state.inspection, projection: state.projection, baseline: state.baseline, help: state.help, waits: sample.quality === 'unknown' ? [] : state.waits, semantic: state.semantic?.reportId === comparison?.(device.id)?.id ? state.semantic : undefined };
  }
  function cachedPositionValues(device) {
    const state = states.get(device.id);
    if (!state || project.device() !== device || state.catalogRoot !== project.root || state.catalogDevice !== device || !session(device).connected) return {};
    const maxAge = Math.max(5000, pollInterval(monitorInterval(), 1000) * 3);
    return Object.fromEntries(Object.entries(state.symbolValues || {}).filter(([key, sample]) =>
      /^P\d+$/.test(key) && sample.quality !== 'unknown' && sample.value &&
      Number.isFinite(Date.parse(sample.at)) && now() - Date.parse(sample.at) >= 0 && now() - Date.parse(sample.at) <= maxAge
    ).map(([key, sample]) => [key, { ...sample, quality: 'good', value: structuredClone(sample.value) }]));
  }
  async function positionHeaderValues(device, keys = []) {
    const values = cachedPositionValues(device), root = project.root;
    const current = () => project.root === root && project.device() === device && session(device).connected;
    const missing = [...new Set(keys)].filter(key => /^P\d{1,5}$/.test(key) && !values[key]);
    if (!current() || !missing.length || session(device).busy || foregroundBusy()) return values;
    // Read only missing positions through the existing session. A bounded
    // deadline keeps this save participant within VS Code's save-time budget.
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 800);
    try {
      await session(device).run('Positionsheader: Punktdaten lesen', async (_, signal) => {
        const abort = () => controller.abort();
        signal?.addEventListener('abort', abort, { once: true });
        if (signal?.aborted) controller.abort();
        try {
          const robot = robotFactory(device);
          for (const key of missing) {
            if (!current() || controller.signal.aborted) break;
            const value = await readSymbol(robot, key, controller.signal);
            if (!current() || controller.signal.aborted) break;
            values[key] = { value, quality: 'good', at: new Date(now()).toISOString() };
          }
        } finally { signal?.removeEventListener('abort', abort); }
      });
    } catch { /* Unread points remain unresolved; local sources can still resolve them. */ }
    finally { clearTimeout(timer); }
    return current() ? values : {};
  }
  async function sample(device, background = false) {
    const state = get(device), generation = epoch, deviceGeneration = state.generation, root = project.root, start = Date.now(), intervalMs = pollInterval(monitorInterval(),1000);
    const current = () => generation === epoch && deviceGeneration === state.generation && project.root === root && session(device).connected;
    state.next = start + intervalMs;
    try {
      const result = await session(device).run('Live-Diagnose lesen', (_, signal) => state.monitor.sample(state.watches, signal, {signalLamps:!!state.signalLamps}), { background });
      if (!current()) return;
      let aliases = {};
      try { aliases = JSON.parse(await fs.readFile(path.join(project.folder(device), '.inform-symbols.json'), 'utf8')); } catch { /* Optional names. */ }
      for (const value of result.values) {
        const entries = value.key.includes('#') ? aliases.signals || {} : aliases.globals || {};
        const match = Object.entries(entries).find(([key]) => (key.includes('#') ? key : canonicalVariable(key)) === value.key);
        value.name = typeof match?.[1] === 'string' ? match[1] : match?.[1]?.name;
      }
      if (!current()) return;
      const activeJob=await readViewerJob(project.folder(device),result.job?.name,state.activeJob);
      if (!current()) return;
      state.activeJob=activeJob;
      state.sample = { ...result, intervalMs, durationMs: Date.now()-start, actualIntervalMs: state.lastStart === undefined ? undefined : start-state.lastStart };
      state.lastStart = start;
      if(result.quality==='unknown')state.next=Date.now()+5000;
      const job = state.inspection?.jobs.find(item => item.name === result.job?.name);
      state.waits = job ? waitHelp(job, result.values) : [];
      await state.trace?.add(result);
    } catch (error) {
      if (!current()) return;
      state.sample = unknown(error.message); state.waits = []; state.next = Date.now() + 5000;
      try { await state.trace?.add(state.sample); } catch (saveError) { state.trace?.stop(); state.sample.errors.recording = saveError.message; }
    }
    publish();
  }
  const nextState = () => [...states.values()].filter(state => state.enabled).sort((a,b) => (a.next || 0) - (b.next || 0))[0];
  const removePoll = poller.add({ ready: () => !!nextState(), due: () => nextState()?.next || 0,
    run: async () => { const d = nextState()?.device; if (!d) return; if(session(d).connected) await sample(d,true); else { pause(d); publish(); } } });
  async function sampleSymbols(device) {
    const state = get(device), generation = state.catalogGeneration, root = project.root, keys = state.catalogKeys.slice(), start = now();
    const definitions = new Map((state.symbols?.rows || []).map(row => [row.key, row.userGroup]));
    state.catalogNext = start + pollInterval(monitorInterval(), 1000);
    const current = () => state.catalogVisible && generation === state.catalogGeneration && project.root === root && project.device() === device && session(device).connected;
    const cursor = state.catalogCursor || 0, ordered = keys.slice(cursor).concat(keys.slice(0, cursor));
    try {
      const result = await session(device).run('Sichtbare Variablen und I/Os lesen', async (_, signal) => {
        const robot = robotFactory(device), bytes = new Map(), values = {};
        let nextCursor = cursor;
        for (const key of ordered) {
          if (!current() || signal?.aborted) return;
          // A foreground action waits only for the request already on the wire.
          if (foregroundBusy() || (Object.keys(values).length && now() - start >= 500)) break;
          let value;
          try {
            value = await readSymbol(robot, key, signal, definitions.get(key), bytes, afterRead => {
              if (!current() || signal?.aborted) throw new Error('Live-Abfrage nicht mehr aktuell.');
              if (!afterRead && foregroundBusy()) throw Object.assign(new Error('Live-Abfrage für Bedienaktion unterbrochen.'), { deferred: true });
            });
          } catch (error) { if (error.deferred) break; throw error; }
          if (!current() || signal?.aborted) return;
          values[key] = { value, at: new Date(now()).toISOString(), quality: 'good' };
          nextCursor = (keys.indexOf(key) + 1) % keys.length;
        }
        return { values, nextCursor };
      }, { background: true });
      if (!current() || !result) return;
      state.symbolValues = { ...state.symbolValues, ...result.values }; state.catalogCursor = result.nextCursor;
    } catch (error) {
      if (!current()) return;
      const at = new Date(now()).toISOString();
      state.symbolValues = Object.fromEntries(keys.map(key => [key, { quality: 'unknown', reason: error.message, at }]));
      state.catalogNext = now() + 5000;
    }
    publish();
  }
  const removeCatalogPoll = poller.add({
    ready: () => { const device = project.device(), state = device && get(device); return !!state?.catalogVisible && state.catalogRoot === project.root && state.catalogDevice === device && !!state.catalogKeys?.length && !!session(device).connected; },
    due: () => get(project.device()).catalogNext || 0,
    run: () => sampleSymbols(project.device())
  });
  function setSymbolCatalog(state, catalog) {
    // Fresh definitions must never retain values or replies for an old bit range.
    state.catalogGeneration = (state.catalogGeneration || 0) + 1;
    state.symbolRevision = (state.symbolRevision || 0) + 1;
    state.symbolValues = {}; state.catalogKeys = []; state.catalogNext = 0; state.catalogCursor = 0;
    state.symbols = catalog;
  }

  async function folder(title) { const uri = (await vscode.window.showOpenDialog({ title, canSelectFolders: true, canSelectFiles: false, canSelectMany: false }))?.[0]; if (uri && uri.scheme !== 'file') throw new Error('Lokalen Ordner wählen.'); return uri?.fsPath; }
  async function newDirectory(title) { const parent = await folder(title); if (!parent) return; const name = await vscode.window.showInputBox({ title: 'Name des neuen Unterordners', value: `pidRoboStudio-${Date.now()}`, validateInput: value => !/^[A-Za-z0-9_-]{1,80}$/.test(value) ? 'Buchstaben, Ziffern, _ und - verwenden.' : undefined }); return name && path.join(parent, name); }
  async function textPreview(title, content, language = 'json') { await vscode.window.showTextDocument(await vscode.workspace.openTextDocument({ language, content: language === 'json' ? JSON.stringify(content, null, 2) : content }), { preview: true }); }

  async function handle(input, device) {
    const state = device && get(device);
    const store = device && new StudioStore(service(device));
    switch (input.action) {
      case 'demoProject': { const destination = await newDirectory('Übergeordneten Ordner für Demo-Projekt wählen'); if (destination) { await require('./studio-demo').createDemo(destination); await refreshProject(destination); } return 'files'; }
      case 'monitorStart': requireOnline(session(device)); state.enabled = true; await sample(device); return 'diagnostics';
      case 'monitorStop': pause(); publish(); return 'diagnostics';
      case 'monitorRead': requireOnline(session(device)); await sample(device); return 'diagnostics';
      case 'readSymbolValue':
      case 'editSymbolValue': {
        requireOnline(session(device));
        const generation = epoch, root = project.root, editing = input.action === 'editSymbolValue';
        if (editing && device.readOnly !== false) throw new Error('Gerät ist nur lesend freigegeben.');
        const catalog = await require('./studio-symbols').readSymbolCatalog(project.folder(device));
        const row = catalog.rows.find(r => r.key === input.key);
        if (generation !== epoch || project.root !== root || project.device() !== device) throw new Error('Geräteauswahl geändert oder Auftrag abgebrochen.');
        setSymbolCatalog(state, catalog);
        if (!row?.readable || (editing && !row.writable)) throw new Error(row?.reason || 'Adresse nicht lesbar/schreibbar.');
        const symbolRevision = state.symbolRevision;
        const valid = () => { if (generation !== epoch || project.root !== root || project.device() !== device || symbolRevision !== state.symbolRevision) throw new Error('Geräteauswahl oder Definition geändert oder Auftrag abgebrochen.'); };
        valid(); state.symbolValues ||= {}; delete state.symbolValues[input.key];
        const value = await session(device).run('Wert lesen', (_, signal) => readSymbol(robotFactory(device), input.key, signal, row.userGroup, new Map(), valid));
        valid(); state.symbolValues[input.key] = {value,at:new Date().toISOString()};
        if (!editing) return input.tab === 'ios' ? 'ios' : 'variables';
        const position = symbolAddress(input.key).position;
        const raw = await vscode.window.showInputBox({ title: 'Wert für ' + row.address,
          value: position ? JSON.stringify(value) : String(value),
          prompt: position ? 'Positionsdaten als JSON bearbeiten. Achsrohwerte und Bezugssystem bleiben explizit; keine Bewegungsanweisung.' : 'Neuer Controllerwert. Schreiben erfolgt erst nach Bestätigung.',
          validateInput: next => { try { symbolWrite(input.key,next,device.profile); } catch (error) { return error.message; } } });
        if (raw === undefined) return input.tab === 'ios' ? 'ios' : 'variables';
        valid(); return handle({...input,action:'writeSymbolValue',value:raw},device);
      }
      case 'writeSymbolValue':
      case 'writeWatches': {
        requireOnline(session(device));
        if (device.readOnly !== false) throw new Error('Gerät ist nur lesend freigegeben.');
        const catalogWrite = input.action === 'writeSymbolValue', targetTab = catalogWrite ? (input.tab === 'ios' ? 'ios' : 'variables') : 'diagnostics';
        const generation = epoch;
        if (catalogWrite) {
          const catalog = await require('./studio-symbols').readSymbolCatalog(project.folder(device));
          if (!catalog.rows.some(r => r.key === input.key && r.writable)) throw new Error('Adresse nicht zum Schreiben freigegeben.');
        }
        const entries = catalogWrite ? [symbolWrite(input.key,input.value,device.profile)] : prepareWatchWrites(input.entries, state.watches, device.profile);
        // Enter in the variable catalog is the explicit write action.
        const variableWrite = catalogWrite && /^write(?:B|I|D|R|S|P|BP|EX)$/.test(entries[0].operation);
        if (!variableWrite) {
          const yes = await vscode.window.showWarningMessage(
            entries.length + (catalogWrite ? ' Wert(e) auf ' : ' Watchwert(e) auf ') + device.name + ' · ' + device.host + ':' + (device.monitorPort || 10040) + ' schreiben?',
            { modal: true, detail: entries.map(item => item.key + ' = ' + JSON.stringify(item.args.value)).join('\n') + '\n\nWerte werden nacheinander geschrieben und zurückgelesen. Bei einem Fehler wird abgebrochen; bereits geschriebene Werte bleiben bestehen.' }, 'Schreiben');
          if (yes !== 'Schreiben') return targetTab;
        }
        const validate = signal => {
          if (generation !== epoch || project.device() !== device || signal?.aborted) throw new Error('Schreibauftrag abgebrochen oder Geräteauswahl geändert.');
          requireOnline(session(device));
          if (device.readOnly !== false) throw new Error('Schreibzugriff gesperrt.');
        };
        validate();
        const record = { id: randomUUID(), target: { id: device.id, host: device.host, port: device.monitorPort || 10040 }, started: new Date().toISOString(), entries: entries.map(item => ({ ...item, state: 'pending' })) };
        const directory = path.join(service(device).storage, 'control'), file = path.join(directory, record.id + '.json');
        await fs.mkdir(directory, { recursive: true }); await atomicJson(file, record);
        state.writeResult = '';
        if (catalogWrite) { state.symbolValues ||= {}; delete state.symbolValues[input.key]; }
        try {
          await session(device).run('Watchwerte schreiben', async (_, signal) => {
            const robot = robotFactory(device);
            for (const item of record.entries) {
              validate(signal);
              try {
                item.before = await robot.execute(item.operation.replace('write', 'read'), { index: item.args.index }, { signal });
                item.state = 'prepared'; await atomicJson(file, record); validate(signal);
                await robot.execute(item.operation, item.args, { signal, allowWrite: true });
                item.state = 'acknowledged';
                item.after = await robot.execute(item.operation.replace('write', 'read'), { index: item.args.index }, { signal });
                if (encode(item.operation, { ...item.args, value: item.after }, device.profile).data.toString('hex') !== item.payload) throw new Error(item.key + ': Rücklesen weicht vom Schreibwert ab.');
                item.state = 'verified';
              } catch (error) {
                item.state = error.uncertain ? 'uncertain' : item.state === 'acknowledged' ? 'unverified' : 'failed';
                item.error = error.message; throw error;
              } finally { await atomicJson(file, record); }
            }
          });
          state.writeResult = entries.length + ' Watchwert(e) geschrieben und verifiziert.';
        } catch (error) {
          state.writeResult = record.entries.filter(item => item.state === 'verified').length + '/' + entries.length + ' verifiziert. Abbruch: ' + error.message + ' Vor erneutem Schreiben Istwerte prüfen.';
          throw new Error(state.writeResult);
        } finally { record.finished = new Date().toISOString(); await atomicJson(file, record); state.next = 0; }
        if (catalogWrite) {
          validate(); state.symbolValues[input.key] = {value:record.entries[0].after,at:record.finished};
          return targetTab;
        }
        await sample(device); return 'diagnostics';
      }
      case 'saveWatches': {
        const keys = watchList(String(input.watches || '').split(/[,;\r\n]+/).map(key => key.trim()).filter(Boolean)).map(item => item.key);
        await project.saveDevice({ ...device, watches: keys });
        state.trace?.stop(); state.watches = keys; state.sample = unknown('Watchliste geändert');
        state.waits = []; return 'diagnostics';
      }
      case 'traceStart': requireOnline(session(device)); if (!state.watches.length) throw new Error('Zuerst Watchadressen konfigurieren.'); if (state.trace?.active) throw new Error('Aufzeichnung läuft bereits.'); state.trace = new SignalTrace(path.join(store.root, 'traces'), device, pollInterval(monitorInterval(),1000)); await state.trace.start(state.watches); state.enabled = true; await sample(device); return 'diagnostics';
      case 'traceStop': state.trace?.stop(); return 'diagnostics';
      case 'traceOpen': {
        const uri = (await vscode.window.showOpenDialog({ title: 'Signalaufzeichnung öffnen', canSelectMany: false, filters: { Signalaufzeichnung: ['jsonl'] } }))?.[0];
        if (uri) { pause(); const trace = await readTrace(uri.fsPath); state.playback = trace; } return 'diagnostics';
      }
      case 'renameSymbol': {
        const folder = project.folder(device), generation = epoch;
        const catalog = await require('./studio-symbols').readSymbolCatalog(folder);
        const entry = catalog.rows.find(row => row.key === input.key);
        if (!entry) throw new Error('Adresse gehört nicht zur aktuellen Variablen-/IO-Ansicht.');
        const name = await vscode.window.showInputBox({ title: 'Name für ' + entry.address,
          value: entry.name, prompt: 'Lokal für diesen Roboter speichern. Passende Namensdateien werden mit aktualisiert; ohne Namensplatz wird ein lokaler Anzeigename gespeichert.',
          validateInput: value => !value.trim() || /[\r\n\0]/.test(value) ? 'Einen nicht leeren, einzeiligen Namen eingeben.' : undefined });
        if (name === undefined) return input.tab === 'ios' ? 'ios' : 'variables';
        if (generation !== epoch || project.device() !== device || project.folder(device) !== folder) throw new Error('Geräteauswahl wurde geändert.');
        const result = await require('./name-sync').setAlias(folder, entry.key, name.trim(), { dirty, allowLocalFallback: true });
        setSymbolCatalog(state, await require('./studio-symbols').readSymbolCatalog(folder));
        void vscode.window.showInformationMessage(entry.address + ' heißt „' + name.trim() + '“. ' + (result.filename ? result.filename + ' lokal aktualisiert.' : 'Lokaler Anzeigename gespeichert; kein passender Platz in einer Namensdatei.'));
        return input.tab === 'ios' ? 'ios' : 'variables';
      }
      case 'readSymbols': {
        const catalog = await require('./studio-symbols').readSymbolCatalog(project.folder(device));
        setSymbolCatalog(state, catalog);
        return input.tab === 'ios' ? 'ios' : 'variables';
      }
      case 'inspect': state.inspection = await inspectProject(project.folder(device)); state.waits = []; return 'positions';
      case 'projection': {
        state.inspection = await inspectProject(project.folder(device));
        const selected = input.name || (await vscode.window.showQuickPick(state.inspection.jobs.map(job => ({ label: job.name, description: job.filename, name: job.filename })), { title: 'Job für statische Zielvorschau' }))?.name;
        const job = state.inspection.jobs.find(item => item.filename === selected); if (job) state.projection = pathPreview(job); return 'positions';
      }
      case 'semantic': {
        const report = comparison(device.id), item = report?.files.find(file => file.name === input.name);
        if (!item || item.error) throw new Error('Kein vollständiger Vergleich.');
        state.semantic = { name: item.name, reportId: report.id, ...semanticDiff(item.name, item.online ? await fs.readFile(item.onlineSnapshot) : undefined, item.offline ? await fs.readFile(item.offlineSnapshot) : undefined) }; return 'compare';
      }
      case 'baselineSave': {
        const report = comparison(device.id); if (!report) throw new Error('Zuerst vollständig vergleichen.');
        const label = await vscode.window.showInputBox({ title: 'Online-Stand als Basis speichern', prompt: `Aufnahme ${report.finished}. Enthaltene Typen: ${report.types?.join(', ')}`, value: `Stand ${new Date().toLocaleDateString()}` });
        if (label) { state.baseline = await store.saveBaseline(report, label); await store.annotate(report); } return 'compare';
      }
      case 'baselineShow': state.baseline = await store.baseline(); if (state.baseline) await textPreview('Basisstand', state.baseline); else throw new Error('Noch kein Basisstand gespeichert.'); return 'compare';
      case 'archiveExport': {
        const date = new Date(now());
        const stamp = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;
        const defaultUri = vscode.Uri.file(path.join(path.dirname(project.root), `${path.basename(project.root)}_${stamp}.pidarchive`));
        const uri = await vscode.window.showSaveDialog({ title: 'Projektarchiv exportieren (neue Datei)', defaultUri, filters: { 'pidRoboStudio-Projekt': ['pidarchive'] } });
        if (uri) await exportArchive(project, uri.fsPath, dirty, device => new StudioStore(service(device))); return 'files';
      }
      case 'archiveImport': {
        const uri = (await vscode.window.showOpenDialog({ title: 'Projektarchiv importieren', canSelectMany: false, filters: { Projektarchiv: ['pidarchive'] } }))?.[0];
        if (!uri) return 'files'; const destination = await newDirectory('Übergeordneten Importordner wählen'); if (!destination) return 'files';
        await importArchive(uri.fsPath, destination); await refreshProject(destination); await restoreArchiveBaselines(project, device => new StudioStore(service(device))); return 'files';
      }
      case 'cleanup': {
        const ids = await store.cleanupCandidates(20); if (!ids.length) { await vscode.window.showInformationMessage('Keine alten Vergleiche zu bereinigen.'); return 'history'; }
        const yes = await vscode.window.showWarningMessage(`${ids.length} alte Vergleichsaufnahmen löschen?`, { modal: true, detail: `Die letzten 20 Vergleiche bleiben erhalten. Transfer-/Download-Sicherungen und eigenständige Basisstände bleiben erhalten.\n${ids.join('\n')}` }, 'Vergleiche löschen');
        if (yes) await store.cleanup(ids); return 'history';
      }
      case 'restoreLocal': {
        const report = (await service(device).history()).find(item => item.id === input.id); if (!report) throw new Error('Bericht fehlt.');
        const items = report.files.filter(item => item.backupHash), files = await localFiles(project.folder(device)), expected = new Map();
        for (const item of items) { const file = files.get(item.name); if (!file) throw new Error(`${item.name}: Lokales Ziel fehlt.`); expected.set(item.name, hash(await service(device).readLocal(file))); }
        const yes = await vscode.window.showWarningMessage(`${items.length} lokale Datei(en) aus Sicherung wiederherstellen?`, { modal: true, detail: items.map(item => item.name).join('\n') }, 'Lokal wiederherstellen');
        if (yes) await store.restoreLocal(report, items.map(item => item.name), expected); return 'history';
      }
      case 'sourceImport': {
        const source = await folder('Vorhandenen Roboterordner übernehmen'); if (!source) return 'files';
        const preview = await importPreview(source); await textPreview('Importvorschau', preview);
        if (preview.duplicates.length) throw new Error(`Mehrdeutige Jobnamen: ${preview.duplicates.join(', ')}`);
        const destination = project.folder(device), destinationFiles = await localFiles(destination); if (destinationFiles.size) throw new Error('Für den Assistenten einen leeren Geräteordner wählen.');
        if (await fs.stat(path.join(destination, '.inform-symbols.json')).then(() => true, e => { if (e.code === 'ENOENT') return false; throw e; })) throw new Error('Ziel enthält bereits eine Namenszuordnung. Leeres Geräteprojekt verwenden.');
        if (await vscode.window.showWarningMessage(`${preview.files.length} Dateien in ${device.name} übernehmen?`, { modal: true, detail: preview.files.join('\n') }, 'Übernehmen') !== 'Übernehmen') return 'files';
        for (const [name, file] of await localFiles(source)) await fs.copyFile(file, await dataFile(destination, name, destinationFiles), fs.constants.COPYFILE_EXCL);
        await fs.writeFile(path.join(destination, '.inform-symbols.json'), JSON.stringify(preview.names, null, 2), { flag: 'wx' }); return 'files';
      }
      case 'template': {
        const chosen = await vscode.window.showQuickPick([{ label: 'Leerer INFORM-Job', kind: 'blank' }, { label: 'Handshake-Vorlage', kind: 'handshake' }], { title: 'Vorlage als ungespeicherte Vorschau' }); if (!chosen) return 'help';
        const name = await vscode.window.showInputBox({ title: 'Neuer Jobname', value: 'NEW_JOB' }); if (!name) return 'help';
        let inputSignal = 1, outputSignal = 1;
        if (chosen.kind === 'handshake') {
          const addresses = await vscode.window.showInputBox({ title: 'Zu prüfende I/O-Zuordnung: Eingang, Ausgang', value: '1,1' }); if (!addresses) return 'help';
          [inputSignal, outputSignal] = addresses.split(',').map(Number);
        }
        await textPreview(name, template(chosen.kind, name, { input: inputSignal, output: outputSignal }), 'yaskawa-inform'); return 'help';
      }
      case 'helpSearch': state.help = await searchHelp(project.folder(device), input.query); return 'help';
      case 'contextHelp': { const editor = vscode.window.activeTextEditor || lastEditor; if (!editor || editor.document.isClosed || project.deviceFor(editor.document.uri.fsPath)?.id !== device.id) throw new Error('Zuerst einen Job dieses Geräts im Editor wählen.'); const instruction = editor.document.lineAt(editor.selection.active.line).text.trim().split(/\s/)[0]; state.help = await searchHelp(project.folder(device), instruction); return 'help'; }
      case 'formatPreview': {
        const editor = vscode.window.activeTextEditor || lastEditor;
        if (!editor || editor.document.isClosed || editor.document.languageId !== 'yaskawa-inform' || project.deviceFor(editor.document.uri.fsPath)?.id !== device.id) throw new Error('Zuerst einen JBI-Editor dieses Geräts auswählen.');
        const original = editor.document.getText(), proposal = format(original), uri = editor.document.uri;
        await snapshot(`${path.basename(uri.fsPath)} · Formatvorschau`, original, proposal);
        if (await vscode.window.showInformationMessage('Formatierung in den lokalen Editor übernehmen?', { modal: true }, 'Übernehmen') === 'Übernehmen') {
          if (editor.document.getText() !== original) throw new Error('Editorstand seit Vorschau geändert.');
          const edit = new vscode.WorkspaceEdit(); edit.replace(uri, new vscode.Range(editor.document.positionAt(0), editor.document.positionAt(original.length)), proposal); await vscode.workspace.applyEdit(edit);
        } return 'help';
      }
      case 'simulationExport': { for (const file of (await localFiles(project.folder(device))).values()) if (dirty(file)) throw new Error('Zuerst alle Gerätedateien speichern.'); const destination = await newDirectory('Ziel für Simulationsübergabe'); if (destination) await simulationBundle(project.folder(device), destination); return 'positions'; }
      case 'onlineJob': {
        requireOnline(session(device));
        await session(device).run('Jobstand für Navigation prüfen', async (client, signal) => {
          const info = await state.monitor.job(signal); if (!/^[A-Z0-9_$-]+$/.test(info.name)) throw new Error('Kein gültiger aktiver Job.');
          const name = `${info.name}.JBI`, file = (await localFiles(project.folder(device))).get(name); if (!file) throw new Error('Aktiver Job fehlt offline.');
          const local = await service(device).readLocal(file), online = await client.download(name, signal), again = await state.monitor.job(signal);
          if (!local.equals(online) || again.name !== info.name) throw new Error('Jobstand oder aktiver Job abweichend. Erneut vergleichen.');
          // No guessed pendant-line to source-line mapping: open matching job without live highlight.
          await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(vscode.Uri.file(file)));
          await vscode.window.showInformationMessage(`Bytegleicher Job geöffnet · Controllerzeile ${again.line}. Keine automatische Zeilenmarkierung ohne validierte Zeilenzuordnung.`);
        }); return 'diagnostics';
      }
      default: return undefined;
    }
  }
  return { handle, view, cachedPositionValues, positionHeaderValues, pause, reset, setVisible, setCatalogVisible, setVisibleSymbols, dispose: () => { removePoll(); removeCatalogPoll(); if(ownPoller)poller.dispose(); editorSubscription?.dispose(); reset(); } };
}
module.exports = { createEngineering };
