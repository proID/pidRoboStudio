'use strict';
(() => {
  function formatUserGroupValue(value, format = 'dword') {
    if (!Number.isInteger(value) || value < 0 || value > 0xFFFFFFFF) return 'Unbekannt';
    return String(format === 'dint' && value >= 0x80000000 ? value - 0x100000000 : value);
  }
  if (typeof module === 'object' && module.exports) { module.exports = { formatUserGroupValue }; return; }
  const el = (tag, text, cls) => { const node = document.createElement(tag); if (text !== undefined) node.textContent = text; if (cls) node.className = cls; return node; };
  const pretty = value => value === undefined ? '—' : typeof value === 'boolean' ? (value ? 'ON' : 'OFF') : String(value);
  const timestamp = value => value ? new Date(value).toLocaleTimeString() : '—';
  function positionValue(display) {
    const block = el('div', undefined, 'position-value');
    const meta = el('div', undefined, 'position-meta'); meta.append(el('strong', display.title));
    for (const [label, value] of display.metadata) meta.append(el('span', label + ' ' + value));
    const axes = el('dl', undefined, 'position-components');
    for (const axis of display.axes.slice(0, 6)) { const item = el('div'); item.append(el('dt', axis.label + ' · ' + axis.unit), el('dd', axis.text)); axes.append(item); }
    block.append(meta, axes);
    if (display.axes.length > 6) block.append(el('div', display.axes.slice(6).map(axis => axis.label + ': ' + axis.text + ' ' + axis.unit).join(' · '), 'position-extra'));
    return block;
  }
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
  const catalogFilter = { variables: 'all', ios: 'all' };
  const catalogRowSelection = { variables: undefined, ios: undefined };
  const catalogDetailExpanded = { variables: false, ios: false };
  let catalogKey, catalogView, viewportObserver, viewportResize, viewportTimer, viewportSubscription, forceViewport = false;
  const visibleRows = new Set();
  function stopViewport(notify = true) {
    clearTimeout(viewportTimer); viewportObserver?.disconnect(); viewportResize?.disconnect(); visibleRows.clear();
    if (notify && viewportSubscription && lastContext) lastContext.send('visibleSymbols', { ...viewportSubscription, keys: [] });
    if (notify) viewportSubscription = undefined; catalogView = undefined;
  }
  function scheduleViewport(force = false) {
    forceViewport ||= force; clearTimeout(viewportTimer);
    viewportTimer = setTimeout(() => {
      if (!catalogView || !lastContext) return;
      const { state, tab, root, send } = lastContext, { wrap, rows } = catalogView;
      const bounds = wrap.getBoundingClientRect(), header = wrap.querySelector('thead')?.getBoundingClientRect();
      const top = Math.max(bounds.top, header?.bottom || bounds.top), bottom = bounds.bottom;
      const keys = document.hidden || root.hidden || !['variables', 'ios'].includes(tab) || bounds.height <= 0 ? [] : [...visibleRows].filter(node => {
        const box = node.getBoundingClientRect(); return box.bottom > top && box.top < bottom;
      }).sort((a, b) => a.sectionRowIndex - b.sectionRowIndex).map(node => rows.get(node)).filter(row => row?.readable).map(row => row.key).slice(0, 256);
      const next = { deviceId: state.activeId, root: state.root, tab, keys };
      if (forceViewport || JSON.stringify(next) !== JSON.stringify(viewportSubscription)) { viewportSubscription = next; forceViewport = false; send('visibleSymbols', next); }
    }, 100);
  }
  function watchViewport(wrap, rows) {
    viewportObserver = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) visibleRows.add(entry.target); else visibleRows.delete(entry.target);
      scheduleViewport();
    }, { root: wrap });
    for (const row of rows.keys()) viewportObserver.observe(row);
    viewportResize = new ResizeObserver(() => scheduleViewport()); viewportResize.observe(wrap);
    wrap.addEventListener('scroll', () => scheduleViewport(), { passive: true });
  }
  document.addEventListener('visibilitychange', () => scheduleViewport(true));
  const expandedUsages = new Set();
  const valueDrafts = new Map();
  function renderCatalog(context) {
    const { state, tab, root, send } = context;
    const catalog = state.engineering?.symbols;
    const types = tab === 'variables' ? ['B', 'I', 'D', 'S', 'P', 'R', 'BP', 'EX'] : ['IN', 'OT', 'IG', 'OG', 'IGH', 'OGH', 'IGU', 'OGU', 'EXIN', 'EXOUT', 'SPECIFIC', 'PSEUDO', 'CONTROL', 'MREG', 'IO'];
    const key = JSON.stringify([scope, tab, catalog, state.busy, state.connection?.state, state.devices, catalogSelection[tab], catalogFilter[tab], context.uiState?.ioAddressMode]);
    if (catalogKey === key && catalogView && root.querySelector('[data-symbol-catalog]')) { catalogView.updateValues(state); if (!state.engineering?.symbolPolling?.count) scheduleViewport(true); return; }
    const previous = root.querySelector('[data-symbol-catalog]');
    stopViewport(previous?.dataset.catalogScope !== scope || previous?.dataset.symbolCatalog !== tab || previous?.dataset.catalogType !== catalogSelection[tab] || previous?.dataset.catalogFilter !== catalogFilter[tab]);
    catalogKey = key;
    const panel = el('section', undefined, 'engineering-card'); panel.dataset.symbolCatalog = tab;
    panel.classList.toggle('position-catalog', ['P', 'BP', 'EX'].includes(catalogSelection[tab]));
    panel.dataset.catalogScope = scope; panel.dataset.catalogType = catalogSelection[tab]; panel.dataset.catalogFilter = catalogFilter[tab];
    const focusId = root.contains(document.activeElement) ? document.activeElement.id : undefined;
    const controls = el('div', undefined, 'catalog-toolbar');
    controls.append(el('h3', tab === 'variables' ? 'Variablen' : 'I/Os'));
    const typeLabel = el('label', 'Typ'), typeSelect = el('select'); typeSelect.id = 'catalogType';
    typeSelect.setAttribute('aria-label', tab === 'variables' ? 'Variablentyp' : 'Signaltyp');
    for (const type of types) { const option = el('option', type === 'SPECIFIC' ? 'Specific IOs' : type === 'PSEUDO' ? 'Pseudo Inputs' : type === 'CONTROL' ? 'Control Status' : type === 'IO' ? 'Netzwerk-IN (Bytes)' : type === 'IGU' ? 'IGU · User Input Groups' : type === 'OGU' ? 'OGU · User Output Groups' : type); option.value = type; typeSelect.append(option); }
    typeSelect.value = catalogSelection[tab];
    typeSelect.onchange = () => { catalogSelection[tab] = typeSelect.value; renderCatalog(lastContext); };
    typeLabel.append(typeSelect); controls.append(typeLabel);
    const label = el('label', 'Anzeigen'), select = el('select'); select.id = 'catalogFilter';
    select.setAttribute('aria-label', 'Eintragsfilter');
    for (const [value, title] of [['all', 'Alle'], ['named', 'Mit Namen'], ['used', 'Mit Verwendung'], ['unused', 'Ohne statische Verwendung']]) { const option = el('option', title); option.value = value; select.append(option); }
    select.value = catalogFilter[tab];
    select.onchange = () => { catalogFilter[tab] = select.value; renderCatalog(lastContext); };
    label.append(select); controls.append(label);
    const addressMode = ['sequential', 'logical', 'both'].includes(context.uiState?.ioAddressMode) ? context.uiState.ioAddressMode : 'sequential';
    if (tab === 'ios') {
      const addressLabel = el('label', 'Adresse'), addressSelect = el('select'); addressSelect.id = 'catalogAddressMode';
      addressSelect.setAttribute('aria-label', 'IO-Adressanzeige');
      for (const [value, title] of [['sequential', 'Sequenziell'], ['logical', 'Logisch'], ['both', 'Beide']]) { const option = el('option', title); option.value = value; addressSelect.append(option); }
      addressSelect.value = addressMode;
      addressSelect.onchange = () => { context.saveUiState({ ioAddressMode: addressSelect.value }); renderCatalog(lastContext); };
      addressLabel.append(addressSelect); controls.append(addressLabel);
    }
    const displayAddress = r => tab !== 'ios' ? r.address : addressMode === 'logical' ? r.logicalAddress || r.address : addressMode === 'both' && r.logicalAddress && r.sequentialAddress ? r.sequentialAddress + ' · ' + r.logicalAddress : r.sequentialAddress || r.address;
    const live = el('span', 'Live · sichtbare Einträge', 'catalog-live'); live.hidden = state.connection?.state !== 'online'; controls.append(live);
    const refresh = el('button', 'Aktualisieren', 'catalog-refresh'); refresh.id = 'catalogRefresh'; refresh.disabled = !!state.busy || !state.activeId; refresh.onclick = () => send('readSymbols'); controls.append(refresh); panel.append(controls);
    const rows = catalog?.rows || [];
    const filtered = rows.filter(r => r.type === catalogSelection[tab] && (catalogFilter[tab] === 'named' ? !!r.name.trim() : catalogFilter[tab] === 'used' ? !!r.usages.length : catalogFilter[tab] === 'unused' ? !r.usages.length : true));
    panel.append(el('p', filtered.length + (filtered.length === 1 ? ' Eintrag' : ' Einträge') + (tab === 'variables' ? ' · Standardbereiche und Projekterweiterungen' : ' · Lokale Projektadressen'), 'catalog-summary'));
    if (tab === 'ios' && filtered.some(r => !r.logicalAddress || !r.sequentialAddress)) panel.append(el('p', 'Ohne zugeordnete Adressform wird die ursprüngliche Adresse angezeigt. In der Ansicht „Beide“ kennzeichnet — eine fehlende Zuordnung.', 'hint'));
    const userGroups = tab === 'ios' && ['IGU', 'OGU'].includes(catalogSelection[tab]);
    const groupSource = catalogSelection[tab] === 'OGU' ? 'USRGRPOT.DAT' : 'USRGRPIN.DAT';
    const groupSignal = catalogSelection[tab] === 'OGU' ? 'OT' : 'IN';
    if (userGroups) panel.append(el('p', 'Definitionen aus der lokalen '+groupSource+'. Anzeige je Gruppe: DInt (32 Bit mit Vorzeichen) oder DWord (32 Bit ohne Vorzeichen), zusätzlich als Hexwert. Kürzere Gruppen werden mit Nullen auf 32 Bit aufgefüllt. Die Startadresse ist das niederwertigste Bit. Mehrere Bytes werden nacheinander gelesen.', 'hint'));
    if (userGroups && !rows.some(row => row.type === catalogSelection[tab] && row.userGroup)) panel.append(el('p', groupSource+' in den Datenordner dieses Roboters laden und „Aktualisieren“ wählen.', 'hint'));
    const rowByKey = new Map(filtered.map(row => [row.key, row]));
    const formatKey = key => JSON.stringify([state.root, state.activeId, key]);
    const groupFormat = key => context.uiState?.userGroupFormats?.[formatKey(key)] === 'dint' ? 'dint' : 'dword';
    if (!rowByKey.has(catalogRowSelection[tab])) catalogRowSelection[tab] = filtered[0]?.key;
    const online = state.connection?.state === 'online';
    const activeDevice = state.devices.find(d => d.id === state.activeId);
    const rowNodes = new Map(), selectionButtons = new Map(), valueNodes = new Map(), valueInputs = new Map();
    const actions = el('div', undefined, 'catalog-actions'), selectionLabel = el('span', undefined, 'catalog-selection');
    const read = el('button', 'Lesen'), rename = el('button', 'Name ändern'), write = el('button', 'Wert ändern'), details = el('button', 'Details');
    read.id = 'catalogRead'; rename.id = 'catalogRename'; write.id = 'catalogWrite'; details.id = 'catalogDetails';
    const access = el('span', undefined, 'catalog-access'), detail = el('section', undefined, 'catalog-detail'); detail.id = 'catalogDetailPanel';
    detail.setAttribute('aria-label', 'Details zum ausgewählten Eintrag');
    details.setAttribute('aria-controls', detail.id);
    const selectedRow = () => rowByKey.get(catalogRowSelection[tab]);
    read.onclick = () => { const row = selectedRow(); if (row && !read.disabled) send('readSymbolValue', { key: row.key }); };
    rename.onclick = () => { const row = selectedRow(); if (row && !rename.disabled) send('renameSymbol', { key: row.key }); };
    write.onclick = () => { const row = selectedRow(); if (row && !write.disabled) send('editSymbolValue', { key: row.key }); };
    details.onclick = () => { catalogDetailExpanded[tab] = !catalogDetailExpanded[tab]; updateSelection(); };
    function usageTree(r) {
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
      return links;
    }
    function updateSelection() {
      const r = selectedRow();
      selectionLabel.textContent = r ? displayAddress(r) + (r.name ? ' · ' + r.name : '') : 'Kein Eintrag ausgewählt';
      read.disabled = !!state.busy || !online || !r?.readable;
      rename.disabled = !!state.busy || !r || r.type === 'IO';
      rename.textContent = r?.name ? 'Name ändern' : 'Name vergeben';
      write.disabled = !!state.busy || !online || !r?.writable || activeDevice?.readOnly !== false;
      read.setAttribute('aria-label', r ? displayAddress(r) + ' lesen' : 'Eintrag lesen');
      rename.setAttribute('aria-label', r ? 'Name für ' + displayAddress(r) + ' ändern' : 'Name ändern');
      write.setAttribute('aria-label', r ? 'Wert für ' + displayAddress(r) + ' ändern' : 'Wert ändern');
      access.textContent = activeDevice?.readOnly !== false ? 'Roboterzugriff: nur lesend' : r?.reason || (online ? 'HSES verbunden' : 'Offline');
      write.title = activeDevice?.readOnly !== false ? 'Gerät ist nur lesend freigegeben.' : !online ? 'Zuerst mit dem Roboter verbinden.' : r?.reason || 'Wert schreiben und zurücklesen';
      read.title = !online ? 'Zuerst mit dem Roboter verbinden.' : r?.reason || 'Aktuellen Wert lesen';
      details.disabled = !r; details.setAttribute('aria-expanded', String(!!r && catalogDetailExpanded[tab]));
      detail.hidden = !r || !catalogDetailExpanded[tab]; detail.replaceChildren();
      if (!detail.hidden) {
        detail.append(el('h4', displayAddress(r) + ' · Details'));
        const properties = el('dl', undefined, 'symbol-properties');
        for (const [title, value] of [...(tab === 'ios' ? [['Sequenzielle Adresse', r.sequentialAddress || '—'], ['Logische Adresse', r.logicalAddress || '—']] : []), ['Name', r.name || '—'], ['Beschreibung', r.description || '—'], ['Zugriff', activeDevice?.readOnly !== false ? 'Nur lesender Roboterzugriff' : r.reason || (r.writable ? 'Lesen und Schreiben' : 'Nur lesbar')]]) properties.append(el('dt', title), el('dd', value));
        if (r.userGroup) {
          const g = r.userGroup;
          for (const [title, value] of [['Quelle', groupSource], ['Startadresse', g.configured ? groupSignal+'#(' + g.start + ')' : 'Nicht konfiguriert'], ['Länge', g.length === undefined ? '—' : g.length + ' Bit'], ['Anzeige', groupFormat(r.key) === 'dint' ? 'DInt · 32 Bit mit Vorzeichen' : 'DWord · 32 Bit ohne Vorzeichen'], ['Status', r.readable ? 'Nur lesbar · Rohbits' : r.reason]]) properties.append(el('dt', title), el('dd', value));
        }
        detail.append(properties, r.usages.length ? usageTree(r) : el('p', 'Keine statische Verwendung', 'hint'));
      }
    }
    function selectRow(key, showDetails = false) {
      const oldKey = catalogRowSelection[tab];
      rowNodes.get(oldKey)?.classList.remove('selected-symbol'); selectionButtons.get(oldKey)?.setAttribute('aria-pressed', 'false');
      if (selectionButtons.has(oldKey)) selectionButtons.get(oldKey).tabIndex = -1;
      catalogRowSelection[tab] = key;
      rowNodes.get(key)?.classList.add('selected-symbol'); selectionButtons.get(key)?.setAttribute('aria-pressed', 'true');
      if (selectionButtons.has(key)) selectionButtons.get(key).tabIndex = 0;
      if (showDetails) catalogDetailExpanded[tab] = true;
      updateSelection();
    }
    const addressHeadings = tab === 'ios' && addressMode === 'both' ? ['Sequenzielle Adresse', 'Logische Adresse'] : [tab === 'ios' ? addressMode === 'logical' ? 'Logische Adresse' : 'Sequenzielle Adresse' : 'Adresse'];
    const wrap = table(userGroups ? [...addressHeadings, 'Name', 'Startadresse', 'Länge', 'Anzeige', 'Wert / Zeitpunkt', 'Beschreibung', 'Verwendungen'] : [...addressHeadings, 'Name', 'Wert / Zeitpunkt', 'Beschreibung', 'Verwendungen'], filtered.map(r => {
      const address = el('button', tab === 'ios' && addressMode === 'both' ? r.sequentialAddress || (r.logicalAddress ? '—' : r.address) : displayAddress(r), 'symbol-select'); address.setAttribute('aria-label', displayAddress(r) + ' auswählen');
      if (tab === 'ios') address.title = [r.sequentialAddress, r.logicalAddress].filter(Boolean).join(' · ') || r.address;
      address.setAttribute('aria-pressed', String(r.key === catalogRowSelection[tab])); address.onclick = () => selectRow(r.key);
      address.tabIndex = r.key === catalogRowSelection[tab] ? 0 : -1;
      address.onkeydown = event => {
        if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const current = filtered.indexOf(r), index = event.key === 'Home' ? 0 : event.key === 'End' ? filtered.length - 1 : Math.max(0, Math.min(filtered.length - 1, current + (event.key === 'ArrowDown' ? 1 : -1)));
        selectRow(filtered[index].key); const next = selectionButtons.get(filtered[index].key); next.focus({ preventScroll: true }); next.scrollIntoView({ block: 'nearest' });
      };
      selectionButtons.set(r.key, address);
      const valueCell = el('div', r.readable ? 'Nicht gelesen' : userGroups ? r.reason : 'Nicht unterstützt', 'symbol-value'); valueNodes.set(r.key, valueCell);
      if (tab === 'variables' && ['B', 'I', 'D', 'R', 'S'].includes(r.type) && r.writable) {
        const input = el('input', undefined, 'symbol-value-input');
        input.type = 'text'; input.id = 'symbolValue' + r.key;
        input.setAttribute('aria-label', 'Wert für ' + r.address);
        input.placeholder = r.readable ? 'Nicht gelesen' : 'Nicht unterstützt';
        input.readOnly = !!state.busy || !online || activeDevice?.readOnly !== false;
        input.title = input.readOnly ? 'Schreibzugriff nicht verfügbar' : 'Wert eingeben · Enter: schreiben · Escape: verwerfen';
        if (r.type !== 'S') input.inputMode = r.type === 'R' ? 'decimal' : 'numeric';
        input.value = valueDrafts.get(r.key) ?? '';
        input.classList.toggle('modified', valueDrafts.has(r.key));
        input.onfocus = () => selectRow(r.key);
        input.onblur = () => { if (!valueDrafts.has(r.key)) input.value = input.dataset.liveValue || ''; };
        input.oninput = () => { valueDrafts.set(r.key, input.value); input.classList.add('modified'); };
        input.onkeydown = event => {
          if (event.key === 'Escape') {
            event.preventDefault(); valueDrafts.delete(r.key); input.classList.remove('modified');
            input.value = input.dataset.liveValue || ''; input.blur();
          } else if (event.key === 'Enter' && !event.isComposing && !input.readOnly && valueDrafts.has(r.key)) {
            event.preventDefault(); send('writeSymbolValue', { key: r.key, value: input.value });
          }
        };
        valueInputs.set(r.key, input); valueCell.replaceChildren(input);
      }
      const jobs = [...new Set(r.usages.map(usage => usage.job))];
      const usages = r.usages.length ? el('button', jobs.join(', ') + ' (' + r.usages.length + ')', 'symbol-usages') : 'Keine statische Verwendung';
      if (typeof usages !== 'string') { usages.setAttribute('aria-label', 'Verwendungen von ' + r.address + ' anzeigen'); usages.onclick = () => selectRow(r.key, true); }
      const range = userGroups ? [r.userGroup?.configured ? groupSignal+'#(' + r.userGroup.start + ')' : '—', r.userGroup?.length === undefined ? '—' : r.userGroup.length + ' Bit'] : [];
      if (userGroups) {
        const format = el('select', undefined, 'symbol-format'); format.id = 'groupFormat' + r.key.match(/\d+/)[0];
        format.setAttribute('aria-label', 'Anzeige für ' + r.address);
        format.title = 'DInt: 32 Bit mit Vorzeichen · DWord: 32 Bit ohne Vorzeichen';
        for (const [value, title] of [['dword', 'DWord'], ['dint', 'DInt']]) { const option = el('option', title); option.value = value; format.append(option); }
        format.value = groupFormat(r.key); format.disabled = !r.readable;
        format.onchange = () => {
          context.saveUiState({ userGroupFormats: { ...context.uiState.userGroupFormats, [formatKey(r.key)]: format.value } });
          selectRow(r.key); catalogView.updateValues(lastContext.state);
        };
        range.push(format);
      }
      return [address, ...(tab === 'ios' && addressMode === 'both' ? [r.logicalAddress || '—'] : []), r.name || '—', ...range, valueCell, r.description || '—', usages];
    }));
    [...wrap.querySelector('tbody').rows].forEach((node, index) => {
      const r = filtered[index]; if (!r) return;
      rowNodes.set(r.key, node); node.classList.toggle('selected-symbol', r.key === catalogRowSelection[tab]);
      node.onclick = event => { if (!event.target.closest('button')) selectRow(r.key); };
    });
    panel.append(wrap);
    actions.append(selectionLabel, read, rename, write, details, access); panel.append(actions, detail); updateSelection();
    if (!catalog) panel.append(el('p', state.activeId ? 'Projektadressen werden geladen. Bei Bedarf aktualisieren.' : 'Zuerst ein Gerät auswählen.', 'hint'));
    if (catalog?.warnings?.length) {
      const warnings = el('details', undefined, 'catalog-warnings');
      warnings.open = previous?.dataset.catalogScope === scope && previous?.querySelector('.catalog-warnings')?.open || false;
      warnings.append(el('summary', catalog.warnings.length + ' Hinweise zu Projektnamen'));
      const list = el('div', undefined, 'catalog-warning-list');
      list.tabIndex = 0; list.setAttribute('role', 'region'); list.setAttribute('aria-label', 'Hinweise zu Projektnamen');
      for (const warning of catalog.warnings) list.append(el('p', warning, 'hint'));
      warnings.append(list); panel.querySelector('.table-wrap').prepend(warnings);
    }
    const oldScroll = previous?.querySelector('.table-wrap');
    const preserveScroll = previous?.dataset.catalogScope === scope && previous?.dataset.symbolCatalog === tab && previous?.dataset.catalogType === catalogSelection[tab] && previous?.dataset.catalogFilter === catalogFilter[tab];
    const scrollTop = preserveScroll ? oldScroll?.scrollTop || 0 : 0;
    const scrollLeft = preserveScroll ? oldScroll?.scrollLeft || 0 : 0;
    root.replaceChildren(panel);
    const scroll = panel.querySelector('.table-wrap');
    scroll.tabIndex = 0; scroll.setAttribute('role', 'region');
    scroll.setAttribute('aria-label', tab === 'variables' ? 'Variableneinträge' : 'IO-Einträge');
    scroll.scrollTop = scrollTop; scroll.scrollLeft = scrollLeft;
    let knownValues = new Set();
    catalogView = { wrap: scroll, rows: new Map([...rowNodes].map(([key, node]) => [node, rowByKey.get(key)])), updateValues(nextState) {
      const values = nextState.engineering?.symbolValues || {}, nextKeys = new Set(Object.keys(values));
      for (const key of new Set([...knownValues, ...nextKeys])) {
        const node = valueNodes.get(key); if (!node) continue;
        const input = valueInputs.get(key);
        const sample = values[key], fresh = sample && sample.quality !== 'unknown' && Date.now() - Date.parse(sample.at) <= Math.max(5000, (nextState.engineering?.symbolPolling?.intervalMs || 1000) * 3);
        const valid = fresh && nextState.connection?.state === 'online';
        const position = valid && window.pidPositionValues?.positionDisplay(sample.value, rowByKey.get(key)?.type);
        const group = rowByKey.get(key)?.userGroup;
        const format = group ? groupFormat(key) : undefined;
        const display = valid ? (group ? formatUserGroupValue(sample.value, format) : rowByKey.get(key)?.bit !== undefined && typeof sample.value === 'boolean' ? (sample.value ? '1' : '0') : typeof sample.value === 'object' ? JSON.stringify(sample.value) : pretty(sample.value)) : sample ? 'Unbekannt' : 'Nicht gelesen';
        const at = valid ? timestamp(sample.at) : '', signature = JSON.stringify([display, at, sample?.reason, format]);
        if (node.dataset.valueSignature === signature) continue;
        node.dataset.valueSignature = signature;
        if (input) {
          const liveValue = valid ? String(sample.value) : '';
          input.dataset.liveValue = liveValue;
          // Keep a draft until the controller has read back exactly that value.
          if (valid && document.activeElement !== input && valueDrafts.has(key) && valueDrafts.get(key) === liveValue) valueDrafts.delete(key);
          if (!valueDrafts.has(key) && document.activeElement !== input) input.value = liveValue;
          input.classList.toggle('modified', valueDrafts.has(key)); input.placeholder = display;
          for (const child of [...node.children]) if (child !== input) child.remove();
        } else node.replaceChildren(position ? positionValue(position) : el('span', display));
        if (valid && group && Number.isInteger(sample.value)) node.append(el('small', '0x' + sample.value.toString(16).toUpperCase().padStart(Math.ceil(group.length / 4), '0')));
        // Keep the read time in the tooltip so missing samples do not change row height.
        node.title = valid ? 'Gelesen: ' + new Date(sample.at).toLocaleString() + (position ? '\nRohwert: ' + JSON.stringify(sample.value) : '') : sample?.reason || (sample ? 'Wert veraltet oder Verbindung nicht verfügbar' : '');
      }
      knownValues = nextKeys;
    } };
    catalogView.updateValues(state); watchViewport(scroll, catalogView.rows);
    if (focusId) root.querySelector('#' + focusId)?.focus({ preventScroll: true });
  }
  let diagnosticView, diagnosticScope, staticKey, staticNode;
  let liveScope;
  const liveCards = new Map();
  function text(node,value){const next=String(value);if(node.textContent!==next)node.textContent=next;}
  function renderLiveCards(host,state){
    if(liveScope!==state.root){liveCards.clear();liveScope=state.root;host.replaceChildren();}
    host.className='robot-diagnostic-grid';
    const devices=(state.liveDevices||[{id:state.activeId,connection:state.connection,engineering:state.engineering,robot:state.robot}])
      .filter(item=>item.id===state.activeId||(item.connection?.connected??item.connection?.state==='online'));
    const ids=new Set(devices.map(item=>item.id));
    for(const [id,card] of liveCards)if(!ids.has(id)){card.root.remove();liveCards.delete(id);}
    for(const item of devices){
      const device=state.devices.find(device=>device.id===item.id);if(!device)continue;
      let card=liveCards.get(item.id);
      if(!card){
        const root=el('article',undefined,'robot-diagnostic-card'),header=el('div',undefined,'robot-diagnostic-heading'),name=el('button'),connection=el('span',undefined,'badge'),metrics=el('dl',undefined,'robot-diagnostic-metrics'),values=[];
        root.dataset.deviceId=item.id;
        name.onclick=()=>{if(lastContext.state.activeId===item.id)document.querySelector('[data-tab="diagnostics"]')?.click();else lastContext.send('select',{id:item.id});};
        for(const label of ['Betriebsart','Programm','Servo','Aktiver Job','Controllerzeile','Alarm']){const cell=el('div'),value=el('dd');values.push(value);cell.append(el('dt',label),value);metrics.append(cell);}
        const timing=el('p',undefined,'hint'),error=el('p',undefined,'error'),modes=el('div',undefined,'actions robot-pose-modes'),follow=el('button','Live folgen'),manual=el('button','Modell bewegen'),swatch=el('span',undefined,'robot-color');
        follow.dataset.robotFollow=item.id;manual.dataset.robotManual=item.id;
        follow.onclick=()=>lastContext.send('robotMode',{id:item.id,manual:false});manual.onclick=()=>lastContext.send('robotMode',{id:item.id,manual:true});
        const lamps=el('div');lamps.className='robot-signal-lamps';lamps.setAttribute('aria-label','Empfangene Eingangssignale');
        const positionHost=el('div');positionHost.className='robot-position-host';
        const jogHost=el('div');jogHost.className='robot-jog-host';
        modes.append(el('span','3D-Pose'),follow,manual);header.append(swatch,name,connection);root.append(header,metrics,timing,lamps,positionHost,modes,jogHost,error);
        card={root,name,connection,values,timing,error,follow,manual,swatch,jogHost,positionHost,lamps,lampRows:new Map()};liveCards.set(item.id,card);
      }
      if(card.root.parentNode!==host)host.append(card.root);
      const connected=item.connection?.connected??item.connection?.state==='online',data=item.engineering||{},sample=data.sample||{};
      const fresh=connected&&['good','partial'].includes(sample.quality)&&Date.now()-Date.parse(sample.finished||sample.at)<Math.max(5000,(sample.intervalMs||1000)*3);
      const status=fresh?sample.status:undefined,job=fresh?sample.job:undefined;
      text(card.name,device.name);card.name.disabled=!!state.busy;card.name.title=item.id===state.activeId?'Live-Diagnose öffnen':'Roboter auswählen';
      card.root.classList.toggle('selected',item.id===state.activeId);
      const manual=item.robot?.manual||!connected;
      card.jogHost.hidden=item.id!==state.activeId||!manual;
      if(item.id!==state.activeId&&card.jogHost.childNodes.length)card.jogHost.replaceChildren();
      card.swatch.style.background=window.pidRobot?.color(item.id)||'#5bcee7';card.follow.disabled=!!state.busy||!connected;card.manual.disabled=!!state.busy;
      card.follow.setAttribute('aria-pressed',String(!manual));card.manual.setAttribute('aria-pressed',String(!!manual));
      text(card.connection,!connected?'Offline':item.connection?.state==='online'?'Verbunden':'Keine aktuellen Werte');card.connection.className='badge '+(item.connection?.state||'offline');
      [status?(status.teach?'TEACH':status.play?'PLAY':'Unbekannt'):'Unbekannt',status?(status.running?'Läuft':'Steht'):'Unbekannt',status?pretty(status.servo):'Unbekannt',job?.name||'Unbekannt',job?.line??'—',status?(status.alarm?`${sample.alarm?.code??'Aktiv'} ${sample.alarm?.message||''}`:'Kein Alarm'):'Unbekannt'].forEach((value,i)=>text(card.values[i],value));
      text(card.timing,`${data.enabled?'Diagnose aktiv':'Diagnose angehalten'} · ${fresh?timestamp(sample.finished||sample.at):'Keine aktuellen Werte'} · ${manual?'Modellpose':item.robot?.enabled?'Live-Achsen aktiv':'Live-Nachführung wartet'}`);
      const definitions=data.signalLampDefinitions||[],lampIds=new Set(definitions.map(s=>s.address));
      for(const [address,row]of card.lampRows)if(!lampIds.has(address)){row.root.remove();card.lampRows.delete(address);}
      card.lamps.hidden=!definitions.length;
      for(const definition of definitions){let row=card.lampRows.get(definition.address);if(!row){const root=el('div',undefined,'robot-signal'),lamp=el('span',undefined,'signal-lamp'),label=el('span',definition.label);lamp.setAttribute('role','img');root.dataset.signal=definition.address;root.append(lamp,label);row={root,lamp,label};card.lampRows.set(definition.address,row);card.lamps.append(root);}
        const value=sample.signalLamps?.find(v=>v.address===definition.address),valid=fresh&&value?.quality==='good'&&typeof value.value==='boolean'&&Date.now()-Date.parse(value.at)<Math.max(5000,(sample.intervalMs||1000)*3),status=valid?(value.value?'EIN':'AUS'):'Unbekannt';
        row.lamp.className='signal-lamp '+(valid?(value.value?'on':'off'):'unknown');row.lamp.textContent=valid?'':'?';row.lamp.setAttribute('aria-label',definition.label+': '+status);row.root.title=definition.label+' · Eingang '+definition.address+' · '+status+(value?.error?' · '+value.error:'');
      }
      text(card.error,[item.connection?.error,...Object.values(sample.errors||{})].filter(Boolean).join(' · '));card.error.hidden=!card.error.textContent;
    }
  }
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
    if (!['variables', 'ios'].includes(tab) && catalogView) stopViewport();
    const nextScope = `${state.root}/${state.activeId}`;
    if (scope !== nextScope) { scope = nextScope; catalogSelection.variables = 'B'; catalogSelection.ios = 'IN'; catalogFilter.variables = catalogFilter.ios = 'all'; catalogRowSelection.variables = catalogRowSelection.ios = undefined; catalogDetailExpanded.variables = catalogDetailExpanded.ios = false; expandedUsages.clear(); valueDrafts.clear(); watchesDraft = undefined; queryDraft = ''; filter = ''; replayIndex = 0; stopReplay(); }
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
    if(tab==='robot'){
      const host=root.querySelector('[data-robot-live]');if(host)renderLiveCards(host,state);return;
    }
    if(tab==='diagnostics'){
      if(!diagnosticView||diagnosticScope!==scope){diagnosticScope=scope;diagnosticView=makeDiagnostics();}
      const host=root;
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
  window.pidEngineering = { render, positionHost: id => liveCards.get(id)?.positionHost, jogHost: id => liveCards.get(id)?.jogHost, expireValues: () => { if(lastContext?.tab==='robot'){const host=lastContext.root.querySelector('[data-robot-live]');if(host)renderLiveCards(host,lastContext.state);} if (catalogView && lastContext) catalogView.updateValues(lastContext.state); } };
})();
