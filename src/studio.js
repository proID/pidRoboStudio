'use strict';

const path = require('node:path');
const fs = require('node:fs/promises');
const crypto = require('node:crypto');
const { currentProject: project, StudioProject, localFiles, PROJECT_FILE, TYPES, inside } = require('./studio-project');
const { RobotSession } = require('./studio-session');
const { StudioService, hash } = require('./studio-service');
const { studioHtml } = require('./studio-view');
const { decodeVarname } = require('./varname-import');
const { createEngineering } = require('./studio-engineering');
const { dependencies } = require('./studio-analysis');
const { createRobotTools } = require('./studio-robot');
const { createStudioMcp } = require('./studio-mcp');
const { LivePoller } = require('./studio-polling');
const { transferComparedFile } = require('./studio-compare-actions');
const { fileName } = require('./hses-client');
const { isNameFile } = require('./name-sync');
const studioScope = require('./studio-scope');
const { createViewerBridge } = require('./viewer-bridge');

function registerStudio(context, vscode) {
  let visibleTab = 'files', visibleScope, viewEpoch = 0, geometrySaves = Promise.resolve();
  function syncDiagnosis() {
    const visible = !!panel && panel.visible !== false && vscode.workspace.isTrusted && !vscode.env.remoteName;
    const active = ['diagnostics','robot'].includes(visibleTab) && visible;
    const devices = visibleTab === 'robot' ? project.data?.devices || [] : project.device();
    engineering.setVisible?.(devices, active, {signalLamps:visibleTab==='robot'});
    engineering.setCatalogVisible?.(project.device(), ['variables', 'ios'].includes(visibleTab) && panel?.visible !== false, visibleTab);
    const viewer = ['robot','positions'].includes(visibleTab) && visible;
    robotTools.setVisible?.(project.data?.devices || [], viewer);
    for (const current of sessions.values()) {
      if ((!active && current.operation === 'Live-Diagnose lesen') || (!viewer && current.operation === 'Roboterpose lesen')) current.cancel();
    }
  }
  let panel, working = false, connectingAll, message = 'Bereit · Offline', actionEpoch = 0, treeKey;
  const viewerScope = () => ({ root: project.root, deviceId: project.activeId, epoch: viewEpoch, visible: !!panel && panel.visible !== false && vscode.workspace.isTrusted && ['robot', 'positions'].includes(visibleTab) });
  const viewerBridge = createViewerBridge({ scope: viewerScope, post: value => panel?.webview.postMessage(value) || false });
  context.subscriptions.push(viewerBridge);
  const sessions = new Map();
  const comparisons = new Map();
  const plans = new Map();
  const snapshots = new Map();
  const poller = new LivePoller({ busy: () => working || !panel || !vscode.workspace.isTrusted || [...sessions.values()].some(item => item.busy) });
  const poseInterval = () => vscode.workspace.getConfiguration('inform').get('hses.poseIntervalMs', 500);
  const poseSource = () => vscode.workspace.getConfiguration('inform').get('hses.poseSource', 'auto');
  const monitorInterval = () => vscode.workspace.getConfiguration('inform').get('hses.monitorIntervalMs', 1000);
  let files = [], history = [], comparingFile;
  const log = vscode.window.createOutputChannel('pidRoboStudio');
  const treeChanged = new vscode.EventEmitter();
  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 20);
  status.text = '$(circuit-board) pidRoboStudio'; status.command = 'inform.studio.open'; status.show();
  const dirty = file => require('./ladder-document').isLadderDirty(file) || vscode.workspace.textDocuments.some(doc => doc.uri.scheme === 'file' && path.resolve(doc.uri.fsPath).toLowerCase() === path.resolve(file).toLowerCase() && doc.isDirty);
  function session(device = project.device()) {
    if (!device) throw new Error('Zuerst einen Roboter hinzufügen.');
    if (!sessions.has(device.id)) {
      const item = new RobotSession(device);
      item.on('change', snapshot => { if (!snapshot.background || !snapshot.connected) publish(); }); sessions.set(device.id, item);
    }
    return sessions.get(device.id);
  }
  function service(device = project.device()) {
    const projectKey = crypto.createHash('sha256').update(project.root).digest('hex').slice(0, 16);
    return new StudioService({ device, root: project.folder(device), storage: path.join(context.globalStorageUri.fsPath, 'studio', projectKey, device.id), dirty, progress: text => { message = text; publish(); } });
  }
  async function updateTransferComparison(device, transfer) {
    const report = comparisons.get(device?.id);
    if (!report || !transfer || transfer.root !== report.root || transfer.device.id !== device.id || transfer.device.host !== device.host || transfer.device.port !== device.port) return;
    const updated = await service(device).updateComparisonFromTransfer(report, transfer);
    if (project.device() === device && comparisons.get(device.id) === report) comparisons.set(device.id, updated);
  }
  function publish(extra = {}) {
    const connection = sessions.get(project.activeId)?.snapshot();
    const busy = working || [...sessions.values()].some(item => item.busy && !item.background);
    status.text = `$(circuit-board) ${project.device()?.name || 'pidRoboStudio'}${connection?.state === 'online' ? ' · HSES' : ''}`;
    const nextTreeKey = JSON.stringify([project.data?.devices, project.activeId]);
    if (treeKey !== nextTreeKey) { treeKey = nextTreeKey; treeChanged.fire(); }
    const liveDevices = (project.data?.devices || []).map(device => {
      const connection = sessions.get(device.id)?.snapshot() || { state: 'offline', connected: false };
      const diagnostics = engineering.view(device), robot = robotTools.view(device);
      return { id: device.id, connection, engineering: { enabled: diagnostics?.enabled, sample: diagnostics?.sample, signalLampDefinitions: diagnostics?.signalLampDefinitions }, robot: { enabled: robot?.enabled, manual: robot?.manual, lastPose: robot?.lastPose, live: robot?.live } };
    });
    panel?.webview.postMessage({ type: 'state', state: { projectName: project.data?.name, root: project.root, devices: project.data?.devices || [], activeId: project.activeId, connection, liveDevices, busy, message, files, history, comparingFile, comparison: comparisons.get(project.activeId), plan: plans.get(project.activeId), engineering: engineering.view(project.device()), robot: robotTools.view(project.device()), mcp: mcp.view(), ...extra } });
  }
  async function refresh() {
    if (project.device()) {
      files = [...(await localFiles(project.folder())).entries()].map(([name, file]) => ({ name, file }));
      history = await service().history();
    } else { files = []; history = []; }
    publish();
  }
  function resetSessions() { viewerBridge.cancel(); visibleScope = undefined; viewEpoch++; actionEpoch++; mcp.stop().catch(error => log.appendLine(error.message)); for (const item of sessions.values()) item.dispose(); sessions.clear(); engineering.reset(); robotTools.reset(); comparisons.clear(); plans.clear(); }
  const pendingKey = root => 'studio.openFolder.' + crypto.createHash('sha256').update(path.sep === '\\' ? root.toLowerCase() : root).digest('hex');
  async function workspaceRoots() {
    return Promise.all((vscode.workspace.workspaceFolders || []).filter(folder => folder.uri.scheme === 'file').map(folder => fs.realpath(folder.uri.fsPath).catch(() => path.resolve(folder.uri.fsPath))));
  }
  async function containsProject(root) { return (await workspaceRoots()).some(folder => inside(folder, root)); }
  async function openWorkspace(root) {
    if (await containsProject(root)) { await vscode.commands.executeCommand('workbench.view.explorer'); return; }
    // A folder switch restarts the extension host. Persist only a short-lived view
    // request for the destination; never overwrite the previous workspace's project.
    resetSessions();
    const key = pendingKey(root);
    await context.globalState.update(key, Date.now());
    try { await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(root), { forceReuseWindow: true }); }
    catch (error) { await context.globalState.update(key, undefined); throw error; }
  }
  async function open(root, withWorkspace = false) {
    if (withWorkspace) {
      // Validate before switching windows, while keeping the old project selected
      // if the user cancels VS Code's unsaved-editor prompt.
      const candidate = new StudioProject(); await candidate.open(root, { persistMissingDevices: false }); root = candidate.root;
      if (!await containsProject(root)) { await openWorkspace(root); return; }
    }
    resetSessions();
    const { removedDevices } = await project.open(root, { dirty });
    if (await containsProject(project.root)) await context.workspaceState.update('studio.projectRoot', project.root);
    if (removedDevices.length) {
      message = `${removedDevices.length === 1 ? 'Ein Roboter wurde' : `${removedDevices.length} Roboter wurden`} entfernt: ${removedDevices.map(device => device.name).join(', ')}. Die Projektdatei wurde aktualisiert.`;
      void vscode.window.showInformationMessage(message);
    }
    await refresh();
    if (withWorkspace) await openWorkspace(project.root);
  }
  async function initialRoot() {
    const folders = await workspaceRoots(), remembered = context.workspaceState.get('studio.projectRoot');
    const candidates = typeof remembered === 'string' && (!folders.length || folders.some(folder => inside(folder, remembered))) ? [remembered, ...folders] : folders;
    for (const root of new Set(candidates)) {
      try { await fs.access(path.join(root, PROJECT_FILE)); return root; }
      catch (error) { if (error.code !== 'ENOENT') log.appendLine(error.message); }
    }
  }
  async function show() {
    await initialize;
    if (panel) { panel.reveal(); return; }
    panel = vscode.window.createWebviewPanel('informStudio', 'pidRoboStudio', vscode.ViewColumn.One, { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'resources')] });
    const asset = name => panel.webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, 'resources', name)).toString();
    panel.webview.html = studioHtml({ nonce: crypto.randomBytes(24).toString('hex'), script: asset('studio.js'), engineeringScript: asset('studio-engineering.js'), robotScript: asset('robot-viewer.js'), style: asset('studio.css'), logo: asset('pidvision-logo.png'), cspSource: panel.webview.cspSource });
    panel.webview.onDidReceiveMessage(handle, undefined, context.subscriptions);
    let panelVisible = panel.visible !== false;
    panel.onDidChangeViewState?.(() => { const visible = panel.visible !== false; if (visible === panelVisible) return; panelVisible = visible; viewEpoch++; viewerBridge.cancel(); syncDiagnosis(); publish(); }, undefined, context.subscriptions);
    panel.onDidDispose(() => { viewerBridge.cancel(); actionEpoch++; visibleScope = undefined; visibleTab = 'files'; panel = undefined; mcp.stop().catch(error => log.appendLine(error.message)); engineering.pause(); robotTools.reset(); for (const item of sessions.values()) item.disconnect(); }, undefined, context.subscriptions);
    if (!project.root) {
      const root = await initialRoot();
      if (root) { try { await open(root); } catch (error) { if (error.code !== 'ENOENT') { message = error.message; publish(); } } }
    }
    await refresh();
  }
  async function snapshot(file, name, folder) {
    const key = crypto.randomBytes(12).toString('hex');
    const uri = vscode.Uri.parse(`inform-snapshot:/${key}/${encodeURIComponent(name)}`);
    snapshots.set(uri.toString(), decodeVarname(await fs.readFile(file)).text);
    context.subscriptions.push(studioScope.bindDocument(uri, folder));
    return uri;
  }
  async function diff(item, kind, root) {
    const folder = { name: path.basename(root), uri: vscode.Uri.file(root), index: 0 };
    const left = await snapshot(kind === 'plan' ? item.backup : item.onlineSnapshot, item.name, folder);
    const right = await snapshot(kind === 'plan' ? item.payload : item.offlineSnapshot, item.name, folder);
    await vscode.commands.executeCommand('vscode.diff', left, right, `${item.name}: ${kind === 'plan' ? 'Roboter → vorbereitet' : 'Online ↔ Offline'} · schreibgeschützte Momentaufnahme`);
  }
  async function handle(input, fromEditor = false) {
    if (!input || typeof input.action !== 'string') return;
    if (input.action === 'viewerResponse') { viewerBridge.receive(input); return; }
    const editorRewire = fromEditor === true && input.action === 'rewire';
    if (input.action === 'viewTab') {
      if (!panel || !vscode.workspace.isTrusted || input.deviceId !== project.activeId || typeof input.tab !== 'string') return;
      const scope = JSON.stringify([project.root, project.activeId, input.tab]);
      if (visibleScope === scope) return;
      viewerBridge.cancel(); visibleScope = scope; visibleTab = input.tab; viewEpoch++; syncDiagnosis();
      if (['variables', 'ios'].includes(input.tab)) {
        try { await engineering.handle({ action: 'readSymbols', tab: input.tab }, project.device()); }
        catch (error) { message = error.message; }
        if (visibleScope !== scope) return;
      }
      publish(); return;
    }
    if (input.action === 'ready') { publish(); return; }
    if (input.action === 'visibleSymbols') {
      if (!panel || panel.visible === false || !vscode.workspace.isTrusted || vscode.env.remoteName || input.deviceId !== project.activeId || input.root !== project.root || input.tab !== visibleTab || !['variables', 'ios'].includes(visibleTab)) return;
      engineering.setCatalogVisible(project.device(), true, visibleTab);
      if (engineering.setVisibleSymbols(project.device(), input)) publish();
      return;
    }
    if(input.action==='robotGeometrySettings'||input.action==='robotCubeVisibility') {
      if(!panel||!vscode.workspace.isTrusted||input.deviceId!==project.activeId)return;
      const device=project.device(),root=project.root;
      const saving=geometrySaves.then(()=>{if(project.root!==root||project.device()!==device)return;return robotTools.handle(input,device);});
      geometrySaves=saving.catch(error=>{message=error.message;publish();});await geometrySaves;return;
    }
    if (input.action === 'mcpStop') { await mcp.stop(); publish({ showTab: 'mcp' }); return; }
    if(input.action==='robotPositionConvert'){
      if(!panel||!vscode.workspace.isTrusted||input.deviceId!==project.activeId||working)return;
      await robotTools.handle(input,project.device());return;
    }
    if (input.action === 'robotMode' || input.action === 'robotStop') {
      if(!panel||!vscode.workspace.isTrusted||input.deviceId!==project.activeId)return;
      const device=project.device(input.id||project.activeId),manual=input.action==='robotStop'?true:input.manual;
      if(!device||typeof manual!=='boolean')return;
      if(device.id!==project.activeId&&(working||[...sessions.values()].some(s=>s.busy&&!s.background)))return;
      if(!manual&&(!sessions.get(device.id)?.connected||vscode.env.remoteName))return;
      robotTools.setManual?.(device,manual);
      const current=sessions.get(device.id);if(manual&&current?.operation==='Roboterpose lesen')current.cancel();
      if(manual&&device.id!==project.activeId){project.select(device.id);await refresh();}
      syncDiagnosis();publish();return;
    }
    if (input.action === 'monitorStop') { engineering.pause(); sessions.get(project.activeId)?.cancel(); publish(); return; }
    if (input.action === 'traceStop') { await engineering.handle(input, project.device()); publish(); return; }
    if (input.action === 'disconnectAll') {
      if(!panel||input.deviceId!==project.activeId)return;
      actionEpoch++;connectingAll?.disconnect();mcp.cancel();
      engineering.pause();robotTools.pause();
      for(const device of project.data.devices)robotTools.setManual?.(device,true);
      for(const item of sessions.values())item.disconnect();
      message='Alle Roboter getrennt';publish();return;
    }
    if (input.action === 'cancel' || input.action === 'disconnect') {
      actionEpoch++;
      connectingAll?.disconnect();
      mcp.cancel();
      engineering.pause(input.action === 'disconnect' ? project.device() : undefined);
      robotTools.pause(input.action === 'disconnect' ? project.device() : undefined);
      if(input.action==='disconnect'&&project.device())robotTools.setManual?.(project.device(),true);
      const item = sessions.get(project.activeId); if (input.action === 'cancel') item?.cancel(); else item?.disconnect(); return;
    }
    if (working || [...sessions.values()].some(item => item.busy && !item.background)) return;
    if (!vscode.workspace.isTrusted) { await vscode.window.showErrorMessage('Studio benötigt einen vertrauenswürdigen Workspace.'); return; }
    working = true; publish();
    let nextTab;
    const generation = actionEpoch, viewGeneration = viewEpoch;
    try {
      // Stop background reads, then await socket/endpoint-lock cleanup before foreground work.
      for (const item of sessions.values()) if (item.busy && item.background) item.cancel();
      await Promise.all([...sessions.values()].filter(item => item.busy).map(item => item.waitForIdle()));
      if (generation !== actionEpoch || (!panel && !editorRewire) || !vscode.workspace.isTrusted) return;
      if (['monitorStart','monitorRead','traceStart'].includes(input.action) && ['diagnostics','robot'].includes(input.tab) && (!['diagnostics','robot'].includes(visibleTab) || panel.visible === false)) return;
      const device = project.device(), previousRoot = project.root;
      if (!['newProject', 'openProject', 'archiveImport', 'demoProject', 'saveDevice', 'select', 'refresh', 'openDocs'].includes(input.action) && (!device || input.deviceId !== device.id)) throw new Error('Geräteauswahl ist nicht mehr aktuell.');
      switch (input.action) {
        case 'newProject': {
          const chosen = (await vscode.window.showOpenDialog({ title: 'Ordner für neues Studio-Projekt', canSelectFolders: true, canSelectFiles: false, canSelectMany: false }))?.[0];
          if (!chosen) break;
          if (chosen.scheme !== 'file') throw new Error('Studio-Projekte müssen lokal liegen.');
          const name = await vscode.window.showInputBox({ title: 'Projektname', value: path.basename(chosen.fsPath) });
          if (!name) break;
          const created = new StudioProject(); await created.create(chosen.fsPath, name); await open(created.root, true); break;
        }
        case 'openProject': {
          const chosen = (await vscode.window.showOpenDialog({ title: 'Studio-Projektdatei öffnen', canSelectMany: false, filters: { 'Studio-Projekt': ['json'] } }))?.[0];
          if (chosen) { if (chosen.scheme !== 'file' || path.basename(chosen.fsPath) !== PROJECT_FILE) throw new Error(`${PROJECT_FILE} auswählen.`); await open(path.dirname(chosen.fsPath), true); } break;
        }
        case 'saveDevice': {
          const proposed = input.device;
          if (!proposed || typeof proposed !== 'object') throw new Error('Ungültige Gerätedaten.');
          if (!['create', 'edit'].includes(input.mode)) throw new Error('Geräteaktion ist nicht eindeutig. Dialog erneut öffnen.');
          const existing = input.mode === 'edit' && typeof proposed.id === 'string' && proposed.id ? project.device(proposed.id) : undefined;
          if (input.mode === 'edit' && !existing) throw new Error('Der zu bearbeitende Roboter ist nicht mehr vorhanden. Dialog erneut öffnen.');
          let id = existing?.id;
          if (input.mode === 'create') do { id = crypto.randomBytes(6).toString('hex'); } while (project.device(id));
          engineering.pause();
          await project.saveDevice({ ...existing, ...proposed, id, installedOptions: existing?.installedOptions || [] });
          engineering.reset();
          robotTools.reset();
          sessions.get(id)?.dispose(); sessions.delete(id); comparisons.delete(id); plans.delete(id); publish({ closeEditor: true }); break;
        }
        case 'openDocs':
        case 'openRobotDocs': {
          if (!project.root) throw new Error('Zuerst ein Studio-Projekt öffnen.');
          const folder = project.documentationFolder(input.action === 'openRobotDocs' ? device : undefined);
          await require('./studio-project').ensureDirectory(project.root, folder);
          await vscode.commands.executeCommand('revealInExplorer', vscode.Uri.file(folder)); break;
        }
        case 'select': engineering.pause(); robotTools.pause(); project.select(input.id); syncDiagnosis(); break;
        case 'refresh': if (project.root) await open(project.root); break;
        case 'connect':
          if (vscode.env.remoteName) throw new Error('Roboterverbindungen im Studio benötigen ein lokales VS-Code-Fenster. SSH/WSL ist für diesen Pilot nicht freigegeben.');
          await session(device).connect(); message = `HSES antwortet: ${device.name} · ${device.host}`; break;
        case 'connectAll': {
          if (vscode.env.remoteName) throw new Error('Roboterverbindungen im Studio benötigen ein lokales VS-Code-Fenster. SSH/WSL ist für diesen Pilot nicht freigegeben.');
          const devices = [...project.data.devices], errors = [];
          let aborted = false;
          const current = () => generation === actionEpoch && project.root === previousRoot && !!panel && vscode.workspace.isTrusted && !vscode.env.remoteName;
          for (const [index, target] of devices.entries()) {
            if (!current()) { aborted = true; break; }
            const item = session(target);
            if (item.connected && item.snapshot().state === 'online') continue;
            message = `Verbinde ${index + 1}/${devices.length}: ${target.name}`; publish();
            connectingAll = item;
            try { await item.connect(); }
            catch (error) { errors.push(`${target.name}: ${error.message}`); }
            finally { connectingAll = undefined; }
            if (!current()) { aborted = true; break; }
          }
          const connected = devices.filter(target => { const item = sessions.get(target.id); return item?.connected && item.snapshot().state === 'online'; }).length;
          message = `${aborted ? 'Alle verbinden abgebrochen' : 'Alle verbinden abgeschlossen'} · ${connected}/${devices.length} Roboter verbunden${errors.length ? ' · ' + errors.join(' · ') : ''}`;
          break;
        }
        case 'compare': {
          const current = session(device); requireOnline(current);
          comparisons.set(device.id, await current.run('Vergleichen', (client, signal) => service(device).compare(client, input.types, signal, input.names?.length ? input.names : undefined))); nextTab = 'compare'; break;
        }
        case 'compareFile': {
          const current = session(device); requireOnline(current);
          const name = fileName(input.name), report = comparisons.get(device.id);
          comparingFile = name; message = `${name}: Wird verglichen …`; publish();
          const updated = await current.run('Datei vergleichen', (client, signal) => report
            ? service(device).refreshComparedFile(client, report, name, signal, { allowNew: true })
            : service(device).compare(client, [name.split('.').pop()], signal, [name]));
          if (generation === actionEpoch && project.device() === device && comparisons.get(device.id) === report) comparisons.set(device.id, updated);
          message = `${name}: Vergleich abgeschlossen.`; break;
        }
        case 'setFileRule': {
          if (!['archivedJobs', 'comparisonExcludedFiles'].includes(input.rule) || typeof input.enabled !== 'boolean') throw new Error('Ungültige Dateimarkierung.');
          const name = fileName(input.name);
          const known = files.some(item => item.name === name) || comparisons.get(device.id)?.files.some(item => item.name === name) || comparisons.get(device.id)?.skipped?.some(item => item.name === name) || device.archivedJobs.includes(name) || device.comparisonExcludedFiles.includes(name);
          if (!known) throw new Error('Datei zuerst im Projekt oder Vergleich auswählen.');
          const names = new Set(device[input.rule]);
          if (input.enabled) names.add(name); else names.delete(name);
          await project.saveDevice({ ...device, [input.rule]: [...names] });
          break;
        }
        case 'rewire': {
          engineering.pause(); robotTools.pause();
          const checkCurrent = () => {
            if (generation !== actionEpoch || project.root !== previousRoot || project.device() !== device || (!panel && !editorRewire) || !vscode.workspace.isTrusted) throw new Error('Umverdrahten abgebrochen oder Roboterprojekt geändert.');
          };
          const run = require('./rewire-ui').createRewireUi({ vscode, project, dirty, snapshots, checkCurrent, preserveEditor: editorRewire });
          const result = await run(device, input.address);
          if (result) {
            comparisons.delete(device.id); plans.delete(device.id);
            await project.open(previousRoot); engineering.reset(); robotTools.reset();
            message = result.from + ' → ' + result.to + ': ' + result.files.length + ' Dateien lokal umverdrahtet. Sicherung: ' + result.backup;
            void vscode.window.showInformationMessage(message + ' Jetzt Online/Offline vergleichen und die geänderten Jobs und Namensdateien gemeinsam übertragen.');
          }
          break;
        }
        case 'openLadder': {
          const folder = project.folder(device), local = await localFiles(folder, ['LST']);
          const file = local.get('CIOPRG.LST') || local.get('COIPRG.LST');
          const uri = file ? vscode.Uri.file(file) : (await vscode.window.showOpenDialog({ title: 'CIOPRG.LST im Kontaktplan öffnen', defaultUri: vscode.Uri.file(folder), canSelectFiles: true, canSelectFolders: false, canSelectMany: false, filters: { 'Ladder-Programm': ['LST', 'lst'] } }))?.[0];
          if (uri && project.root === previousRoot && project.device() === device && generation === actionEpoch) await vscode.commands.executeCommand('inform.ladder.open', uri);
          break;
        }
        case 'openFile': {
          const file = (await localFiles(project.folder(device))).get(input.name);
          if (!file) throw new Error('Datei nicht im Geräteprojekt vorhanden.');
          if (/^(?:CIOPRG|COIPRG)\.LST$/i.test(path.basename(file))) { await vscode.commands.executeCommand('vscode.openWith', vscode.Uri.file(file), 'inform.ladderEditor'); break; }
          await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(vscode.Uri.file(file))); break;
        }
        case 'uploadFile': {
          const current = session(device), name = fileName(input.name);
          const checkCurrent = () => {
            if (generation !== actionEpoch || project.device() !== device || !panel || !vscode.workspace.isTrusted) throw new Error('Übertragung abgebrochen oder Geräteauswahl geändert.');
            requireOnline(current);
            if (device.readOnly !== false) throw new Error('Dieses Geräteprofil ist schreibgeschützt.');
          };
          checkCurrent();
          plans.delete(device.id);
          const transfer = await current.run('Einzeldatei übertragen', async (client, signal) => {
            const transferService = service(device);
            const plan = await transferService.prepare(client, [name], signal);
            checkCurrent();
            if (plan.files[0].state === 'unchanged') plan.files[0].state = 'prepared';
            try { await transferService.apply(client, plan, signal); }
            catch (error) { if (signal.aborted || !plan.files.some(file => file.state === 'verification-mismatch' && file.readback)) throw error; }
            return plan;
          });
          await updateTransferComparison(device, transfer);
          message = transfer.state === 'verified' ? name + ': zum Roboter übertragen und rückgelesen.' : name + ': Rücklesung weicht ab. Unterschied prüfen.';
          break;
        }
        case 'compareDownload':
        case 'compareUpload': {
          const current = session(device), report = comparisons.get(device.id);
          const checkCurrent = () => {
            if (generation !== actionEpoch || project.device() !== device || !panel || !vscode.workspace.isTrusted) throw new Error('Übertragung abgebrochen oder Geräteauswahl geändert.');
            requireOnline(current);
          };
          const result = await transferComparedFile({ direction: input.action === 'compareUpload' ? 'upload' : 'download', report, reportId: input.reportId, name: input.name, device, service: service(device), session: current, checkCurrent });
          plans.delete(device.id);
          const success = `${input.name}: ${result.outcome === 'changed' ? 'Stand dieser Datei aktualisiert. Gewünschte Aktion erneut anklicken' : result.outcome === 'different' ? 'übertragen; Rücklesung weicht ab. Unterschied prüfen oder Online übernehmen' : input.action === 'compareUpload' ? 'zum Roboter übertragen und rückgelesen' : 'online übernommen'}.`;
          try {
            await updateTransferComparison(device, result.report);
            const updated = comparisons.get(device.id)?.files.find(file => file.name === input.name);
            message = result.outcome === 'changed' && updated?.status === 'equal' ? `${input.name}: Online und Offline sind bereits gleich.` : success;
            if (updated?.error) message += ` Anzeige dieser Datei: ${updated.error}`;
          } catch (error) {
            // Retain the view, but do not offer another transfer from a stale row.
            if (comparisons.get(device.id) === report) comparisons.set(device.id, { ...report, state: 'partial', files: report.files.map(file => file.name === input.name ? { ...file, status: 'error', error: `Dateivergleich nicht aktualisiert: ${error.message}` } : file) });
            message = `${success} Anzeige dieser Datei konnte nicht aktualisiert werden: ${error.message}`;
          }
          break;
        }
        case 'compareRefresh': {
          const current = session(device); requireOnline(current);
          const report = comparisons.get(device.id);
          if (!report || report.id !== input.reportId || !report.files.some(file => file.name === input.name)) throw new Error('Dateizeile ist nicht mehr aktuell.');
          const updated = await current.run('Datei aktualisieren', (client, signal) => service(device).refreshComparedFile(client, report, input.name, signal));
          if (project.device() === device && comparisons.get(device.id) === report) comparisons.set(device.id, updated);
          message = `${input.name}: Dateistand aktualisiert.`; break;
        }
        case 'diff': {
          const report = input.kind === 'plan' ? plans.get(device.id) : comparisons.get(device.id);
          const item = report?.files.find(file => file.name === input.name);
          if (!item || item.error) throw new Error('Kein vollständiger Vergleich für diese Datei.');
          await diff(item, input.kind, report.root); break;
        }
        case 'prepare': {
          const current = session(device); requireOnline(current);
          const related = await dependencies(project.folder(device), input.names || []);
          let names = input.names;
          if (related.added.length || related.missing.length || related.unresolved.length) {
            const detail = `Zusätzliche Unterjobs: ${related.added.join(', ') || 'keine'}\nFehlend: ${related.missing.map(item => item.target).join(', ') || 'keine'}\nDynamische Aufrufe: ${related.unresolved.length}`;
            const choice = await vscode.window.showWarningMessage('Job-Abhängigkeiten im Transfer prüfen', { modal: true, detail }, 'Unterjobs einbeziehen', 'Nur Auswahl');
            if (!choice) break; if (choice === 'Unterjobs einbeziehen') names = related.names;
          }
          plans.delete(device.id);
          const plan = await current.run('Upload vorbereiten', (client, signal) => service(device).prepare(client, names, signal)); plan.dependencies = related;
          plans.set(device.id, plan); nextTab = 'plan'; break;
        }
        case 'apply': {
          const current = session(device); requireOnline(current); const plan = plans.get(device.id);
          if (!plan || plan.state !== 'prepared') throw new Error('Zuerst einen aktuellen Transferplan vorbereiten.');
          const detail = plan.files.map(item => `${item.name}: ${item.state === 'unchanged' ? 'unverändert' : item.existed ? 'ersetzen, Original gesichert' : 'neu'} · ${item.check.summary} · ${item.check.diagnostics.length} Warnung(en)`).join('\n');
          const yes = await vscode.window.showWarningMessage(`${plan.files.length} Datei(en) auf ${device.name} (${device.host}:${device.port}) laden?`, { modal: true, detail }, 'Auf Roboter laden');
          if (yes === 'Auf Roboter laden') {
            await current.run('Übertragen', async (client, signal) => {
              try { await service(device).apply(client, plan, signal); }
              catch (error) { if (signal.aborted || !plan.files.some(file => file.state === 'verification-mismatch' && file.readback)) throw error; }
            });
            await updateTransferComparison(device, plan);
            message = plan.state === 'verified' ? 'Übertragung abgeschlossen; betroffene Dateizeilen aktualisiert.' : 'Rücklesung weicht ab; Transfer angehalten und betroffene Dateizeilen aktualisiert.';
            if (!comparisons.has(device.id)) nextTab = 'history';
          } break;
        }
        case 'importNames':
        case 'downloadAll':
        case 'downloadPick':
        case 'download': {
          const current = session(device); requireOnline(current);
          const downloaded = await current.run('Herunterladen', async (client, signal) => {
            const nameImport = input.action === 'importNames';
            const all = input.action === 'downloadAll';
            const pick = input.action === 'downloadPick';
            const requested = !nameImport && !all && !pick && input.names?.length ? input.names.map(fileName) : undefined;
            const types = requested ? [...new Set(requested.map(name => name.split('.').pop()))] : input.types;
            const available = await service(device).list(client, nameImport ? ['DAT'] : all ? TYPES : types, signal);
            let names = nameImport ? [...available].filter(isNameFile).sort() : requested || [...available];
            if (signal.aborted || generation !== actionEpoch || project.device() !== device) throw new Error('Laden abgebrochen.');
            if (nameImport && !names.length) return;
            if (pick) {
              if (!available.size) throw new Error('Keine Online-Dateien für die gewählten Dateitypen gefunden.');
              const chosen = await vscode.window.showQuickPick([...available].sort().map(name => ({ label: name })), { canPickMany: true, title: 'Dateien vom Roboter laden', placeHolder: 'Dateinamen suchen und eine oder mehrere Dateien auswählen' });
              if (!chosen?.length) return;
              names = chosen.map(item => item.label);
            }
            if (signal.aborted || generation !== actionEpoch || project.device() !== device) throw new Error('Laden abgebrochen.');
            if (names.some(name => !available.has(name))) throw new Error('Auswahl enthält Dateien außerhalb der gewählten Online-Dateitypen.');
            const locals = await localFiles(project.folder(device)); const expected = new Map();
            for (const name of names) if (locals.has(name)) expected.set(name, hash(await service(device).readLocal(locals.get(name))));
            if (!nameImport && expected.size && await vscode.window.showWarningMessage(`${expected.size} lokale Datei(en) ersetzen? Die bisherigen Dateien werden gesichert.`, { modal: true, detail: [...expected.keys()].join('\n') }, 'Laden') !== 'Laden') return;
            return service(device).download(client, names, signal, expected);
          });
          await updateTransferComparison(device, downloaded);
          message = downloaded ? input.action === 'importNames' ? `${device.name}: ${downloaded.files.length} Namensdatei(en) vom Roboter geladen, ${downloaded.files.reduce((sum, file) => sum + (file.nameSync?.count || 0), 0)} Namen importiert. Vorherige Stände gesichert.` : 'Dateien geladen; betroffene Dateizeilen aktualisiert.' : input.action === 'importNames' ? 'Keine unterstützten *NAME.DAT-Dateien auf diesem Roboter gefunden.' : 'Laden abgebrochen.'; break;
        }
        case 'report': {
          const report = history.find(item => item.id === input.id); if (!report) throw new Error('Bericht nicht gefunden.');
          const document = await vscode.workspace.openTextDocument({ language: 'json', content: JSON.stringify(report, null, 2) }); await vscode.window.showTextDocument(document); break;
        }
        case 'restore': {
          const current = session(device); requireOnline(current); const report = history.find(item => item.id === input.id);
          if (!report) throw new Error('Sicherung nicht gefunden.');
          const backupFiles = new Map();
          for (const item of report.files) if (item.existed && item.backup) {
            if (hash(await fs.readFile(item.backup)) !== item.beforeHash) throw new Error(`${item.name}: Sicherung wurde verändert.`);
            backupFiles.set(item.name, item.backup);
          }
          plans.delete(device.id);
          plans.set(device.id, await current.run('Wiederherstellung vorbereiten', (client, signal) => service(device).prepare(client, [...backupFiles.keys()], signal, backupFiles))); nextTab = 'plan'; break;
        }
        case 'importNamesLocal': await vscode.commands.executeCommand('inform.importNameFiles', vscode.Uri.file(project.folder(device))); break;
        case 'graph': await vscode.commands.executeCommand('inform.showJobGraph', vscode.Uri.file(project.folder(device))); break;
        case 'robotLoad':await robotTools.handle(input,device);break;
        default: nextTab = await mcp.handle(input) || await robotTools.handle(input, device) || await engineering.handle(input, device); if (!nextTab) throw new Error('Unbekannte Studio-Aktion.');
      }
      // Archive baseline restoration must finish before the folder switch can
      // terminate this host. Demo/import callbacks load metadata first.
      if (['archiveImport', 'demoProject'].includes(input.action) && project.root && project.root !== previousRoot) await openWorkspace(project.root);
      if (!['connect', 'connectAll', 'select', 'openProject', 'compareFile', 'uploadFile', 'compareDownload', 'compareUpload', 'compareRefresh', 'apply', 'download', 'downloadAll', 'downloadPick', 'importNames', 'rewire'].includes(input.action)) message = 'Bereit · Aktion abgeschlossen';
    } catch (error) {
      if (error.transferReport) {
        try { await updateTransferComparison(project.device(), error.transferReport); }
        catch (updateError) { log.appendLine(`Dateianzeige: ${updateError.message}`); }
      }
      message = error.message; log.appendLine(`${new Date().toISOString()} ${error.stack || error.message}`);
      // Non-modal notifications resolve only when closed; never hold the action lock for that.
      void vscode.window.showErrorMessage(error.message);
    }
    finally { working = false; comparingFile = undefined; if (['connect','connectAll','saveDevice','robotImport','robotPreset','robotDemo','robotMapping'].includes(input.action)) syncDiagnosis(); try { await refresh(); } catch (error) { message = error.message; } if (['monitorStart','monitorRead','traceStart'].includes(input.action) && (!['diagnostics','robot'].includes(visibleTab) || panel?.visible === false)) engineering.pause(); publish({ showTab: viewGeneration === viewEpoch ? nextTab : undefined }); }
  }
  function requireOnline(current) {
    if (vscode.env.remoteName) throw new Error('HSES-Studio nur im lokalen VS-Code-Fenster verwenden.');
    if (current.snapshot().state !== 'online' || !current.connected) throw new Error('Zuerst Verbindung prüfen.');
  }
  const engineering = createEngineering({ project, vscode, context, service, session, dirty, publish, requireOnline, poller, monitorInterval,
    busy: () => working || !panel || [...sessions.values()].some(item => item.busy), foregroundBusy: () => working || !vscode.workspace.isTrusted, comparison: id => comparisons.get(id), refreshProject: open,
    snapshot: async (title, before, after) => {
      const key = crypto.randomBytes(12).toString('hex'); const left = vscode.Uri.parse(`inform-snapshot:/${key}/before.JBI`), right = vscode.Uri.parse(`inform-snapshot:/${key}/after.JBI`);
      snapshots.set(left.toString(), before); snapshots.set(right.toString(), after); await vscode.commands.executeCommand('vscode.diff', left, right, title);
    }
  });
  const robotTools = createRobotTools({ project, vscode, context, service, session, publish, requireOnline, poller, poseInterval, poseSource, post: value => panel?.webview.postMessage(value), busy: () => working || !panel || [...sessions.values()].some(item => item.busy) });
  const mcp = createStudioMcp({ project, vscode, context, service, session, dirty, robotTools, plans, comparisons, requireOnline, publish,
    viewerRequest: async (name, args, signal) => {
      const scope = viewerScope();
      if (!scope.visible || scope.deviceId !== args.deviceId) throw new Error('Live & 3D oder Positionen & Bahn für das ausgewählte Gerät sichtbar öffnen.');
      if (signal?.aborted) throw new Error('3D-Anfrage abgebrochen.');
      if (name === 'viewer_pose') { robotTools.setManual(project.device(), true); publish(); }
      return viewerBridge.request(name, args, signal);
    },
    pause: () => { engineering.pause(); robotTools.pause(); }, showTab: showTab => publish({ showTab }),
    preview: async (title, before, after) => {
      const key = crypto.randomBytes(12).toString('hex'), left = vscode.Uri.parse(`inform-snapshot:/${key}/before.JBI`), right = vscode.Uri.parse(`inform-snapshot:/${key}/after.JBI`);
      snapshots.set(left.toString(), before); snapshots.set(right.toString(), after); await vscode.commands.executeCommand('vscode.diff', left, right, title);
    },
    withOperation: async callback => {
      if (!panel || !vscode.workspace.isTrusted) throw new Error('Studio-Fenster öffnen und Workspace-Vertrauen prüfen.');
      if (working || [...sessions.values()].some(item => item.busy)) throw new Error('IDE ist beschäftigt. Später erneut lesen; Schreibaufträge niemals automatisch wiederholen.');
      working = true; message = 'MCP · KI-Auftrag wird bearbeitet'; publish();
      try { const result = await callback(); message = 'MCP · Auftrag abgeschlossen'; return result; }
      catch (e) { message = `MCP · ${e.message}`; throw e; }
      finally { working = false; try { await refresh(); } catch (e) { message = e.message; } publish(); }
    }
  });
  context.subscriptions.push(mcp);
  context.subscriptions.push(robotTools);
  let heartbeatNext = 0;
  poller.add({ ready: () => !!sessions.get(project.activeId)?.connected,
    due: () => Math.max(heartbeatNext, (Date.parse(sessions.get(project.activeId)?.lastSeen) || 0) + 15000),
    run: async () => { heartbeatNext = Date.now() + 15000; try { await sessions.get(project.activeId)?.poll(); } catch (error) { message = error.message; publish(); } }
  });
  const onProject = () => { publish(); };
  project.on('change', onProject);
  context.subscriptions.push(log, treeChanged, status,
    vscode.workspace.registerTextDocumentContentProvider('inform-snapshot', { provideTextDocumentContent: uri => snapshots.get(uri.toString()) || '' }),
    vscode.commands.registerCommand('inform.studio.open', show),
    vscode.commands.registerCommand('inform.rewire', async () => {
      await initialize;
      const editor = vscode.window.activeTextEditor;
      const editorRoot = project.root, editorDevice = project.activeId;
      let address;
      if (editor?.document.languageId === 'yaskawa-inform') {
        const owner = project.deviceFor(editor.document.uri.fsPath);
        if (!owner || owner.id !== project.activeId) { void vscode.window.showErrorMessage('Zuerst den Roboter dieses Jobs im Studio auswählen.'); return; }
        const symbols = require('./symbol-map'), line = editor.document.lineAt(editor.selection.active.line).text, column = editor.selection.active.character;
        address = (symbols.findSignalAt(line, column) || symbols.findVariableAt(line, column))?.text.replace(/^[-+]/, '');
      }
      if (editor?.document.languageId === 'yaskawa-inform') {
        if (!vscode.workspace.isTrusted) { void vscode.window.showErrorMessage('Umverdrahten benötigt einen vertrauenswürdigen Workspace.'); return; }
        if (!address) { void vscode.window.showErrorMessage('Keine Variable oder kein Signal unter dem Cursor.'); return; }
        if (editor.document.isDirty) {
          try {
            if (!await editor.document.save() || editor.document.isDirty) throw new Error('Der aktuelle Job konnte nicht gespeichert werden. Umverdrahten wurde abgebrochen.');
          } catch (error) { void vscode.window.showErrorMessage(error.message); return; }
        }
      }
      const fromEditor = editor?.document.languageId === 'yaskawa-inform';
      if (fromEditor && (project.root !== editorRoot || project.activeId !== editorDevice)) { void vscode.window.showErrorMessage('Roboterprojekt während des Speicherns geändert. Umverdrahten neu starten.'); return; }
      if (!fromEditor) await show();
      await handle({ action: 'rewire', deviceId: project.activeId, address }, fromEditor);
    }),
    vscode.commands.registerCommand('inform.studio.mcp.start', async () => { await show(); const file = await mcp.start(); publish({ showTab: 'mcp' }); return file; }),
    vscode.commands.registerCommand('inform.studio.mcp.stop', () => mcp.stop()),
    vscode.commands.registerCommand('inform.studio.mcp.config', async () => { await show(); const config = await mcp.config(); await vscode.window.showTextDocument(await vscode.workspace.openTextDocument({ language: 'json', content: JSON.stringify(config, null, 2) })); return config; }),
    vscode.commands.registerCommand('inform.studio.selectDevice', async id => { await show(); await handle({ action: 'select', id }); }),
    vscode.window.registerTreeDataProvider('inform.devices', {
      onDidChangeTreeData: treeChanged.event,
      getChildren: () => project.data?.devices || [],
      getTreeItem: device => { const item = new vscode.TreeItem(device.name); item.description = `${device.host}${device.id === project.activeId ? ' · aktiv' : ''}`; item.iconPath = new vscode.ThemeIcon('circuit-board'); item.command = { command: 'inform.studio.selectDevice', title: 'Gerät öffnen', arguments: [device.id] }; return item; }
    }),
    { dispose: () => { poller.dispose(); engineering.dispose(); resetSessions(); project.off('change', onProject); panel?.dispose(); } }
  );
  // Open project metadata without initiating any robot traffic.
  const initialize = (async () => {
    const root = await initialRoot(); if (!root) return false;
    if (!await containsProject(root)) { await open(root, true); return false; }
    const key = pendingKey(await fs.realpath(root)), pending = context.globalState?.get(key);
    const restoreView = typeof pending === 'number' && Date.now() - pending >= 0 && Date.now() - pending < 300000;
    if (pending !== undefined) await context.globalState.update(key, undefined);
    await open(root);
    if (restoreView) await vscode.commands.executeCommand('workbench.view.explorer');
    return restoreView;
  })().catch(error => { if (error.code !== 'ENOENT') log.appendLine(error.message); return false; });
  initialize.then(restoreView => { if (restoreView || vscode.workspace.getConfiguration('inform').get('studio.openOnStartup', false)) return show(); }).catch(error => log.appendLine(error.message));
  return {
    positionHeaderValues(uri, keys) {
      const device = uri?.scheme === 'file' && project.deviceFor(uri.fsPath);
      return device && vscode.workspace.isTrusted && !vscode.env.remoteName ? engineering.positionHeaderValues(device, keys) : {};
    },
    ladderTarget(uri) {
      const device = uri?.scheme === 'file' && project.deviceFor(uri.fsPath);
      if (!device) return undefined;
      const current = sessions.get(device.id), root = project.root;
      const key = JSON.stringify([root, device.id, device.host, device.port, device.monitorPort, device.profile, device.folder, device.readOnly]);
      const connected = !!current?.connected && current.device.host === device.host && current.device.port === device.port && current.device.monitorPort === device.monitorPort && vscode.workspace.isTrusted && !vscode.env.remoteName;
      const checkCurrent = () => {
        if (!connected || project.root !== root || project.deviceFor(uri.fsPath) !== device || !vscode.workspace.isTrusted || vscode.env.remoteName || !current.connected) throw new Error('Roboterverbindung oder Zuordnung geändert.');
      };
      return { key, device, connected, label: device.name + ' · ' + device.host, busy: working || [...sessions.values()].some(s => s.busy),
        files: {
          service: () => { checkCurrent(); return service(device); },
          run(label, operation) { checkCurrent(); return current.run(label, operation); }
        },
        run(operation) {
          checkCurrent();
          return current.run('Ladder-Livewerte lesen', (_, signal) => operation(signal), { background: true });
        }
      };
    }
  };
}

module.exports = { registerStudio };
