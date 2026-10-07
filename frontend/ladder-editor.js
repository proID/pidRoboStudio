'use strict';
const api = acquireVsCodeApi();
const $ = id => document.getElementById(id);
const { drawNetwork } = require('./ladder-drawing');
const reference = require('../src/ladder-reference');
let state, selectedId, selectedIndex, part = 2, pending = false, zoom = 1;
let notesKey, signalKey, notesDirty = false, signalDirty = false;
let operandKey;
let requestId = 0, waitingId, waitingAction;
let visibleTimer, staleTimer, lastVisibleIds;
const queue = [];
const networkCards = new Map();
const contactOps = new Set(['STR', 'STR-NOT', 'AND', 'AND-NOT', 'OR', 'OR-NOT']);
const el = (tag, text, className) => { const n = document.createElement(tag); if (text !== undefined) n.textContent = text; if (className) n.className = className; return n; };
const network = () => state?.networks.find(n => n.id === selectedId);
function send(action) { api.postMessage({ action }); }
function pump() {
  if (pending || !state || !queue.length) return;
  pending = true; const next = queue.shift();
  waitingId = ++requestId;
  waitingAction = next.action;
  api.postMessage({ action: next.action || 'edit', requestId: waitingId, revision: state.revision, operation: next.action ? undefined : next });
  if (['onlineStart', 'ladderUpload', 'ladderDownload'].includes(waitingAction)) render();
}
function edit(operation) { queue.push(operation); pump(); }
function commitNotes() {
  if (!notesDirty || !notesKey) return;
  notesDirty = false; edit({ type: 'notes', networkId: notesKey, title: $('title').value, comment: $('comment').value });
}
function commitSignal() {
  if (!signalDirty || !signalKey) return;
  signalDirty = false; edit({ type: 'signal', address: signalKey, title: $('signalTitle').value, comment: $('signalComment').value });
}
function commitDrafts() { commitNotes(); commitSignal(); }
function selectNetwork(id, { jump = true, index } = {}) {
  commitDrafts(); selectedId = id; selectedIndex = index;
  if (jump) $('search').value = '';
  render();
  if (jump) scrollToNetwork(id);
}
function scrollToNetwork(id) {
  const card = networkCards.get(id)?.card;
  if (card) $('canvas').scrollTop = card.offsetTop - 12;
}
function selectedOperation(type, extra = {}) { commitDrafts(); edit({ type, networkId: selectedId, index: selectedIndex, ...extra }); }
function loadSignal() {
  const address = $('signalAddress').value;
  const info = reference.addressInfo(address);
  $('signalInfo').textContent = info ? `${info.category}. ${info.detail} Referenz YRC1000micro, ${info.section}.` : '';
  $('signalTitle').placeholder = reference.signalName(address, state.symbolSignals);
  $('signalComment').placeholder = state.symbolSignals?.[address]?.comment || '';
  if (signalKey === address) return;
  commitSignal(); signalKey = address;
  $('signalTitle').value = state.signals[address]?.title || ''; $('signalComment').value = state.signals[address]?.comment || '';
  renderReferences(address);
}

function renderNetworkStack(items, list) {
  const stack = $('canvas'), scroll = stack.scrollTop;
  const anchor = [...stack.children].find(card => card.dataset.networkId && card.offsetTop + card.offsetHeight > scroll);
  const anchorOffset = anchor ? anchor.offsetTop - scroll : 0;
  const visible = new Set(items.map(n => n.id));
  for (const [id, entry] of networkCards) {
    if (!visible.has(id)) { entry.card.remove(); networkCards.delete(id); }
  }
  stack.querySelector('.empty')?.remove();
  if (!items.length) { stack.append(el('p', 'Keine passenden Netzwerke.', 'empty')); return; }
  for (const [position, n] of items.entries()) {
    let entry = networkCards.get(n.id);
    if (!entry) {
      const card = el('article', undefined, 'network-card'); card.dataset.networkId = n.id;
      const header = el('button', undefined, 'network-header');
      header.onclick = () => selectNetwork(n.id, { jump: false });
      const number = el('span', undefined, 'eyebrow'), title = el('strong'), badge = el('span', undefined, 'badge');
      header.append(number, title, badge);
      const comment = el('p', undefined, 'network-comment'), canvas = el('div', undefined, 'canvas');
      card.append(header, comment, canvas);
      entry = { card, header, number, title, badge, comment, canvas }; networkCards.set(n.id, entry);
    }
    const { card, header, number, title, badge, comment, canvas } = entry;
    const ordinal = list.indexOf(n) + 1;
    card.classList.toggle('active', n.id === selectedId);
    card.setAttribute('aria-label', `Netzwerk ${ordinal} · ${n.title || n.graph?.output.args.at(-1) || 'Anweisungsliste'}`);
    header.setAttribute('aria-pressed', n.id === selectedId);
    number.textContent = `NETZWERK ${String(ordinal).padStart(3, '0')} · ZEILE ${n.line}`;
    title.textContent = n.title || n.graph?.output.args.at(-1) || 'Anweisungsliste';
    badge.textContent = n.part === 1 ? 'System · schreibgeschützt' : n.error ? 'Anweisungsliste' : '';
    badge.hidden = !badge.textContent;
    comment.textContent = n.comment || ''; comment.hidden = !n.comment;
    // Keep existing cards mounted so selection and edits do not reset the viewport.
    if (stack.children[position] !== card) stack.insertBefore(card, stack.children[position] || null);
    const signature = JSON.stringify([n.raw, n.error, ordinal, n.id === selectedId ? selectedIndex : null, zoom, state.online?.enabled, state.online?.status === 'live' && state.online?.validUntil > Date.now(),
      n.instructions.map(i => i.args.map(a => state.online?.values?.[a])),
      n.instructions.map(i => i.args.map(address => (state.displaySignals || state.signals)[address]))]);
    if (entry.signature !== signature) { drawNetwork(n, canvas, ordinal, { zoom, signals: state.displaySignals || state.signals, online: state.online, selectedId, selectedIndex, select: (id, index) => selectNetwork(id, { jump: false, index }) }); entry.signature = signature; }
  }
  stack.scrollTop = anchor?.isConnected ? anchor.offsetTop - anchorOffset : scroll;
}

function renderReferences(address) {
  $('references').replaceChildren();
  if (!address) return;
  const targets = new Set([reference.normalizeAddress(address)]);
  if (address.startsWith('W#')) for (const use of reference.accesses({ op: 'MOV', args: [address, 'M000'] })) if (use.access === 'read') targets.add(use.address);
  const references = state.networks.map(n => ({ n, uses: n.instructions.flatMap(reference.accesses).filter(use => targets.has(use.address)) })).filter(item => item.uses.length);
  for (const { n, uses } of references) {
    const access = [...new Set(uses.map(use => use.access === 'write' ? 'Schreiben' : 'Lesen'))].join(' / ');
    const implicit = uses.some(use => use.flag) ? ' · Rechenflags' : uses.every(use => use.implicit) ? ' · Folgeadresse' : '';
    const button = el('button', `${n.part === 1 ? 'S' : 'A'}${state.networks.filter(item => item.part === n.part).indexOf(n) + 1} · ${n.title || n.graph?.output.args.join(', ') || 'Netzwerk'} · ${access}${implicit}`, 'reference');
    button.onclick = () => { part = n.part; selectNetwork(n.id); }; $('references').append(button);
  }
  if (!references.length) $('references').append(el('p', 'Keine Verwendungen in auswertbaren Anweisungen.', 'hint'));
}
function operandFields(containerId, rawId, item, disabled = false) {
  const fields = reference.instructions[item.op]?.operands || [];
  const container = $(containerId); container.replaceChildren();
  $(rawId).value = item.args.join(',');
  fields.forEach((field, i) => {
    const label = el('label', `${field.key} · ${field.label}`), input = el('input'), hint = el('small', field.range, 'operand-range');
    input.value = item.args[i] || ''; input.required = true; input.autocomplete = 'off'; input.disabled = disabled;
    input.setAttribute('aria-label', `${field.key} · ${field.label}`);
    input.oninput = () => { $(rawId).value = [...container.querySelectorAll('input')].map(control => control.value.trim()).join(','); };
    label.append(input, hint); container.append(label);
  });
}
function render({ searchChanged = false, searchDirection = 0 } = {}) {
  if (!state) return;
  const list = state.networks.filter(n => n.part === part), query = $('search').value.trim().toLocaleLowerCase();
  const matches = list.filter(n => query && [n.raw, n.title, n.comment, ...n.instructions.flatMap(i => i.args.map(a => ((state.displaySignals || state.signals)[a]?.title || '') + ' ' + ((state.displaySignals || state.signals)[a]?.comment || '') + ' ' + (reference.signalName(a) + ' ' + (reference.sequentialIO(a) || ''))))].join(' ').toLocaleLowerCase().includes(query));
  if (!list.some(n => n.id === selectedId)) { selectedId = list[0]?.id; selectedIndex = undefined; }
  // Search navigates only on user input; edits and live updates retain the viewport.
  if (searchChanged && matches.length) {
    const current = matches.findIndex(n => n.id === selectedId);
    const next = current < 0 ? (searchDirection < 0 ? matches.length - 1 : 0) : (current + searchDirection + matches.length) % matches.length;
    selectedId = matches[next].id; selectedIndex = undefined;
  }
  const n = network(), locked = state.transfer?.busy || (pending && ['onlineStart', 'ladderUpload', 'ladderDownload'].includes(waitingAction)), writable = state.trusted !== false && n?.editable && !state.online?.enabled && !locked;
  const online = state.online;
  const transfer = state.transfer, transferBusy = pending || transfer?.busy;
  const fresh = online?.status === 'live' && online.validUntil > Date.now();
  $('onlineToggle').textContent = online?.enabled ? 'Online anhalten' : 'Online';
  $('onlineToggle').setAttribute('aria-pressed', !!online?.enabled);
  $('onlineToggle').disabled = transferBusy || (!online?.enabled && (state.trusted === false || !online?.available || !transfer?.available));
  $('ladderUpload').disabled = transferBusy || state.trusted === false || !transfer?.available || !transfer?.writable || state.dirty || state.saving;
  $('ladderDownload').disabled = transferBusy || state.trusted === false || !transfer?.available || state.dirty || state.saving;
  const comparison = transfer?.comparison;
  const comparisonLabels = { checking: 'Online/Offline wird verglichen …', equal: 'Online/Offline: gleich', changed: 'Online/Offline: unterschiedlich · Livewerte beziehen sich auf das lokale Programm', 'offline-only': 'Online/Offline: unterschiedlich · Ladder-Datei fehlt auf dem Roboter', error: 'Online/Offline-Vergleich fehlgeschlagen · Online erneut starten' };
  $('ladderComparison').hidden = !comparison;
  $('ladderComparison').textContent = comparisonLabels[comparison?.status] || 'Online/Offline: unterschiedlich';
  $('ladderComparison').classList.toggle('warning', !!comparison && !['equal', 'checking'].includes(comparison.status));
  $('ladderComparison').title = comparison ? `${comparison.target} · ${comparison.at}` : '';
  const statuses = { waiting: 'Werte werden gelesen', paused: 'Angehalten', error: 'Verbindungsfehler', stale: 'Werte veraltet' };
  $('onlineStatus').textContent = online?.enabled ? (fresh ? 'Live' : statuses[online.status] || 'Werte veraltet') + ' · ' + online.target : 'Offline';
  $('onlineStatus').title = online?.error || online?.target || 'Roboter zuerst in Studio verbinden';
  $('onlineLegend').textContent = online?.enabled ? 'Nur Lesen · Grün: geschlossen / EIN · 0/1: Bitwert · ?: unbekannt' : 'Offline · Kein Roboterzugriff';
  clearTimeout(staleTimer);
  if (fresh) staleTimer = setTimeout(() => render(), Math.max(1, online.validUntil - Date.now() + 5));
  $('filename').textContent = state.filename; $('sidecar').textContent = state.sidecar;
  $('dirty').textContent = state.dirty || notesDirty || signalDirty ? 'Ungespeichert' : 'Gespeichert'; $('dirty').classList.toggle('modified', state.dirty);
  $('save').disabled = state.trusted === false || state.saving || !!online?.enabled || locked;
  $('undo').disabled = $('redo').disabled = !!online?.enabled || locked;
  $('userPart').setAttribute('aria-pressed', part === 2); $('systemPart').setAttribute('aria-pressed', part === 1);
  const scroll = $('networkList').scrollTop;
  $('networkList').replaceChildren(...list.map(item => {
    const button = el('button', undefined, 'network-item' + (item.id === selectedId ? ' active' : ''));
    button.setAttribute('aria-pressed', item.id === selectedId); button.onclick = () => { selectNetwork(item.id, { jump: false }); scrollToNetwork(item.id); };
    button.append(el('span', String(list.indexOf(item) + 1).padStart(3, '0'), 'network-no'), el('strong', item.title || item.graph?.output.args.at(-1) || 'Unbekanntes Netzwerk'), el('small', item.comment || item.instructions.map(i => i.op).filter((op, i, all) => all.indexOf(op) === i).join(' · ')));
    return button;
  })); $('networkList').scrollTop = scroll;
  $('networkCount').textContent = `${list.length} Netzwerke · PART ${part}` + (query ? ` · ${matches.length} Treffer` : '');
  const stats = state.statistics;
  $('programStats').textContent = stats ? `· ${stats.unknownInstructions ? 'mind. ' : ''}${stats.steps} Schritte · ${stats.twoStepInstructions} Zweischritt-Bausteine` : '';
  $('networkNumber').textContent = n ? `${part === 1 ? 'SYSTEM' : 'ANWENDER'} · NETZWERK ${list.indexOf(n) + 1} · ZEILE ${n.line}` : 'NETZWERK';
  $('networkTitle').textContent = n?.title || n?.graph?.output.args.at(-1) || 'Netzwerk auswählen';
  $('editHint').textContent = part === 1 ? 'Systemlogik · schreibgeschützt · Kommentare möglich' : n?.error ? 'Nicht unterstützte Logik · Original bleibt erhalten' : 'Baustein auswählen · Eigenschaften rechts bearbeiten';
  $('newNetwork').disabled = !state.structureValid || state.trusted === false || !!online?.enabled || locked;
  ['moveUp', 'moveDown', 'deleteNetwork'].forEach(id => $(id).disabled = !writable);
  $('addBlock').disabled = !writable || n?.graph?.input.kind === 'group';
  $('moveUp').disabled ||= list.indexOf(n) === 0; $('moveDown').disabled ||= list.indexOf(n) === list.length - 1;
  if (notesKey !== n?.id || (!notesDirty && !pending && !queue.some(op => op.type === 'notes') && !['title', 'comment'].includes(document.activeElement?.id))) { notesKey = n?.id; $('title').value = n?.title || ''; $('comment').value = n?.comment || ''; }
  for (const control of $('notesForm').elements) control.disabled = !n || state.trusted === false || !!online?.enabled || locked;
  const item = n?.instructions[selectedIndex]; $('noElement').hidden = !!item; $('elementForm').hidden = !item;
  $('elementType').textContent = item?.op || '';
  if (item) {
    const key = JSON.stringify([n.id, selectedIndex, item.op, item.args]);
    if (operandKey !== key) { operandKey = key; operandFields('operandFields', 'operand', item, !writable); }
    $('operandFields').querySelectorAll('input').forEach(input => { input.disabled = !writable; });
    $('applyOperand').disabled = !writable;
    const contact = contactOps.has(item.op);
    ['toggleContact', 'deleteContact', 'newAddress'].forEach(id => $(id).disabled = !writable || !contact);
    $('insertForm').hidden = !contact; $('toggleContact').hidden = $('deleteContact').hidden = !contact;
    $('operandHelp').textContent = reference.instructionHelp(item);
    const spec = reference.instructions[item.op];
    $('instructionReference').textContent = `${spec?.title || item.op} · Handbuch ${spec?.section || '12'}`;
    $('instructionReference').href = reference.MANUAL.url + '#page=' + (spec?.page || 122);
    const addresses = [...new Set([...item.args.filter(a => /^(?:W?#|M)/.test(a)), ...(spec?.flags ? Object.keys(reference.FLAGS) : [])])];
    const oldAddress = $('signalAddress').value;
    $('signalAddress').replaceChildren(...addresses.map(a => { const option = el('option', a); option.value = a; return option; }));
    if (addresses.includes(oldAddress)) $('signalAddress').value = oldAddress;
    for (const control of $('signalForm').elements) control.disabled = !addresses.length || state.trusted === false || !!online?.enabled || locked;
    loadSignal();
    if (!signalDirty && !pending && !queue.some(op => op.type === 'signal') && !['signalTitle', 'signalComment'].includes(document.activeElement?.id)) {
      $('signalTitle').value = state.signals[signalKey]?.title || ''; $('signalComment').value = state.signals[signalKey]?.comment || '';
    }
    renderReferences($('signalAddress').value);
  }
  $('mnemonic').textContent = n?.raw || '';
  $('diagnosticCount').textContent = `(${state.diagnostics.length})`;
  $('diagnostics').replaceChildren(...state.diagnostics.map(d => {
    const button = el('button', d.message, 'diagnostic ' + d.severity);
    button.onclick = () => { const target = state.networks.find(n => n.id === d.networkId); if (target) { part = target.part; selectNetwork(target.id); } }; return button;
  }));
  if (!state.diagnostics.length) $('diagnostics').append(el('p', 'Keine Strukturfehler erkannt.', 'check-ok'));
  if (state.orphans.length) {
    const box = el('details'); box.append(el('summary', `${state.orphans.length} Kommentare ohne eindeutige Netzwerkzuordnung`));
    for (const entry of state.orphans) box.append(el('p', [entry.title, entry.comment].filter(Boolean).join(' · ') || entry.id)); $('diagnostics').append(box);
  }
  renderNetworkStack(list, list);
  if (searchChanged && matches.length) {
    $('networkList').querySelector('.active')?.scrollIntoView({ block: 'nearest' });
    scrollToNetwork(selectedId);
  }
  scheduleVisibleNetworks();
}

function scheduleVisibleNetworks() {
  clearTimeout(visibleTimer);
  visibleTimer = setTimeout(() => {
    if (!state) return;
    const stack = $('canvas'), viewport = stack.getBoundingClientRect();
    const ids = [...stack.children].filter(card => {
      const rect = card.getBoundingClientRect();
      return card.dataset.networkId && rect.bottom > viewport.top && rect.top < viewport.bottom && state.networks.find(n => n.id === card.dataset.networkId)?.graph;
    }).slice(0, 16).map(card => card.dataset.networkId);
    const signature = JSON.stringify(ids);
    if (signature !== lastVisibleIds) { lastVisibleIds = signature; api.postMessage({ action: 'visibleNetworks', ids }); }
  }, 100);
}
$('canvas').addEventListener('scroll', scheduleVisibleNetworks);
window.addEventListener('resize', scheduleVisibleNetworks);
$('onlineToggle').onclick = () => { commitDrafts(); queue.push({ action: state.online?.enabled ? 'onlineStop' : 'onlineStart' }); pump(); };
for (const [id, action] of [['ladderUpload', 'ladderUpload'], ['ladderDownload', 'ladderDownload']]) $(id).onclick = () => { commitDrafts(); queue.push({ action }); pump(); };
$('search').oninput = () => { commitDrafts(); render({ searchChanged: true }); };
$('search').onkeydown = event => {
  if (event.key !== 'Enter') return;
  event.preventDefault(); commitDrafts(); render({ searchChanged: true, searchDirection: event.shiftKey ? -1 : 1 });
};
for (const [id, number] of [['userPart', 2], ['systemPart', 1]]) $(id).onclick = () => { commitDrafts(); part = number; selectedId = undefined; selectedIndex = undefined; render(); $('canvas').scrollTop = 0; };
$('zoom').onchange = () => { zoom = Number($('zoom').value); render(); };
$('notesForm').onsubmit = event => { event.preventDefault(); commitNotes(); };
for (const id of ['title', 'comment']) $(id).oninput = () => { notesDirty = true; $('dirty').textContent = 'Ungespeichert'; commitNotes(); };
// Mark edits in the host on blur, and always flush before save or navigation.
for (const id of ['title', 'comment']) $(id).onchange = commitNotes;
$('signalForm').onsubmit = event => { event.preventDefault(); commitSignal(); };
for (const id of ['signalTitle', 'signalComment']) { $(id).oninput = () => { signalDirty = true; $('dirty').textContent = 'Ungespeichert'; commitSignal(); }; $(id).onchange = commitSignal; }
$('signalAddress').onchange = loadSignal;
$('operandForm').onsubmit = event => { event.preventDefault(); selectedOperation('operands', { value: $('operand').value }); };
$('toggleContact').onclick = () => selectedOperation('toggle');
$('deleteContact').onclick = () => selectedOperation('deleteContact');
$('insertForm').onsubmit = event => { event.preventDefault(); selectedOperation('insertContact', { connection: event.submitter.name, address: $('newAddress').value.trim().toUpperCase() }); };
$('newNetwork').onclick = () => { commitDrafts(); $('newDialog').showModal(); };
$('cancelNew').onclick = () => $('newDialog').close();
$('newForm').onsubmit = event => { event.preventDefault(); edit({ type: 'new', networkId: selectedId, group: $('newKind').value === 'group', input: $('newInput').value.trim().toUpperCase(), output: $('newOutput').value.trim().toUpperCase() }); $('newDialog').close(); };
$('addBlock').onclick = () => { commitDrafts(); blockDefaults(); $('blockDialog').showModal(); };
$('cancelBlock').onclick = () => $('blockDialog').close();
function blockDefaults() {
  const op = $('blockType').value;
  $('resetLabel').hidden = op !== 'CNT';
  const spec = reference.instructions[op], args = spec.defaults || (op === 'OUT' ? ['#70010'] : ['M100', 'M110']);
  operandFields('blockFields', 'blockOperands', { op, args });
  $('blockHelp').textContent = spec.description + (reference.STATEFUL.has(op) ? ' Wird vor dem bestehenden Ausgang eingefügt.' : ' Ersetzt den bestehenden Ausgang.');
}
$('blockType').onchange = blockDefaults;
$('blockForm').onsubmit = event => { event.preventDefault(); const op = $('blockType').value; selectedOperation(reference.STATEFUL.has(op) ? 'function' : 'output', { op, value: $('blockOperands').value, reset: $('blockReset').value.trim().toUpperCase() }); $('blockDialog').close(); };
$('deleteNetwork').onclick = () => $('deleteDialog').showModal();
$('deleteDialog').onclose = () => { if ($('deleteDialog').returnValue === 'delete') selectedOperation('deleteNetwork'); };
$('moveUp').onclick = () => selectedOperation('move', { direction: -1 }); $('moveDown').onclick = () => selectedOperation('move', { direction: 1 });
function save() { commitDrafts(); queue.push({ action: 'save' }); pump(); }
$('save').onclick = save; $('undo').onclick = () => { commitDrafts(); queue.push({ action: 'undo' }); pump(); }; $('redo').onclick = () => { queue.push({ action: 'redo' }); pump(); };
document.addEventListener('keydown', event => {
  if (!(event.ctrlKey || event.metaKey)) return;
  if (event.key.toLowerCase() === 's') { event.preventDefault(); save(); }
  if (!['INPUT', 'TEXTAREA'].includes(event.target.tagName) && ['z', 'y'].includes(event.key.toLowerCase())) { event.preventDefault(); send(event.key.toLowerCase() === 'y' || event.shiftKey ? 'redo' : 'undo'); }
});
window.addEventListener('message', event => {
  if (event.data.type === 'online') { if (state) { state.online = event.data.online; if (event.data.transfer) state.transfer = event.data.transfer; render(); } return; }
  if (event.data.type !== 'state') return;
  const previous = state; state = { ...event.data.state, trusted: event.data.trusted };
  const inserted = previous && state.networks.find(n => !previous.networks.some(old => old.id === n.id));
  if (inserted) { selectedId = inserted.id; selectedIndex = undefined; part = inserted.part; $('search').value = ''; }
  if (event.data.requestId === waitingId) pending = false;
  if (event.data.message || !previous) $('status').textContent = event.data.message || 'Bereit · Änderungen bleiben lokal';
  render(); if (inserted) scrollToNetwork(inserted.id); pump();
});
send('ready');
