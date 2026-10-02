'use strict';
const api = acquireVsCodeApi();
const $ = id => document.getElementById(id);
const svgNS = 'http://www.w3.org/2000/svg';
let state, selectedId, selectedIndex, part = 2, pending = false, zoom = 'fit';
let notesKey, signalKey, notesDirty = false, signalDirty = false;
let requestId = 0, waitingId;
const queue = [];
const networkCards = new Map();
const contactOps = new Set(['STR', 'STR-NOT', 'AND', 'AND-NOT', 'OR', 'OR-NOT']);
const el = (tag, text, className) => { const n = document.createElement(tag); if (text !== undefined) n.textContent = text; if (className) n.className = className; return n; };
const svg = (tag, attrs = {}, text) => { const n = document.createElementNS(svgNS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); if (text !== undefined) n.textContent = text; return n; };
const network = () => state?.networks.find(n => n.id === selectedId);
function send(action) { api.postMessage({ action }); }
function pump() {
  if (pending || !state || !queue.length) return;
  pending = true; const next = queue.shift();
  waitingId = ++requestId;
  api.postMessage({ action: next.action || 'edit', requestId: waitingId, revision: state.revision, operation: next.action ? undefined : next });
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
  if (signalKey === address) return;
  commitSignal(); signalKey = address;
  $('signalTitle').value = state.signals[address]?.title || ''; $('signalComment').value = state.signals[address]?.comment || '';
  renderReferences(address);
}

function dimensions(node) {
  if (!node.children) return { w: 172, h: 108 };
  const children = node.children.map(dimensions);
  if (node.kind === 'series') return { w: children.reduce((s, m) => s + m.w, 0), h: Math.max(...children.map(m => m.h)) };
  if (node.kind === 'parallel') return { w: Math.max(...children.map(m => m.w)) + 48, h: children.reduce((s, m) => s + m.h, 0) };
  return { w: Math.max(...children.map(m => m.w)) + 196, h: children.reduce((s, m) => s + m.h, 0) };
}
function drawNetwork(n, canvas, number) {
  const focusedIndex = canvas.contains(document.activeElement) ? document.activeElement.getAttribute('data-index') : null;
  const horizontalScroll = canvas.scrollLeft;
  canvas.replaceChildren();
  if (!n.graph) { canvas.append(el('p', n.error, 'unsupported'), el('pre', n.raw)); return; }
  const size = dimensions(n.graph.input), width = size.w + 244, height = Math.max(210, size.h + 70);
  const scale = zoom === 'fit' ? Math.max(.35, Math.min(1, (canvas.clientWidth - 44) / width)) : zoom;
  const drawing = svg('svg', { viewBox: `0 0 ${width} ${height}`, width: width * scale, height: height * scale, role: 'group', 'aria-label': 'Kontaktplan Netzwerk ' + number });
  function line(x1, y1, x2, y2, className = 'wire') { drawing.append(svg('line', { x1, y1, x2, y2, class: className })); }
  function text(x, y, value, className = 'address', anchor = 'middle') { drawing.append(svg('text', { x, y, class: className, 'text-anchor': anchor }, value)); }
  function symbol(node, x, y, w = 172, h = 108) {
    const center = x + w / 2, mid = y + h / 2, selected = n.id === selectedId && node.index === selectedIndex;
    const hit = svg('g', { class: 'part-symbol' + (selected ? ' selected' : ''), role: 'button', tabindex: 0, 'aria-label': `${node.op} ${node.args.join(', ')}`, 'data-index': node.index });
    hit.append(svg('rect', { x: x + 4, y: y + 3, width: w - 8, height: h - 6, rx: 7, class: 'part-hit' }));
    const choose = () => selectNetwork(n.id, { jump: false, index: node.index });
    hit.addEventListener('click', choose); hit.addEventListener('keydown', event => { if (['Enter', ' '].includes(event.key)) { event.preventDefault(); choose(); } });
    const address = node.args[0], name = state.signals[address]?.title;
    hit.append(svg('title', {}, [node.op + ' ' + node.args.join(', '), name, state.signals[address]?.comment].filter(Boolean).join('\n')));
    drawing.append(hit);
    if (node.kind === 'contact') {
      line(x, mid, center - 12, mid); line(center + 12, mid, x + w, mid);
      line(center - 12, mid - 15, center - 12, mid + 15, 'symbol-line'); line(center + 12, mid - 15, center + 12, mid + 15, 'symbol-line');
      if (node.op.endsWith('-NOT')) line(center - 19, mid + 21, center + 19, mid - 21, 'symbol-line');
      text(center, mid - 27, address); if (name) text(center, mid + 39, shorten(name), 'signal-name');
    } else if (node.kind === 'coil') {
      line(x, mid, center - 15, mid); line(center + 15, mid, x + w, mid);
      drawing.append(svg('path', { d: `M ${center - 8} ${mid - 18} Q ${center - 30} ${mid} ${center - 8} ${mid + 18} M ${center + 8} ${mid - 18} Q ${center + 30} ${mid} ${center + 8} ${mid + 18}`, class: 'coil' }));
      if (node.op !== 'OUT') text(center, mid + 5, node.op === 'PLS' ? 'P' : 'N');
      text(center, mid - 29, address); if (name) text(center, mid + 39, shorten(name), 'signal-name');
    } else {
      line(x, mid, x + 14, mid); line(x + w - 14, mid, x + w, mid);
      drawing.append(svg('rect', { x: x + 14, y: mid - 34, width: w - 28, height: 68, rx: 3, class: 'function-box' }));
      text(center, mid - 10, node.op === 'GSTR' ? 'GRUPPE · IN' : node.op === 'GOUT' ? 'GRUPPE · OUT' : node.op, 'function-name');
      text(center, mid + 15, node.args.join(', '), 'block-args');
      if (node.op === 'TMR' && /^\d+$/.test(node.args[1])) text(center, mid + 51, (Number(node.args[1]) / 10).toLocaleString('de-DE') + ' s', 'signal-name');
    }
  }
  function draw(node, x, y, availableHeight) {
    const m = dimensions(node), centerY = y + availableHeight / 2;
    if (!node.children) { symbol(node, x, centerY - 54); return; }
    if (node.kind === 'series') { let next = x; for (const child of node.children) { draw(child, next, y, availableHeight); next += dimensions(child).w; } return; }
    if (node.kind === 'parallel') {
      let nextY = centerY - m.h / 2; const centers = [];
      for (const child of node.children) {
        const d = dimensions(child), cy = nextY + d.h / 2; centers.push(cy);
        line(x + 24, cy, x + 24, cy); draw(child, x + 24, nextY, d.h);
        line(x + 24 + d.w, cy, x + m.w - 24, cy); nextY += d.h;
      }
      line(x, centerY, x + 24, centerY); line(x + m.w - 24, centerY, x + m.w, centerY);
      line(x + 24, centers[0], x + 24, centers.at(-1)); line(x + m.w - 24, centers[0], x + m.w - 24, centers.at(-1));
      for (const cx of [x + 24, x + m.w - 24]) drawing.append(svg('circle', { cx, cy: centerY, r: 3, class: 'junction' }));
      return;
    }
    // Timer and counter inputs stay separate; a CNT reset is not an OR branch.
    const inputWidth = m.w - 196; let nextY = centerY - m.h / 2;
    const boxX = x + inputWidth + 12;
    if (node.op === 'CNT') line(x - 13, centerY - m.h / 2 + 14, x - 13, centerY + m.h / 2 - 14, 'rail');
    for (const [i, child] of node.children.entries()) {
      const d = dimensions(child), cy = nextY + d.h / 2;
      if (node.op === 'CNT') line(x - 13, cy, x, cy);
      draw(child, x, nextY, d.h); line(x + d.w, cy, boxX + 14, cy);
      if (node.op === 'CNT') text(boxX + 6, cy - 7, i === 0 ? 'C' : 'R', 'signal-name', 'end');
      nextY += d.h;
    }
    if (node.op === 'CNT') {
      const top = centerY - m.h / 2 + 18, boxHeight = m.h - 36;
      drawing.append(svg('rect', { x: boxX + 14, y: top, width: 144, height: boxHeight, rx: 4, class: 'function-box' }));
      const hit = svg('g', { role: 'button', tabindex: 0, class: 'part-symbol' + (n.id === selectedId && selectedIndex === node.index ? ' selected' : ''), 'aria-label': node.op + ' ' + node.args.join(', '), 'data-index': node.index });
      hit.append(svg('rect', { x: boxX + 14, y: top, width: 144, height: boxHeight, rx: 4, class: 'part-hit' }));
      const choose = () => selectNetwork(n.id, { jump: false, index: node.index });
      hit.onclick = choose; hit.onkeydown = event => { if (['Enter', ' '].includes(event.key)) { event.preventDefault(); choose(); } }; drawing.append(hit);
      text(boxX + 86, centerY - 9, 'CNT', 'function-name'); text(boxX + 86, centerY + 17, node.args.join(', '), 'block-args'); line(boxX + 158, centerY, x + m.w, centerY);
    } else symbol(node, boxX, centerY - 54, 184);
  }
  const y = 35, middle = y + size.h / 2;
  line(25, 19, 25, height - 19, 'rail'); line(width - 25, 19, width - 25, height - 19, 'rail');
  if (n.graph.input.op !== 'CNT') line(25, middle, 38, middle);
  draw(n.graph.input, 38, y, size.h);
  symbol(n.graph.output, 38 + size.w, middle - 54); line(38 + size.w + 172, middle, width - 25, middle);
  canvas.append(drawing);
  canvas.scrollLeft = horizontalScroll;
  if (focusedIndex !== null) drawing.querySelector(`[data-index="${focusedIndex}"]`)?.focus({ preventScroll: true });
}
function shorten(value) { return value.length > 21 ? value.slice(0, 20) + '…' : value; }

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
    const signature = JSON.stringify([n.raw, n.error, ordinal, n.id === selectedId ? selectedIndex : null, zoom, canvas.clientWidth,
      n.instructions.map(i => i.args.map(address => state.signals[address]))]);
    if (entry.signature !== signature) { drawNetwork(n, canvas, ordinal); entry.signature = signature; }
  }
  stack.scrollTop = anchor?.isConnected ? anchor.offsetTop - anchorOffset : scroll;
}

function renderReferences(address) {
  $('references').replaceChildren();
  if (!address) return;
  const references = state.networks.filter(n => n.instructions.some(i => i.args.includes(address)));
  for (const n of references) {
    const button = el('button', `${n.part === 1 ? 'S' : 'A'}${state.networks.filter(item => item.part === n.part).indexOf(n) + 1} · ${n.title || n.graph?.output.args.join(', ') || 'Netzwerk'}`, 'reference');
    button.onclick = () => { part = n.part; selectNetwork(n.id); }; $('references').append(button);
  }
  if (!references.length) $('references').append(el('p', 'Keine direkten Verwendungen.', 'hint'));
}
function render({ filterChanged = false } = {}) {
  if (!state) return;
  const list = state.networks.filter(n => n.part === part), query = $('search').value.trim().toLocaleLowerCase();
  const filtered = list.filter(n => !query || [n.raw, n.title, n.comment, ...n.instructions.flatMap(i => i.args.map(a => (state.signals[a]?.title || '') + ' ' + (state.signals[a]?.comment || '')))].join(' ').toLocaleLowerCase().includes(query));
  // A comment edit can stop matching the search; keep its inspector attached to
  // that network until the user navigates or changes the search themselves.
  if (!list.some(n => n.id === selectedId) || (filterChanged && !filtered.some(n => n.id === selectedId))) { selectedId = filtered[0]?.id; selectedIndex = undefined; }
  const n = network(), writable = state.trusted !== false && n?.editable;
  $('filename').textContent = state.filename; $('sidecar').textContent = state.sidecar;
  $('dirty').textContent = state.dirty || notesDirty || signalDirty ? 'Ungespeichert' : 'Gespeichert'; $('dirty').classList.toggle('modified', state.dirty);
  $('save').disabled = state.trusted === false || state.saving;
  $('userPart').setAttribute('aria-pressed', part === 2); $('systemPart').setAttribute('aria-pressed', part === 1);
  const scroll = $('networkList').scrollTop;
  $('networkList').replaceChildren(...filtered.map(item => {
    const button = el('button', undefined, 'network-item' + (item.id === selectedId ? ' active' : ''));
    button.setAttribute('aria-pressed', item.id === selectedId); button.onclick = () => { selectNetwork(item.id, { jump: false }); scrollToNetwork(item.id); };
    button.append(el('span', String(list.indexOf(item) + 1).padStart(3, '0'), 'network-no'), el('strong', item.title || item.graph?.output.args.at(-1) || 'Unbekanntes Netzwerk'), el('small', item.comment || item.instructions.map(i => i.op).filter((op, i, all) => all.indexOf(op) === i).join(' · ')));
    return button;
  })); $('networkList').scrollTop = scroll;
  $('networkCount').textContent = `${filtered.length} von ${list.length} Netzwerken · PART ${part}`;
  $('networkNumber').textContent = n ? `${part === 1 ? 'SYSTEM' : 'ANWENDER'} · NETZWERK ${list.indexOf(n) + 1} · ZEILE ${n.line}` : 'NETZWERK';
  $('networkTitle').textContent = n?.title || n?.graph?.output.args.at(-1) || 'Netzwerk auswählen';
  $('editHint').textContent = part === 1 ? 'Systemlogik · schreibgeschützt · Kommentare möglich' : n?.error ? 'Nicht unterstützte Logik · Original bleibt erhalten' : 'Baustein auswählen · Eigenschaften rechts bearbeiten';
  $('newNetwork').disabled = !state.structureValid || state.trusted === false;
  ['moveUp', 'moveDown', 'deleteNetwork'].forEach(id => $(id).disabled = !writable);
  $('addBlock').disabled = !writable || n?.graph?.input.kind === 'group';
  $('moveUp').disabled ||= list.indexOf(n) === 0; $('moveDown').disabled ||= list.indexOf(n) === list.length - 1;
  if (notesKey !== n?.id || (!notesDirty && !pending && !queue.some(op => op.type === 'notes') && !['title', 'comment'].includes(document.activeElement?.id))) { notesKey = n?.id; $('title').value = n?.title || ''; $('comment').value = n?.comment || ''; }
  for (const control of $('notesForm').elements) control.disabled = !n || state.trusted === false;
  const item = n?.instructions[selectedIndex]; $('noElement').hidden = !!item; $('elementForm').hidden = !item;
  $('elementType').textContent = item?.op || '';
  if (item) {
    if (document.activeElement !== $('operand')) $('operand').value = item.args.join(',');
    $('operand').disabled = $('applyOperand').disabled = !writable;
    const contact = contactOps.has(item.op);
    ['toggleContact', 'deleteContact', 'newAddress'].forEach(id => $(id).disabled = !writable || !contact);
    $('insertForm').hidden = !contact; $('toggleContact').hidden = $('deleteContact').hidden = !contact;
    $('operandHelp').textContent = item.op === 'TMR' ? 'Istwertregister, Sollwert · TMR zählt in 100 ms.' : item.op === 'CNT' ? 'Istwertregister, Sollwert · C: Zähleingang · R: Rücksetzen.' : item.op === 'BMOV' ? 'Quelle, Byteanzahl, Ziel.' : item.op === 'MOV' ? 'Quelle, Ziel.' : 'Operanden wie in der Anweisungsliste; mehrere durch Komma trennen.';
    const addresses = item.args.filter(a => /^(?:W?#|M)/.test(a));
    const oldAddress = $('signalAddress').value;
    $('signalAddress').replaceChildren(...addresses.map(a => { const option = el('option', a); option.value = a; return option; }));
    if (addresses.includes(oldAddress)) $('signalAddress').value = oldAddress;
    for (const control of $('signalForm').elements) control.disabled = !addresses.length || state.trusted === false;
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
  renderNetworkStack(filtered, list);
}

$('search').oninput = () => { commitDrafts(); render({ filterChanged: true }); $('canvas').scrollTop = 0; };
for (const [id, number] of [['userPart', 2], ['systemPart', 1]]) $(id).onclick = () => { commitDrafts(); part = number; selectedId = undefined; selectedIndex = undefined; render(); $('canvas').scrollTop = 0; };
$('zoom').onchange = () => { zoom = $('zoom').value === 'fit' ? 'fit' : Number($('zoom').value); render(); };
let stackWidth;
new ResizeObserver(() => {
  const width = $('canvas').clientWidth;
  if (state && width !== stackWidth) { stackWidth = width; render(); }
}).observe($('canvas'));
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
  const defaults = { TMR: ['M010,10', 'Einschaltverzögerung: Istwertregister, Sollwert (100 ms). Wird vor dem bestehenden Ausgang eingefügt.'], CNT: ['M011,10', 'Abwärtszähler: Istwertregister, Sollwert. Die vorhandene Logik zählt (C), der neue Kontakt setzt zurück (R).'], OUT: ['#70000', 'Ausgangsspule. Ersetzt den aktuellen Ausgang.'], PLS: ['#70000', 'Positive Flanke. Ersetzt den aktuellen Ausgang.'], PLF: ['#70000', 'Negative Flanke. Ersetzt den aktuellen Ausgang.'], MOV: ['0,M100', 'Wert übertragen: Quelle, Ziel. Ersetzt den aktuellen Ausgang.'], BMOV: ['M100,2,M110', 'Block kopieren: Quelle, Byteanzahl, Ziel. Ersetzt den aktuellen Ausgang.'], CMP: ['M100,0', 'Vergleichen: Quelle 1, Quelle 2. Ersetzt den aktuellen Ausgang.'] };
  const def = defaults[op] || (['BIN', 'BCD', 'WNOT'].includes(op) ? ['M100,M110', 'Quelle, Ziel. Ersetzt den aktuellen Ausgang.'] : ['M100,1,M110', 'Quelle, zweite Quelle bzw. Anzahl, Ziel. Ersetzt den aktuellen Ausgang.']);
  $('blockOperands').value = def[0]; $('blockHelp').textContent = def[1];
}
$('blockType').onchange = blockDefaults;
$('blockForm').onsubmit = event => { event.preventDefault(); const op = $('blockType').value; selectedOperation(['TMR', 'CNT'].includes(op) ? 'function' : 'output', { op, value: $('blockOperands').value, reset: $('blockReset').value.trim().toUpperCase() }); $('blockDialog').close(); };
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
  if (event.data.type !== 'state') return;
  const previous = state; state = { ...event.data.state, trusted: event.data.trusted };
  const inserted = previous && state.networks.find(n => !previous.networks.some(old => old.id === n.id));
  if (inserted) { selectedId = inserted.id; selectedIndex = undefined; part = inserted.part; $('search').value = ''; }
  if (event.data.requestId === waitingId) pending = false;
  $('status').textContent = event.data.message || 'Bereit · Änderungen bleiben lokal';
  render(); if (inserted) scrollToNetwork(inserted.id); pump();
});
send('ready');
