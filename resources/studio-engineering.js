'use strict';
(() => {
  const el = (tag, text, cls) => { const node = document.createElement(tag); if (text !== undefined) node.textContent = text; if (cls) node.className = cls; return node; };
  const pretty = value => value === undefined ? '—' : typeof value === 'boolean' ? (value ? 'ON' : 'OFF') : String(value);
  const timestamp = value => value ? new Date(value).toLocaleTimeString() : '—';
  const card = (title, ...children) => { const node = el('section', undefined, 'engineering-card'); node.append(el('h3', title), ...children); return node; };
  function table(headings, rows) {
    const table = el('table'), head = el('tr'), body = el('tbody');
    headings.forEach(text => head.append(el('th', text))); const thead = el('thead'); thead.append(head);
    rows.forEach(cells => { const row = el('tr'); cells.forEach(value => { const td = el('td'); td.append(value instanceof Node ? value : el('span', pretty(value))); row.append(td); }); body.append(row); });
    if (!rows.length) { const row = el('tr'), td = el('td', 'Noch keine Daten'); td.colSpan = headings.length; row.append(td); body.append(row); }
    table.append(thead, body); const wrap = el('div', undefined, 'table-wrap'); wrap.append(table); return wrap;
  }
  let scope, watchesDraft, queryDraft = '', replayIndex = 0, replayTimer, lastContext, filter = '', yaw = 35, pitch = 25;
  const stopReplay = () => { clearInterval(replayTimer); replayTimer = undefined; };
  const valuesTable = values => table(['Adresse', 'Name', 'Wert', 'Qualität', 'Zeit'], (values || []).map(v => [v.key, v.name, v.quality === 'good' ? pretty(v.value) : 'Unbekannt', v.quality === 'good' ? 'Gültig' : 'Unbekannt', timestamp(v.at)]));
  const catalogSelection = { variables: 'B', ios: 'IN' };
  const catalogNamed = { variables: false, ios: false };
  let catalogKey;
  const expandedUsages = new Set();
  function renderCatalog(context) {
    const { state, tab, root, send } = context;
    const catalog = state.engineering?.symbols;
    const types = tab === 'variables' ? ['B', 'I', 'D', 'S', 'P', 'R', 'BP', 'EX'] : ['IN', 'OT', 'IG', 'OG', 'IGH', 'OGH', 'IGU', 'OGU', 'EXIN', 'EXOUT', 'MREG', 'IO'];
    const key = JSON.stringify([scope, tab, catalog, state.busy, state.connection?.state, state.devices, state.engineering?.symbolValues, catalogSelection[tab], catalogNamed[tab]]);
    if (catalogKey === key && root.querySelector('[data-symbol-catalog]')) return;
    catalogKey = key;
    const panel = el('section', undefined, 'engineering-card'); panel.dataset.symbolCatalog = tab;
    panel.append(el('h3', tab === 'variables' ? 'Variablen' : 'IOs'));
    const controls = el('div', undefined, 'actions'), label = el('label', 'Anzeigen: '), select = el('select');
    select.setAttribute('aria-label', 'Namensfilter');
    for (const [value, title] of [['all', 'Alle'], ['named', 'Nur mit Namen']]) { const option = el('option', title); option.value = value; select.append(option); }
    select.value = catalogNamed[tab] ? 'named' : 'all';
    select.onchange = () => { catalogNamed[tab] = select.value === 'named'; renderCatalog(lastContext); };
    label.append(select); controls.append(label);
    const refresh = el('button', 'Aktualisieren'); refresh.disabled = !!state.busy || !state.activeId; refresh.onclick = () => send('readSymbols'); controls.append(refresh); panel.append(controls);
    const tabs = el('div', undefined, 'actions'); tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', tab === 'variables' ? 'Variablentyp' : 'Signaltyp');
    const rows = catalog?.rows || [];
    for (const type of types) {
      const b = el('button', type === 'IO' ? 'Netzwerk-IN (Bytes)' : type, catalogSelection[tab] === type ? 'primary' : '');
      b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(catalogSelection[tab] === type));
      b.tabIndex = catalogSelection[tab] === type ? 0 : -1;
      b.onkeydown = event => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const index = event.key === 'Home' ? 0 : event.key === 'End' ? types.length - 1 : (types.indexOf(type) + (event.key === 'ArrowRight' ? 1 : -1) + types.length) % types.length;
        catalogSelection[tab] = types[index]; renderCatalog(lastContext);
        root.querySelector('[aria-selected="true"]')?.focus();
      };
      b.onclick = () => { catalogSelection[tab] = type; renderCatalog(lastContext); }; tabs.append(b);
    }
    panel.append(tabs);
    const filtered = rows.filter(r => r.type === catalogSelection[tab] && (!catalogNamed[tab] || r.name.trim()));
    panel.append(el('p', filtered.length + (filtered.length === 1 ? ' Eintrag' : ' Einträge') + (tab === 'variables' ? ' · Standardbereiche und im Projekt bekannte Erweiterungen.' : ' · Lokale Projektadressen aus Jobs und Namensdateien.'), 'hint'));
    panel.append(table(['Adresse', 'Name', 'Wert / Zeitpunkt', 'Wert bearbeiten', 'Beschreibung', 'Verwendungen'], filtered.map(r => {
      const links = el('ul', undefined, 'usage-tree'), jobs = new Map();
      for (const usage of r.usages) {
        if (!jobs.has(usage.file)) jobs.set(usage.file, []);
        jobs.get(usage.file).push(usage);
      }
      for (const [file, usages] of jobs) {
        const item = el('li');
        const usageButton = (usage, label) => {
          const b = el('button', label); b.disabled = !!state.busy;
          b.onclick = () => send('openFile', { name: usage.file });
          return b;
        };
        if (usages.length === 1) item.append(usageButton(usages[0], usages[0].job + ' · Z' + usages[0].line));
        else {
          const id = JSON.stringify([scope, r.key, file]), group = el('details');
          group.open = expandedUsages.has(id);
          group.ontoggle = () => { if (group.open) expandedUsages.add(id); else expandedUsages.delete(id); };
          group.append(el('summary', usages[0].job + ' (' + usages.length + ')'));
          const children = el('ul');
          for (const usage of usages) { const child = el('li'); child.append(usageButton(usage, 'Zeile ' + usage.line)); children.append(child); }
          group.append(children); item.append(group);
        }
        links.append(item);
      }
      const nameCell = el('div'); nameCell.append(el('span', r.name || '—'));
      const rename = el('button', r.name ? 'Name ändern' : 'Name vergeben');
      rename.setAttribute('aria-label', 'Name für ' + r.address + ' ändern');
      rename.disabled = !!state.busy; rename.onclick = () => send('renameSymbol', { key: r.key });
      if (r.type !== 'IO') nameCell.append(rename);
      const sample = state.engineering?.symbolValues?.[r.key], online = state.connection?.state === 'online';
      const valueCell = el('div', sample && online ? (typeof sample.value === 'object' ? JSON.stringify(sample.value) : pretty(sample.value)) : 'Nicht gelesen');
      if (sample && online) valueCell.append(el('small', ' · Gelesen ' + timestamp(sample.at)));
      const edits = el('div', undefined, 'actions'), read = el('button', 'Lesen'), write = el('button', 'Wert ändern');
      read.setAttribute('aria-label', r.address + ' lesen'); write.setAttribute('aria-label', 'Wert für ' + r.address + ' ändern');
      read.disabled = !!state.busy || !online || !r.readable;
      write.disabled = !!state.busy || !online || !r.writable || state.devices.find(d => d.id === state.activeId)?.readOnly !== false;
      read.onclick = () => send('readSymbolValue', {key:r.key}); write.onclick = () => send('editSymbolValue', {key:r.key});
      edits.append(read, write); if (r.reason) edits.append(el('small', r.reason));
      return [r.address, nameCell, valueCell, edits, r.description || '—', r.usages.length ? links : 'Keine statische Verwendung'];
    })));
    if (!catalog) panel.append(el('p', state.activeId ? 'Projektadressen werden geladen. Bei Bedarf aktualisieren.' : 'Zuerst ein Gerät auswählen.', 'hint'));
    const previous = root.querySelector('[data-symbol-catalog]');
    if (catalog?.warnings?.length) {
      const warnings = el('details', undefined, 'catalog-warnings');
      warnings.open = previous?.querySelector('.catalog-warnings')?.open || false;
      warnings.append(el('summary', catalog.warnings.length + ' Hinweise zu Projektnamen'));
      const list = el('div', undefined, 'catalog-warning-list');
      list.tabIndex = 0; list.setAttribute('role', 'region'); list.setAttribute('aria-label', 'Hinweise zu Projektnamen');
      for (const warning of catalog.warnings) list.append(el('p', warning, 'hint'));
      warnings.append(list); panel.querySelector('.table-wrap').prepend(warnings);
    }
    const oldScroll = previous?.querySelector('.table-wrap');
    const scrollTop = previous?.dataset.symbolCatalog === tab ? oldScroll?.scrollTop || 0 : 0;
    const scrollLeft = previous?.dataset.symbolCatalog === tab ? oldScroll?.scrollLeft || 0 : 0;
    root.replaceChildren(panel);
    const scroll = panel.querySelector('.table-wrap');
    scroll.tabIndex = 0; scroll.setAttribute('role', 'region');
    scroll.setAttribute('aria-label', tab === 'variables' ? 'Variableneinträge' : 'IO-Einträge');
    scroll.scrollTop = scrollTop; scroll.scrollLeft = scrollLeft;
  }
  let diagnosticView, diagnosticScope, staticKey, staticNode;
  function text(node,value){const next=String(value);if(node.textContent!==next)node.textContent=next;}
  function liveTable(headings){
    const wrap=table(headings,[]),body=wrap.querySelector('tbody');body.replaceChildren();
    return {root:wrap,update(rows){
      if(!rows.length)rows=[['Noch keine Daten',...headings.slice(1).map(()=> '')]];
      while(body.rows.length>rows.length)body.deleteRow(body.rows.length-1);
      rows.forEach((cells,i)=>{const row=body.rows[i]||body.insertRow();cells.forEach((value,j)=>text(row.cells[j]||row.insertCell(),pretty(value)));});
    }};
  }
  function makeDiagnostics(){
    const root=el('div'),buttons={},actions=el('div',undefined,'actions');
    const send=(action,args={})=>lastContext.send(action,args);
    function button(label,action){const b=el('button',label);b.onclick=()=>send(action);buttons[action]=b;return b;}
    actions.append(button('Live lesen','monitorStart'),button('Einmal lesen','monitorRead'),button('Diagnose anhalten','monitorStop'),button('Aktiven Job öffnen','onlineJob'));
    const metrics=el('div',undefined,'metric-grid'),metricValues=[];
    for(const label of ['Betriebsart','Programm','Servo','Aktiver Job','Controllerzeile','Alarm']){const value=el('strong');metricValues.push(value);metrics.append(card(label,value));}
    const timing=el('p',undefined,'hint'),system=el('p',undefined,'hint'),statusLine=el('p',undefined,'hint'),errors=el('p',undefined,'error');
    const watches=el('textarea');watches.id='watchAddresses';watches.rows=3;watches.value=watchesDraft??(lastContext.state.engineering?.watches||[]).join('\n');watches.placeholder='B9, I0, IN#(1), OT#(1)';watches.setAttribute('aria-label','Watchadressen');watches.oninput=()=>{watchesDraft=watches.value;};
    const save=button('Watchliste speichern','saveWatches');save.onclick=()=>send('saveWatches',{watches:watches.value});
    const values={root:table(['Adresse','Name','Wert','Schreibwert','Qualität','Zeit'],[])},watchBody=values.root.querySelector('tbody'),writeRows=new Map();
    watchBody.replaceChildren();
    const writeAll=el('button','Alle schreiben'),writeStatus=el('p',undefined,'hint');writeStatus.setAttribute('role','status');
    let canWrite=false;
    const pending=()=>[...writeRows.values()].filter(row=>row.writable&&row.dirty&&(row.key.startsWith('S')||row.input.value.trim()!==''));
    function updateWriteButtons(){for(const row of writeRows.values())row.button.disabled=!canWrite||!pending().includes(row);writeAll.disabled=!canWrite||!pending().length;}
    const write=rows=>send('writeWatches',{entries:rows.map(row=>({key:row.key,value:row.input.value}))});
    writeAll.onclick=()=>write(pending());
    function updateWatches(state,data){
      canWrite=state.connection?.state==='online'&&!state.busy&&state.devices?.find(device=>device.id===state.activeId)?.readOnly===false;
      const samples=new Map((data.sample?.values||[]).map(value=>[value.key,value])),keys=data.watches||[];
      for(const [key,row] of writeRows)if(!keys.includes(key)){row.node.remove();writeRows.delete(key);}
      keys.forEach((key,index)=>{
        let row=writeRows.get(key);
        if(!row){
          const node=el('tr'),cells=Array.from({length:6},()=>el('td'));node.append(...cells);
          const input=el('input'),button=el('button','Schreiben');input.type='text';input.setAttribute('aria-label','Schreibwert für '+key);button.setAttribute('aria-label',key+' schreiben');
          row={key,node,cells,input,button,dirty:false};const controls=el('div',undefined,'watch-write-controls');controls.append(input,button);cells[3].append(controls);
          input.oninput=()=>{row.dirty=true;updateWriteButtons();};button.onclick=()=>write([row]);
          writeRows.set(key,row);
        }
        if(watchBody.children[index]!==row.node)watchBody.insertBefore(row.node,watchBody.children[index]||null);
        const value=samples.get(key);row.writable=(data.writableWatches||[]).includes(key);
        text(row.cells[0],key);text(row.cells[1],value?.name||'—');text(row.cells[2],value?.quality==='good'?pretty(value.value):'Unbekannt');text(row.cells[4],value?.quality==='good'?'Gültig':'Unbekannt');text(row.cells[5],timestamp(value?.at));
        row.input.disabled=!row.writable||!!state.busy;row.input.placeholder=row.writable?'Neuer Wert':'Nur lesbar';row.button.title=row.writable?'Wert schreiben und zurücklesen':'Adresse ist über HSES nur lesbar';
      });
      updateWriteButtons();text(writeStatus,data.writeResult||'Alle schreiben übernimmt die eingegebenen Schreibwerte.');
    }
    const edges=liveTable(['Zeit','Signal','Vorher','Nachher']),waits=liveTable(['Quellzeile','Anweisung','Beobachtete Operanden']);
    const traceActions=el('div',undefined,'actions'),traceInfo=el('p',undefined,'hint');traceActions.append(button('Aufzeichnen','traceStart'),button('Aufzeichnung stoppen','traceStop'),button('Aufzeichnung öffnen','traceOpen'));
    const playback=el('div'),waitCard=card('WAIT-Operanden im aktiven Job',waits.root,el('p','Alle statisch erkannten Warteanweisungen des Jobs; keine Bestätigung einer aktiven WAIT-Zeile oder Auswertung der gesamten Bedingung.','hint'));
    const more=el('details');more.open=lastContext.tab==='diagnostics';more.append(el('summary','Variablen, I/O & Aufzeichnung'));root.append(actions,metrics,timing,system,statusLine,errors,more);
    more.append(card('Variablen & I/O',el('p','Bis zu 32 Adressen: B/I/D/R/S, IN#(n), OT#(n), MREG#(n), IO[Byteadresse].','hint'),watches,save,writeAll,writeStatus,values.root),card('Signalaufzeichnung',traceActions,traceInfo,edges.root),playback,waitCard);
    let playbackKey,slider,replayLabel,replayValues;
    const watchRows=items=>(items||[]).map(v=>[v.key,v.name,v.quality==='good'?pretty(v.value):'Unbekannt',v.quality==='good'?'Gültig':'Unbekannt',timestamp(v.at)]);
    function showReplay(){const data=lastContext.state.engineering.playback,sample=data.samples[replayIndex];slider.value=replayIndex;text(replayLabel,`${data.samples.length?replayIndex+1:0} / ${data.samples.length} · ${sample?.at||'Leer'}${sample?.gap?' · ERFASSUNGSLÜCKE':''}`);replayValues.update(watchRows(sample?.values));}
    return {root,update(state,data){
      const sample=data.sample||{},status=sample.status,online=state.connection?.state==='online';
      Object.values(buttons).forEach(b=>{b.disabled=!!state.busy;});
      buttons.monitorStart.disabled ||= !online||data.enabled;buttons.monitorRead.disabled ||= !online||data.enabled;buttons.monitorStop.disabled=!data.enabled;buttons.onlineJob.disabled ||= !online;
      text(buttons.monitorStart,data.enabled?'Diagnose läuft':'Live lesen');
      buttons.traceStart.disabled ||= !online||!data.watches?.length||data.trace?.active;buttons.traceStop.disabled=!data.trace?.active;
      [status?(status.teach?'TEACH':status.play?'PLAY':'Unbekannt'):'Unbekannt',status?(status.running?'Läuft':'Steht'):'Unbekannt',status?pretty(status.servo):'Unbekannt',sample.job?.name||'Unbekannt',sample.job?.line??'—',status?(status.alarm?`${sample.alarm?.code??'Aktiv'} ${sample.alarm?.message||''}`:'Kein Alarm'):'Unbekannt'].forEach((value,i)=>text(metricValues[i],value));
      text(timing,`Abfrage: ${timestamp(sample.at)} – ${timestamp(sample.finished)} · ${sample.quality==='good'?'Gültig':sample.quality==='partial'?'Teilweise verfügbar':'Unbekannt'} · Soll ${sample.intervalMs||1000} ms${sample.actualIntervalMs===undefined?'':' · Ist '+sample.actualIntervalMs+' ms'}${sample.durationMs===undefined?'':' · Abfrage '+sample.durationMs+' ms'} · Einzelabfragen sind keine synchrone Echtzeitaufnahme.`);
      text(system,sample.system?`${sample.system.model} · ${sample.system.software} · ${sample.system.parameters}`:'');system.hidden=!sample.system;
      text(statusLine,status?`Remote: ${pretty(status.remote)} · Hold (Pendant / extern / Befehl): ${pretty(status.holdPendant)} / ${pretty(status.holdExternal)} / ${pretty(status.holdCommand)} · Fehler: ${pretty(status.error)}`:'');statusLine.hidden=!status;
      text(errors,Object.values(sample.errors||{}).join(' · '));errors.hidden=!errors.textContent;
      if(watchesDraft===undefined)watches.value=(data.watches||[]).join('\n');
      updateWatches(state,data);
      text(traceInfo,data.trace?`${data.trace.active?'Aufnahme läuft':'Aufnahme beendet'} · ${data.trace.count} Samples · ${data.trace.gaps} Lücken · ${data.trace.file}`:'Lokale JSONL-Aufzeichnung mit Zeitstempeln, Signaländerungen und Erfassungslücken.');
      edges.update((data.trace?.edges||[]).map(e=>[timestamp(e.at),e.key,pretty(e.before),pretty(e.after)]));
      waitCard.hidden=!data.waits?.length;waits.update((data.waits||[]).map(w=>[w.line,w.text,w.values.map(v=>`${v.key}: ${v.quality==='good'?pretty(v.value):'Unbekannt'}`).join(' · ')]));
      if(playbackKey!==data.playback?.header.at){
        playbackKey=data.playback?.header.at;replayIndex=0;stopReplay();playback.replaceChildren();
        if(data.playback){
          slider=el('input');slider.id='replayPosition';slider.type='range';slider.min='0';slider.setAttribute('aria-label','Aufzeichnungsposition');slider.oninput=()=>{stopReplay();replayIndex=Number(slider.value);showReplay();};
          replayLabel=el('p');replayValues=liveTable(['Adresse','Name','Wert','Qualität','Zeit']);
          const play=el('button','Abspielen / Pause');play.onclick=()=>{if(replayTimer){stopReplay();return;}replayTimer=setInterval(()=>{const trace=lastContext.state.engineering.playback;if(replayIndex>=trace.samples.length-1){stopReplay();return;}replayIndex++;showReplay();},Math.max(200,Math.min(5000,lastContext.state.engineering.playback.header.intervalMs||1000)));};
          playback.append(card('Offline-Wiedergabe',el('p',`Quelle: ${data.playback.header.device?.name||'Aufzeichnung'} · Wiedergabe in nominellen Erfassungsschritten; Zeitlücken bleiben markiert.`,'hint'),play,slider,replayLabel,replayValues.root));
        }
      }
      if(data.playback){slider.max=Math.max(0,data.playback.samples.length-1);showReplay();}
    }};
  }
  function projection(data) {
    const wrapper = el('div');
    if (!data) { wrapper.append(el('p', 'Wähle einen Job für die räumliche Vorschau seiner gespeicherten Ziele.', 'hint')); return wrapper; }
    wrapper.append(el('h4', data.name), el('p', data.note, 'hint'));
    const groups = [...new Set(data.segments.map(s => s.group))], select = el('select'); select.setAttribute('aria-label', 'Koordinatensystem');
    groups.forEach(group => { const option = el('option', group); option.value = group; select.append(option); });
    if (groups.includes(filter)) select.value = filter; else filter = groups[0];
    const controls = el('div', undefined, 'actions'); controls.append(select);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', '0 0 800 400'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'Statische räumliche Zielpunktvorschau'); svg.classList.add('path-preview');
    function draw() {
      svg.replaceChildren(); const segments = data.segments.filter(s => s.group === select.value);
      const rotate = point => { const a = yaw * Math.PI / 180, b = pitch * Math.PI / 180, [x, y, z] = point; const u = x * Math.cos(a) - y * Math.sin(a), v = x * Math.sin(a) + y * Math.cos(a); return [u, v * Math.sin(b) - z * Math.cos(b)]; };
      const all = segments.flatMap(s => s.points.map(p => rotate(p.xyz))); if (!all.length) return;
      const xs = all.map(p => p[0]), ys = all.map(p => p[1]), minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
      const scale = Math.min(680 / Math.max(1, maxX - minX), 280 / Math.max(1, maxY - minY));
      const coords = point => { const [x, y] = rotate(point.xyz); return [400 + (x - (minX + maxX) / 2) * scale, 200 + (y - (minY + maxY) / 2) * scale]; };
      const shape = (tag, attributes) => { const node = document.createElementNS(svg.namespaceURI, tag); for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value); svg.append(node); return node; };
      segments.forEach(segment => {
        if (segment.points.length > 1) shape('polyline', { points: segment.points.map(p => coords(p).join(',')).join(' '), class: 'path-line' });
        segment.points.forEach(p => { const [x, y] = coords(p); const point = shape('circle', { cx: x, cy: y, r: 5, class: 'path-point' }); const title = document.createElementNS(svg.namespaceURI, 'title'); title.textContent = `${p.id}: ${p.xyz.join(', ')} mm · ${p.instruction} · Zeile ${p.line}`; point.append(title); shape('text', { x: x + 9, y: y - 9, class: 'path-label' }).textContent = p.id; });
      });
    }
    select.onchange = () => { filter = select.value; draw(); };
    for (const [title, key, value] of [['Drehung', 'yaw', yaw], ['Neigung', 'pitch', pitch]]) {
      const label = el('label', title), range = el('input'); range.type = 'range'; range.min = '-180'; range.max = '180'; range.value = value; range.setAttribute('aria-label', title);
      range.oninput = () => { if (key === 'yaw') yaw = Number(range.value); else pitch = Number(range.value); draw(); }; label.append(range); controls.append(label);
    }
    wrapper.append(controls, svg); draw();
    wrapper.append(el('p', `${data.segments.reduce((sum, s) => sum + s.points.length, 0)} Zielvorkommen · ${data.omitted.length} nicht darstellbar · Koordinatensysteme werden getrennt dargestellt.`, 'hint'));
    if (data.omitted.length) wrapper.append(table(['Quellzeile', 'Nicht dargestellt'], data.omitted.map(p => [p.line, p.reason])));
    return wrapper;
  }
  function render(context) {
    lastContext = context; const { state, tab, send, root, detail } = context, data = state.engineering || {};
    const nextScope = `${state.root}/${state.activeId}`;
    if (scope !== nextScope) { scope = nextScope; catalogSelection.variables = 'B'; catalogSelection.ios = 'IN'; catalogNamed.variables = catalogNamed.ios = false; watchesDraft = undefined; queryDraft = ''; filter = ''; replayIndex = 0; stopReplay(); }
    if (!['diagnostics','robot'].includes(tab)) stopReplay();
    const active = document.activeElement, focus = root.contains(active) && active.id ? { id: active.id, start: active.selectionStart, end: active.selectionEnd } : undefined;
    const button = (label, action, extra = {}, disabled = false) => { const node = el('button', label); node.disabled = !!state.busy || disabled || (action === 'importNames' && state.connection?.state !== 'online'); node.onclick = () => send(action, extra); return node; };
    const actions = (...nodes) => { const node = el('div', undefined, 'actions'); node.append(...nodes); return node; };
    detail.hidden = tab !== 'compare' || !data.semantic;
    if (!detail.hidden) {
      const semantic = data.semantic;
      detail.replaceChildren(card(`${semantic.name} · Online → Offline`, el('p', semantic.categories.join(' · ') || 'Bytegleich'), el('p', semantic.complete ? 'Erkannte Inhaltsunterschiede; maximal 100 Textänderungen.' : 'Enthält nicht vollständig interpretierte Bereiche. Byte-Diff zusätzlich prüfen.', 'hint'), table(['Bereich', 'Online', 'Offline'], semantic.changes.map(c => [c.category, c.before, c.after]))));
      if (semantic.positions?.length) detail.append(table(['Position', 'Vorher: Frame / Tool', 'Nachher: Frame / Tool', 'Differenz der gespeicherten Komponenten'], semantic.positions.map(p => [p.id, `${p.before.frame} / ${p.before.tool}`, `${p.after.frame} / ${p.after.tool}`, p.delta ? p.delta.map(v => Number(v.toFixed(6))).join(', ') : 'Nicht im gleichen Bezugssystem'])));
    }
    if (['variables', 'ios'].includes(tab)) { renderCatalog(context); return; }
    if (!['diagnostics', 'robot', 'positions', 'help'].includes(tab)) return;
    if(tab==='diagnostics'||tab==='robot'){
      if(!diagnosticView||diagnosticScope!==scope){diagnosticScope=scope;diagnosticView=makeDiagnostics();}
      const host=tab==='robot'?root.querySelector('[data-robot-live]'):root;if(!host)return;
      if(diagnosticView.root.parentNode!==host)host.replaceChildren(diagnosticView.root);
      diagnosticView.update(state,data);return;
    }
    const nextStaticKey=JSON.stringify([scope,tab,state.busy,tab==='help'?state.connection?.state:undefined,tab==='positions'?[data.inspection,data.projection]:data.help]);
    if(staticKey===nextStaticKey&&staticNode?.parentNode===root)return;
    staticKey=nextStaticKey;
    root.replaceChildren();
    if (tab === 'positions') {
      root.append(actions(button('Quellen analysieren', 'inspect'), button('Job räumlich anzeigen', 'projection'), button('An Simulator übergeben', 'simulationExport')));
      const sceneHost = el('div'); sceneHost.dataset.robotScene = 'true'; root.append(sceneHost);
      const oldProjection = el('details'); oldProjection.append(el('summary', 'Zielpunkte und Bezugssysteme im Detail'), projection(data.projection)); root.append(oldProjection);
      const inspection = data.inspection;
      root.append(card('Gespeicherte Positionen', el('p', 'RECTAN: X/Y/Z in mm, Rx/Ry/Rz in Grad; zusätzliche Komponenten unverändert. PULSE: Achsrohwerte. Keine Laufzeitauflösung.', 'hint'), table(['Job / Position', 'Typ / Frame / Tool', 'Komponenten', 'Verwendungen'], (inspection?.positions || []).map(p => [button(`${p.job} · ${p.spelling}`, 'openFile', { name: p.file }), `${p.type} · ${p.frame} · ${p.tool ?? '?'}`, p.values.join(', '), p.usages.map(u => `Z${u.line}: ${u.text}`).join('\n') || 'Keine statische Verwendung']))));
      for (const definition of inspection?.definitions || []) {
        const details = el('details'); details.append(el('summary', `${definition.name} · ${definition.records?.length || 0} Definitionen`));
        if (definition.records) details.append(table(['Nummer', 'Name', 'TCP / User-Frame-Werte', 'Betroffene Jobs'], definition.records.map(r => [r.id, r.name || '—', (r.values || []).join(', ') || 'Keine kartesischen Werte erkannt', (r.jobs || []).join(', ')])));
        details.append(el('pre', definition.lines.map(l => `${l.line}: ${l.text}`).join('\n'))); root.append(card('Tool- und Frame-Definitionen', details));
      }
    }
    if (tab === 'help') {
      root.append(card('Projektwerkzeuge', actions(button('Namen vom Roboter importieren', 'importNames'), button('Lokale Namensdateien importieren …', 'importNamesLocal'), button('Roboterordner importieren', 'sourceImport'), button('Job aus Vorlage', 'template'), button('Formatierung vorschauen', 'formatPreview'), button('Projektarchiv exportieren', 'archiveExport'))));
      const query = el('input'); query.id = 'helpQuery'; query.type = 'search'; query.value = queryDraft; query.placeholder = 'WAIT, MOVJ, Positionen …'; query.setAttribute('aria-label', 'Hilfe durchsuchen'); query.oninput = () => { queryDraft = query.value; };
      const search = () => send('helpSearch', { query: query.value }); query.onkeydown = event => { if (event.key === 'Enter') search(); }; const searchButton = button('Suchen', 'helpSearch'); searchButton.onclick = search;
      root.append(card('INFORM-Hilfe & eigene Dokumentation', actions(query, searchButton, button('Hilfe zur Editorzeile', 'contextHelp')), el('p', 'Eigene Markdown- und Textdateien im Geräteordner unter .inform-help ablegen. Die Suche zeigt passende Textstellen.', 'hint')));
      for (const result of data.help || []) root.append(card(result.title, el('p', result.text), el('small', result.source)));
    }
    staticNode=root.firstChild;
    if (focus) { const node = document.getElementById(focus.id); if (node) { node.focus({ preventScroll: true }); if (typeof node.setSelectionRange === 'function' && focus.start !== null) node.setSelectionRange(focus.start, focus.end); } }
  }
  window.pidEngineering = { render };
})();
