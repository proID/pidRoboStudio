'use strict';
const api = acquireVsCodeApi();
const uiState = api.getState?.() || {};
const saveUiState = change => { Object.assign(uiState, change); api.setState?.(uiState); };
let sidebarOpen = uiState.sidebarOpen === true;
let state = { devices: [], files: [], history: [] };
let tab = 'files';
let renderPending = false;
function scheduleRender() {
  if (renderPending) return;
  renderPending = true;
  requestAnimationFrame(() => { renderPending = false; render(); });
}
const collapsedFileGroups = new Set();
let notifiedTab;
let showSkipped = false;
let selected = new Set();
let devicesKey, tableKey, mcpKey;
let tableScope;
const tableRows = new Map();
const labels = { equal: 'Gleich', changed: 'Geändert', 'online-only': 'Nur online', 'offline-only': 'Nur offline', error: 'Fehler', prepared: 'Vorbereitet', unchanged: 'Unverändert', verified: 'Verifiziert', failed: 'Fehlgeschlagen', uncertain: 'Ungewiss', acknowledged: 'Bestätigt', 'verification-mismatch': 'Rückleseabweichung', uploading: 'Wird übertragen', complete: 'Abgeschlossen', partial: 'Teilergebnis', cancelled: 'Abgebrochen', running: 'Läuft', validating: 'Wird geprüft' };
const $ = id => document.getElementById(id);
Object.assign(labels, { archived: 'Archiviert · Referenzjob', excluded: 'Vom Vergleich ausgeschlossen', 'not-compared': 'Noch nicht verglichen', comparing: 'Wird verglichen …' });
const element = (tag, text, className) => { const node = document.createElement(tag); if (text !== undefined) node.textContent = text; if (className) node.className = className; return node; };
const send = (action, extra = {}) => api.postMessage({ action, deviceId: state.activeId, types: [...document.querySelectorAll('#types input:checked')].map(input => input.value), names: [...selected], tab, ...extra });
function button(text, action) { const node = element('button', text); node.disabled = !!state.busy; node.onclick = action; return node; }
function renderSelection() {
  $('selection').textContent = `${selected.size} ausgewählt`;
  $('compare').textContent = selected.size ? `Auswahl vergleichen (${selected.size})` : 'Dateitypen vergleichen';
  $('download').textContent = selected.size ? `Auswahl laden (${selected.size})` : 'Dateitypen laden';
}
function render() {
  $('workspace').classList.toggle('sidebar-open', sidebarOpen);
  $('deviceSidebar').hidden = !sidebarOpen;
  $('toggleDevices').setAttribute('aria-expanded', String(sidebarOpen));
  const tabKey = JSON.stringify([state.root, state.activeId, tab]);
  if (state.activeId && notifiedTab !== tabKey) { notifiedTab = tabKey; send('viewTab', { tab }); }
  $('projectName').textContent = state.projectName || 'Kein Projekt geöffnet'; $('projectPath').textContent = state.root || 'Offline arbeiten oder einen Roboter hinzufügen';
  const nextDevicesKey = JSON.stringify([state.devices,state.activeId]);
  if (devicesKey !== nextDevicesKey) {
    devicesKey = nextDevicesKey;
    for (const target of ['devices', 'deviceChoices']) $(target).replaceChildren(...state.devices.map(device => {
      const node = button(device.name, () => { closeMenus(); selected.clear(); send('select', { id: device.id }); });
      node.className = 'device' + (device.id === state.activeId ? ' selected' : '');
      node.setAttribute('aria-pressed', String(device.id === state.activeId));
      node.append(element('small', `${device.host} · ${device.profile}`)); return node;
    }));
  }
  document.querySelectorAll('#devices button, #deviceChoices button').forEach(b => { b.disabled = !!state.busy; });
  const device = state.devices.find(item => item.id === state.activeId);
  $('welcome').hidden = !!device || !$('deviceEditor').hidden;
  $('engineering').hidden = !device || !$('deviceEditor').hidden;
  $('devicePicker').hidden = !device || !$('deviceEditor').hidden;
  $('addDevice').disabled = !state.projectName || state.busy;
  $('welcomeAddDevice').disabled = $('addDevice').disabled;
  $('projectDocs').disabled = !state.projectName || state.busy;
  $('robotDocs').disabled = !device || state.busy;
  if (device) {
    $('deviceName').textContent = device.name; $('deviceAddress').textContent = `${device.host} · ${device.profile}${device.readOnly !== false ? ' · Nur lesend' : ''}`;
    $('deviceAddress').title = `${device.host}:${device.port} · ${device.folder}`;
    const connection = state.connection || {};
    $('connection').textContent = ({ online: 'HSES erreichbar', offline: 'Offline', checking: 'Wird geprüft', unknown: 'Unbekannt' })[connection.state] || 'Offline';
    $('connection').className = `badge ${connection.state || ''}`;
    $('lastSeen').textContent = `Verbindung vom lokalen Engineering-PC · Letzte Antwort: ${connection.lastSeen ? new Date(connection.lastSeen).toLocaleString() : 'noch keine'}${connection.error ? ' · ' + connection.error : ''}`;
    const busy = !!state.busy;
    const connected = connection.connected ?? connection.state === 'online';
    $('connect').textContent = connected ? 'Trennen' : 'Verbinden';
    $('connect').dataset.action = connected ? 'disconnect' : 'connect';
    ['connect', 'compare', 'prepare', 'download', 'downloadPick', 'downloadAll', 'editDevice', 'graph', 'importNames', 'rewire', 'openLadder'].forEach(id => $(id).disabled = busy);
    $('connect').disabled = !connected && busy;
    const anyConnected = state.devices.some(item => {
      const current = item.id === state.activeId ? connection : state.liveDevices?.find(live => live.id === item.id)?.connection;
      return current?.connected ?? current?.state === 'online';
    });
    $('connectAll').textContent = anyConnected ? 'Alle trennen' : 'Alle verbinden';
    $('connectAll').dataset.action = anyConnected ? 'disconnectAll' : 'connectAll';
    $('connectAll').disabled = busy && !anyConnected;
    $('connectAll').title = anyConnected ? 'Alle Roboterverbindungen beenden' : 'Alle Roboter im Projekt verbinden';
    ['compare', 'prepare', 'download', 'downloadPick', 'downloadAll', 'importNames'].forEach(id => $(id).disabled ||= connection.state !== 'online');
    $('disconnect').disabled = connection.state === 'offline' && !busy;
    $('apply').disabled = busy || device.readOnly !== false || state.plan?.state !== 'prepared' || connection.state !== 'online';
    document.querySelectorAll('#types input').forEach(input => { input.disabled = busy; });
  }
  $('message').textContent = state.message || 'Bereit'; $('cancel').hidden = !state.busy;
  renderSelection();
  document.querySelectorAll('nav [data-tab]').forEach(node => {
    node.classList.toggle('active', node.dataset.tab === tab);
    node.disabled = !device || !!state.busy || !$('deviceEditor').hidden;
    if (node.dataset.tab === tab) node.setAttribute('aria-current', 'page'); else node.removeAttribute('aria-current');
  });
  document.querySelectorAll('[data-tab-group]').forEach(node => node.classList.toggle('active', node.dataset.tabGroup.split(' ').includes(tab) && !!device));
  $('viewTitle').textContent = ({ files: 'Projektdateien', compare: 'Online / Offline', plan: 'Transfer vorbereiten', history: 'Verlauf & Sicherungen' })[tab] || '';
  $('types').hidden = !['files', 'compare'].includes(tab);
  $('compare').hidden = !['files', 'compare'].includes(tab);
  document.querySelector('.file-tools').hidden = tab !== 'files';
  $('planActions').hidden = tab !== 'plan' || !state.plan;
  $('fileActions').hidden = !['files', 'compare'].includes(tab);
  $('comparisonFilter').hidden = tab !== 'compare';
  $('showSkipped').checked = showSkipped;
  const advanced = ['variables', 'ios', 'diagnostics', 'positions', 'help', 'robot', 'control', 'mcp'].includes(tab);
  $('advanced').hidden = !advanced; $('fileToolbar').hidden = advanced; $('fileTable').hidden = advanced;
  $('summary').hidden = advanced; $('tableHint').hidden = advanced;
  $('baselineActions').hidden = tab !== 'compare'; $('historyActions').hidden = tab !== 'history';
  if(tab==='positions')window.pidEngineering?.render({ state, tab, send, uiState, saveUiState, root: $('advanced'), detail: $('semanticDetails') });
  window.pidRobot?.render({ state, tab, send, root: $('advanced'), detail: $('semanticDetails') });
  if(!['robot','positions'].includes(tab))window.pidEngineering?.render({ state, tab, send, uiState, saveUiState, root: $('advanced'), detail: $('semanticDetails') });
  if (tab === 'mcp' && (mcpKey!==JSON.stringify([state.mcp,state.busy,state.activeId,state.root])||!$('advanced').querySelector('[data-mcp-panel]'))) {
    mcpKey=JSON.stringify([state.mcp,state.busy,state.activeId,state.root]);
    const mcp = state.mcp || {}, card = element('section', undefined, 'engineering-card'), actions = element('div', undefined, 'actions');
    card.dataset.mcpPanel='true';
    card.append(element('h3', 'KI-Anbindung · MCP'), element('p', mcp.running ? 'Aktiv · Lokaler Zugriff auf dieses Projekt' : 'Ausgeschaltet'));
    card.append(element('p', 'Deinen KI-Client über die erzeugte Konfiguration verbinden. Dateiänderungen werden als Diff angezeigt; lokale Änderungen, Uploads und Steuerbefehle benötigen eine Bestätigung in der IDE. Die Geräteeinstellung „Nur lesend“ bleibt verbindlich.', 'hint'));
    const start = button('MCP starten', () => send('mcpStart')); start.disabled ||= !!mcp.running;
    const stop = button('MCP stoppen', () => send('mcpStop')); stop.disabled = !mcp.running;
    actions.append(start, stop, button('Client-Konfiguration anzeigen', () => send('mcpConfig'))); card.append(actions);
    card.append(element('p', 'Die IDE und dieses Studio-Fenster müssen geöffnet bleiben. MCP startet nicht automatisch. Die Konfiguration enthält keinen Zugangstoken; die lokale Verbindungsdatei gehört zu deinem Benutzerkonto.', 'hint'));
    if (mcp.pending) card.append(element('p', `${mcp.pending} KI-Anfrage(n) aktiv · Ausstehende Bestätigungen erscheinen als IDE-Dialog.`));
    if (mcp.last) card.append(element('pre', `${mcp.last.tool} · ${mcp.last.state}\n${mcp.last.at}${mcp.last.error ? '\n' + mcp.last.error : ''}`));
    const list = element('ul'); for (const tool of mcp.tools || []) list.append(element('li', `${tool.name} · ${tool.readOnly ? 'Lesen / Prüfen' : 'Änderung mit IDE-Bestätigung'}`)); card.append(list); $('advanced').replaceChildren(card);
  }
  if(advanced)return;
  let data = tab === 'files' ? state.files : tab === 'compare' ? state.comparison?.files || [] : tab === 'plan' ? state.plan?.files || [] : state.history;
  if (tab === 'files') {
    const compared = new Map((state.comparison?.files || []).map(item => [item.name, item]));
    data = data.map(item => ({ status: 'not-compared', ...compared.get(item.name), ...item }));
  }
  if (tab === 'compare') {
    const entries = new Map(data.map(item => [item.name, item]));
    for (const name of [...(state.comparison?.skipped || []).map(item => item.name), ...(device?.archivedJobs || []), ...(device?.comparisonExcludedFiles || [])]) {
      if (!entries.has(name)) entries.set(name, { name, status: 'not-compared' });
    }
    data = [...entries.values()];
  }
  if (['files', 'compare'].includes(tab)) data = data.map(item => ({ ...item, comparing: item.name === state.comparingFile, archived: !!device?.archivedJobs?.includes(item.name), excluded: !!device?.comparisonExcludedFiles?.includes(item.name) }));
  const skippedCount = data.filter(item => item.archived || item.excluded).length;
  if (tab === 'compare' && !showSkipped) data = data.filter(item => !item.archived && !item.excluded);
  if (['files', 'compare'].includes(tab)) {
    const visible = new Set(data.map(item => item.name));
    for (const name of selected) if (!visible.has(name)) selected.delete(name);
    renderSelection();
  }
  $('summary').textContent = tab === 'compare' ? `${data.length} angezeigt · ${skippedCount} vom Vergleich ausgenommen · ${state.comparison?.finished ? new Date(state.comparison.finished).toLocaleString() : 'Noch kein Vergleich'} · Bytevergleich` : tab === 'plan' ? (state.plan ? `${state.plan.device.name} · ${state.plan.device.host}:${state.plan.device.port} · ${labels[state.plan.state] || state.plan.state}` : 'Dateien auswählen und „Upload prüfen“ aufrufen.') : `${data.length} Einträge`;
  const nextTableKey=JSON.stringify([tab,state.root,state.activeId,data,state.busy,state.connection?.state,device?.readOnly,state.comparison?.id,[...selected]]);
  if(tableKey===nextTableKey)return;tableKey=nextTableKey;
  const scrollContainers = [document.querySelector('.workspace > main'), $('fileTable')];
  const scrollPositions = scrollContainers.map(node => ({ node, top: node.scrollTop, left: node.scrollLeft }));
  $('tableHead').replaceChildren(); const head = element('tr');
  (tab === 'history' ? ['Zeitpunkt', 'Aktion', 'Ergebnis', ''] : ['', 'Datei', 'Status', '']).forEach(title => head.append(element('th', title))); $('tableHead').append(head);
  const nextTableScope = JSON.stringify([tab, state.root, state.activeId]);
  const preserveScroll = tableScope === nextTableScope, scrollX = window.scrollX, scrollY = window.scrollY;
  if (!preserveScroll) { tableScope = nextTableScope; tableRows.clear(); $('rows').replaceChildren(); }
  const rows = data.map(item => {
    const key = tab === 'history' ? item.id : item.name, content = JSON.stringify(item);
    const cached = tableRows.get(key);
    if (cached?.content === content) return cached.row;
    const row = element('tr');
    tableRows.set(key, { row, content });
    if (tab === 'history') {
      row.append(element('td', new Date(item.started).toLocaleString()), element('td', ({ compare: 'Vergleich', upload: 'Upload', download: 'Download', restore: 'Wiederherstellung' })[item.kind] || item.kind), element('td', labels[item.state] || item.state, item.state));
      const actions = element('td'); actions.append(button('Bericht', () => send('report', { id: item.id })));
      if (['upload', 'restore'].includes(item.kind) && item.files.some(file => file.existed)) actions.append(button('Sicherung vorbereiten', () => send('restore', { id: item.id })));
      if (item.kind === 'download' && item.files.some(file => file.backupHash)) actions.append(button('Lokal wiederherstellen', () => send('restoreLocal', { id: item.id })));
      row.append(actions); return row;
    }
    const boxCell = element('td'); const box = element('input'); box.type = 'checkbox'; box.checked = selected.has(item.name); box.disabled = !!state.busy || tab === 'plan'; box.setAttribute('aria-label', `${item.name} auswählen`);
    box.onchange = () => { if (box.checked) selected.add(item.name); else selected.delete(item.name); renderSelection(); };
    boxCell.append(box); const name = element('td', item.name); if (item.error) name.append(element('small', item.error));
    if (item.transferNote) name.append(element('small', item.transferNote));
    const skipped = item.archived || item.excluded;
    const status = item.comparing ? 'comparing' : item.archived ? 'archived' : item.excluded ? 'excluded' : item.status || item.state || 'offline-only';
    if (item.archived && item.excluded) name.append(element('small', 'Zusätzlich vom Vergleich ausgeschlossen'));
    if (item.semantic?.categories?.length) name.append(element('small', item.semantic.categories.join(' · ')));
    const statusCell = element('td', labels[status] || status, status);
    if (status === 'equal' && item.headerOnly) statusCell.append(element('small', 'Unterschiedliche Aktualwerte'));
    if (item.baseline && item.baseline !== 'no-baseline') statusCell.append(element('small', ({ unchanged: 'Zur Basis unverändert', 'same-change': 'Beidseitig identisch geändert', 'local-changed': 'Offline geändert', 'online-changed': 'Online geändert', conflict: 'KONFLIKT zur Basis', unknown: 'Ungeklärt' })[item.baseline] || item.baseline));
    row.append(boxCell, name, statusCell);
    const actions = element('td');
    if (['files', 'compare'].includes(tab)) {
      const rules = element('details'); rules.append(element('summary', 'Markierung'));
      const addRule = (label, rule, enabled) => {
        const node = button(label, () => send('setFileRule', { name: item.name, rule, enabled }));
        node.setAttribute('aria-label', `${label}: ${item.name}`); rules.append(node);
      };
      if (item.name.endsWith('.JBI')) addRule(item.archived ? 'Archivierung aufheben' : 'Als archiviert markieren', 'archivedJobs', !item.archived);
      addRule(item.excluded ? 'Vergleichsausschluss aufheben' : 'Vom Vergleich ausschließen', 'comparisonExcludedFiles', !item.excluded);
      actions.append(rules);
    }
    if (tab === 'files') {
      actions.append(button('Öffnen', () => send('openFile', { name: item.name })));
      for (const [label, action] of [['Vergleichen', 'compareFile'], ['Vom Roboter laden', 'download'], ['Zum Roboter senden', 'uploadFile']]) {
        const node = button(label, () => send(action, { name: item.name, names: [item.name] }));
        node.dataset.fileAction = action; node.setAttribute('aria-label', `${label}: ${item.name}`); actions.append(node);
      }
    }
    if (tab === 'compare' && !skipped && item.status === 'not-compared') {
      const node = button('Jetzt vergleichen', () => send('compareFile', { name: item.name, names: [item.name] })); node.dataset.fileAction = 'compareFile'; actions.append(node);
    }
    if (['files', 'compare'].includes(tab) && !skipped && item.status !== 'not-compared' && !item.error) actions.append(button('Unterschied', () => send('diff', { name: item.name, kind: 'compare' })));
    if (tab === 'compare' && !skipped && item.status !== 'not-compared' && !item.error) actions.append(button('Inhalt', () => send('semantic', { name: item.name })));
    if (tab === 'compare' && !skipped && item.error) { const refresh = button('Datei aktualisieren', () => send('compareRefresh', { name: item.name, reportId: state.comparison.id })); refresh.dataset.transfer = 'compareRefresh'; actions.append(refresh); }
    if (tab === 'compare' && !skipped && !item.error && ['equal', 'changed', 'online-only', 'offline-only'].includes(item.status)) {
      const addTransfer = (label, action, upload) => {
        const node = button(label, () => send(action, { name: item.name, reportId: state.comparison.id, names: [item.name] }));
        node.disabled ||= state.connection?.state !== 'online' || !state.comparison?.id || (upload && device?.readOnly !== false);
        node.title = upload && device?.readOnly !== false ? 'Gerät ist nur lesend freigegeben.' : `${item.name}: ${upload ? 'Offline → Roboter' : 'Online → Offline'} · Direkt übertragen und bisherigen Stand sichern`;
        node.setAttribute('aria-label', `${label}: ${item.name}`); node.dataset.transfer = action; actions.append(node);
      };
      if (item.online) addTransfer('Online übernehmen', 'compareDownload', false);
      if (item.offline) addTransfer('Zum Roboter senden', 'compareUpload', true);
    }
    if (tab === 'plan') actions.append(button('Unterschied', () => send('diff', { name: item.name, kind: 'plan' })));
    row.append(actions); return row;
  });
  const retained = new Set(rows);
  for (const row of [...$('rows').children]) if (!retained.has(row)) row.remove();
  rows.forEach((row, index) => {
    if ($('rows').children[index] !== row) $('rows').insertBefore(row, $('rows').children[index] || null);
    const box = row.querySelector('input[type=checkbox]');
    if (box) { box.checked = selected.has(data[index].name); box.disabled = !!state.busy || tab === 'plan'; }
    row.querySelectorAll('button').forEach(node => {
      node.disabled = !!state.busy;
      if (node.dataset.fileAction) {
        const upload = node.dataset.fileAction === 'uploadFile';
        node.disabled ||= state.connection?.state !== 'online' || (upload && device?.readOnly !== false);
        if (upload) node.title = device?.readOnly !== false ? 'Gerät ist nur lesend freigegeben.' : 'Diese Datei direkt übertragen und bisherigen Stand sichern';
      }
      if (node.dataset.transfer) {
        const upload = node.dataset.transfer === 'compareUpload';
        node.disabled ||= state.connection?.state !== 'online' || !state.comparison?.id || (upload && device?.readOnly !== false);
        node.title = node.dataset.transfer === 'compareRefresh' ? 'Nur diese Datei neu lesen und vergleichen.' : upload && device?.readOnly !== false ? 'Gerät ist nur lesend freigegeben.' : `${data[index].name}: ${upload ? 'Offline → Roboter' : 'Online → Offline'} · Direkt übertragen und bisherigen Stand sichern`;
      }
    });
  });
  if (tab === 'files') {
    const rowByName = new Map(data.map((item, index) => [item.name, rows[index]]));
    for (const group of InformFileGroups.groupFiles(data)) {
      const key = JSON.stringify([state.root, state.activeId, group.id]);
      const header = element('tr'), cell = element('th'); cell.colSpan = 4;
      const toggle = button('', () => {
        if (collapsedFileGroups.has(key)) collapsedFileGroups.delete(key); else collapsedFileGroups.add(key);
        update();
      });
      const update = () => {
        const collapsed = collapsedFileGroups.has(key);
        toggle.textContent = (collapsed ? '▸ ' : '▾ ') + group.label + ' · ' + group.files.length;
        toggle.setAttribute('aria-expanded', String(!collapsed));
        for (const item of group.files) rowByName.get(item.name).hidden = collapsed;
      };
      update(); cell.append(toggle); header.append(cell); $('rows').append(header);
      for (const item of group.files) $('rows').append(rowByName.get(item.name));
    }
  }
  for (const [key, cached] of tableRows) if (!retained.has(cached.row)) tableRows.delete(key);
  if (!data.length) { const row = element('tr'); const cell = element('td', 'Keine Einträge'); cell.colSpan = 4; row.append(cell); $('rows').append(row); }
  $('tableHint').textContent = tab === 'files' ? 'Dateien markieren, um nur die Auswahl zu vergleichen oder zu laden. Die Zeilenaktionen gelten nur für die jeweilige Datei. „Einzelne Dateien laden …“ zeigt die Online-Dateien der markierten Typen, auch ohne lokale Kopie. Ohne Auswahl gelten die Dateitypen.' : tab === 'compare' ? 'Mit Auswahl werden nur markierte Dateien verglichen oder geladen, sonst die gewählten Dateitypen. „Unterschied“ zeigt Abweichungen. Transfers aktualisieren nur betroffene Zeilen. Bei geändertem Stand die gewünschte Aktion erneut anklicken.' : tab === 'plan' ? 'Bei Teilfehlern zeigt der Verlauf das Ergebnis jeder Datei. Kein automatisches Zurückrollen.' : 'Berichte und Sicherungen werden lokal im Erweiterungsspeicher aufbewahrt.';
  if (preserveScroll) {
    // The workspace and table scroll independently of the fixed-height window.
    for (const { node, top, left } of scrollPositions) { node.scrollTop = top; node.scrollLeft = left; }
    window.scrollTo(scrollX, scrollY);
  }
}
for (const type of ['JBI', 'DAT', 'CND', 'PRM', 'SYS', 'LST']) { const label = element('label'); const input = element('input'); input.type = 'checkbox'; input.value = type; input.checked = type === 'JBI'; label.append(input, document.createTextNode(type)); $('types').append(label); }
function closeMenus() { document.querySelectorAll('.studio-menu[open]').forEach(menu => { menu.open = false; }); }
document.querySelectorAll('.studio-menu').forEach(menu => {
  menu.addEventListener('toggle', () => { if (menu.open) document.querySelectorAll('.studio-menu[open]').forEach(other => { if (other !== menu) other.open = false; }); });
});
document.addEventListener('click', event => { if (!event.target.closest('.studio-menu')) closeMenus(); });
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') { const menu = event.target.closest('.studio-menu[open]') || document.querySelector('.studio-menu[open]'); closeMenus(); menu?.querySelector('summary')?.focus(); }
});
document.querySelectorAll('[data-action]').forEach(node => node.onclick = () => { closeMenus(); send(node.dataset.action); });
$('showSkipped').onchange = () => { showSkipped = $('showSkipped').checked; render(); };
document.querySelectorAll('[data-tab]').forEach(node => node.onclick = () => { closeMenus(); tab = node.dataset.tab; selected.clear(); render(); });
$('toggleDevices').onclick = () => { sidebarOpen = !sidebarOpen; saveUiState({ sidebarOpen }); render(); };
$('closeDevices').onclick = () => { sidebarOpen = false; saveUiState({ sidebarOpen }); render(); $('toggleDevices').focus(); };
function edit(device) {
  const form = $('deviceForm'); form.reset();
  form.dataset.mode = device ? 'edit' : 'create';
  // Hidden inputs retain their assigned value across reset(); clear it explicitly.
  form.elements.namedItem('id').value = device?.id || '';
  for (const key of ['name', 'host', 'profile', 'port', 'monitorPort', 'folder', 'languageLevel']) if (device?.[key] !== undefined) form.elements.namedItem(key).value = device[key];
  form.elements.namedItem('customInstructions').value = (device?.customInstructions || []).join(', ');
  form.elements.namedItem('readOnly').checked = device?.readOnly !== false;
  $('formTitle').textContent = device ? 'Roboter bearbeiten' : 'Roboter hinzufügen'; $('deviceEditor').hidden = false; render();
}
$('addDevice').onclick = $('welcomeAddDevice').onclick = () => edit(); $('editDevice').onclick = () => { closeMenus(); edit(state.devices.find(item => item.id === state.activeId)); };
$('cancelEdit').onclick = () => { $('deviceEditor').hidden = true; render(); };
  $('deviceForm').onsubmit = event => { event.preventDefault(); const device = Object.fromEntries(new FormData(event.target)); device.port = Number(device.port); device.monitorPort = Number(device.monitorPort); device.customInstructions = String(device.customInstructions || '').split(/[\s,;]+/).filter(Boolean); device.readOnly = event.target.elements.namedItem('readOnly').checked; send('saveDevice', { device, mode: event.target.dataset.mode }); };
window.addEventListener('message', event => {
  if (event.data.type !== 'state') return;
  const next = event.data.state;
  if (next.activeId !== state.activeId || next.root !== state.root) { selected.clear(); showSkipped = false; }
  if (next.root !== state.root) tab = 'files';
  if (next.showTab) { tab = next.showTab === 'diagnostics' && tab !== 'diagnostics' ? 'robot' : next.showTab; selected.clear(); }
  if (next.closeEditor) $('deviceEditor').hidden = true;
  state = next; scheduleRender();
});
send('ready');
// Expire displayed values even when a long request or host interruption prevents updates.
setInterval(() => {
  window.pidEngineering?.expireValues();
  const sample = state.engineering?.sample;
  if (sample?.finished && sample.quality !== 'unknown' && Date.now() - Date.parse(sample.finished) > Math.max(5000,(sample.intervalMs||1000)*3)) {
    state.engineering.sample = { quality: 'unknown', values: [], errors: { freshness: 'Werte veraltet' } };
    state.engineering.waits = []; render();
  }
}, 1000);
