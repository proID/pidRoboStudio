'use strict';
const { blockRows, instructions, signalName, sequentialIO, addressInfo } = require('../src/ladder-reference');
const ROW = 132, BASELINE = 62, CONTACT_WIDTH = 172, FUNCTION_WIDTH = 196;
function parallelBranches(node) {
  // Consecutive OR/OR-STR nodes share one pair of buses. Keep series paths and
  // function inputs intact, and keep the original leaves for instruction selection.
  return node.children.flatMap(child => child.kind === 'parallel' ? parallelBranches(child) : [child]);
}
function dimensions(node, fromRail = false) {
  if (!node.children) return { w: CONTACT_WIDTH, h: ROW };
  const children = (node.kind === 'parallel' ? parallelBranches(node) : node.children)
    .map((child, i) => dimensions(child, fromRail && (node.kind !== 'series' || i === 0)));
  if (node.kind === 'series') return { w: children.reduce((sum, m) => sum + m.w, 0), h: Math.max(...children.map(m => m.h)) };
  if (node.kind === 'parallel') return { w: Math.max(...children.map(m => m.w)) + (fromRail ? 24 : 48), h: children.reduce((sum, m) => sum + m.h, 0) };
  return { w: Math.max(...children.map(m => m.w)) + FUNCTION_WIDTH, h: children.reduce((sum, m) => sum + m.h, 0) };
}
function liveReading(address, online) {
  return online?.enabled && online.status === 'live' && online.validUntil > Date.now() && online.values?.[address]?.quality === 'good' ? online.values[address] : undefined;
}
function andState(a, b) { return a === false || b === false ? false : a === true && b === true ? true : undefined; }
function pathState(node, online) {
  if (node.kind === 'contact') {
    const value = liveReading(node.args[0], online);
    return value ? node.op.endsWith('-NOT') ? !value.bit : value.bit : undefined;
  }
  if (node.kind === 'series') return node.children.reduce((a, child) => andState(a, pathState(child, online)), true);
  if (node.kind === 'parallel') {
    const states = node.children.map(child => pathState(child, online));
    return states.includes(true) ? true : states.every(s => s === false) ? false : undefined;
  }
  // Register values do not reveal the internal completion state of timers/counters.
  return undefined;
}
function drawNetwork(n, canvas, number, { zoom, signals, selectedId, selectedIndex, select, online }) {
  const focusedIndex = canvas.contains(document.activeElement) ? document.activeElement.getAttribute('data-index') : null;
  const horizontalScroll = canvas.scrollLeft;
  canvas.replaceChildren();
  if (!n.graph) {
    const error = document.createElement('p'), raw = document.createElement('pre');
    error.className = 'unsupported'; error.textContent = n.error; raw.textContent = n.raw; canvas.append(error, raw); return;
  }
  const grouped = n.graph.input.kind === 'group';
  const size = grouped ? { w: 0, h: ROW } : dimensions(n.graph.input, true), width = Math.max(320, size.w + 244), height = size.h + 40;
  // The viewport never scales an individual network. Only the shared zoom does.
  const scale = zoom;
  const svg = (tag, attrs = {}, value) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, v] of Object.entries(attrs)) node.setAttribute(key, v);
    if (value !== undefined) node.textContent = value;
    return node;
  };
  const drawing = svg('svg', { viewBox: `0 0 ${width} ${height}`, width: width * scale, height: height * scale, role: 'group', 'aria-label': 'Kontaktplan Netzwerk ' + number });
  const line = (x1, y1, x2, y2, className = 'wire') => drawing.append(svg('line', { x1, y1, x2, y2, class: className }));
  const wireClass = state => 'wire' + (online?.enabled ? !fresh ? ' live-unknown' : state === true ? ' live-on' : state === false ? ' live-off' : ' live-unknown' : '');
  const wire = (x1, y1, x2, y2, state) => line(x1, y1, x2, y2, wireClass(state));
  const text = (x, y, value, className = 'address', anchor = 'middle') => drawing.append(svg('text', { x, y, class: className, 'text-anchor': anchor }, value));
  function hit(node, x, y, w, h) {
    const selected = n.id === selectedId && node.index === selectedIndex;
    const group = svg('g', { class: 'part-symbol' + (selected ? ' selected' : ''), role: 'button', tabindex: 0, 'aria-label': `${node.op} ${node.args.map(address => [address, signalName(address, signals)].filter(Boolean).join(' · ')).join(', ')}`, 'data-index': node.index });
    group.append(svg('rect', { x, y, width: w, height: h, rx: 4, class: 'part-hit' }));
    group.append(svg('title', {}, [node.op + ' ' + node.args.join(', '), instructions[node.op]?.title, ...node.args.flatMap(address => [signalName(address, signals), sequentialIO(address), signals[address]?.comment, addressInfo(address)?.name ? 'Handbuch: ' + addressInfo(address).name : ''])].filter(Boolean).join('\n')));
    group.onclick = () => select(n.id, node.index);
    group.onkeydown = event => { if (['Enter', ' '].includes(event.key)) { event.preventDefault(); select(n.id, node.index); } };
    drawing.append(group);
  }
  function block(node, x, y, { incoming, outgoing, w = CONTACT_WIDTH, h = ROW, through = false, rows = blockRows(node), title = node.op, groupedInput } = {}) {
    const left = x + 16, right = x + w - 16, center = (left + right) / 2, mid = y + BASELINE;
    wire(x, mid, left, mid, incoming);
    if (through) wire(right, mid, x + w, mid, outgoing);
    drawing.append(svg('rect', { x: left, y: y + 8, width: right - left, height: h - 26, rx: 3, class: 'function-box', 'data-op': title }));
    if (groupedInput) {
      hit(groupedInput, left, y + 8, right - left, BASELINE - 10);
      hit(node, left, mid, right - left, h - BASELINE - 18);
    } else hit(node, left, y + 8, right - left, h - 26);
    text(center, mid + 4, title, 'function-name');
    const row = (entry, rowY) => {
      const live = liveReading(entry.value, online), value = entry.value?.startsWith('M') ? live?.value : entry.value?.startsWith('W') ? live?.word : ['PLS', 'PLF'].includes(node.op) ? (live ? Number(live.bit) : undefined) : live?.byte;
      text(left + 9, rowY, entry.label, 'operand-label', 'start');
      text(right - 9, rowY, entry.value + (online?.enabled && /^(?:M|W?#)/.test(entry.value || '') ? ' = ' + (value ?? '?') : ''), 'block-value', 'end');
    };
    rows.above.forEach((entry, i) => row(entry, mid - 20 - (rows.above.length - 1 - i) * 21));
    rows.below.forEach((entry, i) => row(entry, mid + 29 + i * 21));
    const unit = instructions[node.op]?.timeBaseMs;
    if (unit) text(center, y + ROW - 3, /^\d+$/.test(node.args[1]) ? (Number(node.args[1]) * unit / 1000).toLocaleString('de-DE') + ' s · ' + unit + ' ms' : unit + ' ms / Schritt', 'signal-name');
    if (node.op === 'CMP') text(center, y + ROW - 3, 'C / Z → #51400 / #51401', 'signal-name');
    if (node.op === 'PLS' || node.op === 'PLF') text(center, y + ROW - 3, (node.op === 'PLS' ? '↑' : '↓') + ' 1 Scan', 'signal-name');
  }
  function symbol(node, x, y, incoming) {
    const center = x + CONTACT_WIDTH / 2, mid = y + BASELINE, address = node.args[0], name = signals[address]?.title?.trim() || addressInfo(address)?.name;
    if (node.kind !== 'contact' && node.kind !== 'coil') { block(node, x, y, { incoming }); return; }
    const value = liveReading(address, online);
    const conducting = value && (node.kind === 'contact' && node.op.endsWith('-NOT') ? !value.bit : value.bit);
    const liveClass = online?.enabled ? value ? conducting ? ' live-on' : ' live-off' : ' live-unknown' : '';
    hit(node, x + 4, y + 3, CONTACT_WIDTH - 8, ROW - 6);
    const outgoing = node.kind === 'coil' ? value?.bit : andState(incoming, conducting);
    wire(x, mid, center - 15, mid, incoming); wire(center + 15, mid, x + CONTACT_WIDTH, mid, outgoing);
    if (node.kind === 'contact') {
      line(center - 12, mid - 15, center - 12, mid + 15, 'symbol-line' + liveClass); line(center + 12, mid - 15, center + 12, mid + 15, 'symbol-line' + liveClass);
      // The contact terminals must meet the incoming wires exactly.
      wire(center - 15, mid, center - 12, mid, incoming); wire(center + 12, mid, center + 15, mid, outgoing);
      if (node.op.endsWith('-NOT')) line(center - 19, mid + 21, center + 19, mid - 21, 'symbol-line' + liveClass);
    } else drawing.append(svg('path', { d: `M ${center - 8} ${mid - 18} Q ${center - 30} ${mid} ${center - 8} ${mid + 18} M ${center + 8} ${mid - 18} Q ${center + 30} ${mid} ${center + 8} ${mid + 18}`, class: 'coil' + liveClass }));
    if (online?.enabled) text(center, mid + 22, value ? value.bit ? '1' : '0' : '?', 'live-bit' + liveClass);
    const sequential = sequentialIO(address);
    if (sequential) text(center, mid - 45, sequential, 'signal-name');
    text(center, mid - 29, address);
    if (name) {
      // Two short lines keep manual names readable without widening the circuit.
      const words = name.split(/\s+/), rows = [''];
      for (const word of words) {
        const last = rows.length - 1;
        if (rows[last] && (rows[last] + ' ' + word).length > 24) rows.push(word);
        else rows[last] += (rows[last] ? ' ' : '') + word;
      }
      rows.slice(0, 2).forEach((row, i) => text(center, mid + 39 + i * 14, row.length > 24 || (i === 1 && rows.length > 2) ? row.slice(0, 23) + '…' : row, 'signal-name'));
    }
  }
  function draw(node, x, y, fromRail = false, incoming = true) {
    const m = dimensions(node, fromRail), rowY = y + BASELINE;
    if (!node.children) {
      if (fromRail) wire(25, rowY, x, rowY, incoming);
      symbol(node, x, y, incoming); return;
    }
    if (node.kind === 'series') {
      let nextX = x, state = incoming;
      for (const [i, child] of node.children.entries()) {
        const childFromRail = fromRail && i === 0;
        draw(child, nextX, y, childFromRail, state); nextX += dimensions(child, childFromRail).w; state = andState(state, pathState(child, online));
      }
      return;
    }
    if (node.kind === 'parallel') {
      // A branch at the network entrance is fed directly by the power rail.
      // Only branches after a series condition need their own left junction.
      const inputX = fromRail ? x : x + 24;
      let nextY = y; const centers = [], outputs = [];
      for (const child of parallelBranches(node)) {
        const d = dimensions(child, fromRail), cy = nextY + BASELINE; centers.push(cy);
        const output = andState(incoming, pathState(child, online)); outputs.push(output);
        draw(child, inputX, nextY, fromRail, incoming); wire(inputX + d.w, cy, x + m.w - 24, cy, output); nextY += d.h;
      }
      if (!fromRail) wire(x, rowY, inputX, rowY, incoming);
      const output = andState(incoming, pathState(node, online));
      wire(x + m.w - 24, rowY, x + m.w, rowY, output);
      for (const cx of fromRail ? [x + m.w - 24] : [inputX, x + m.w - 24]) {
        for (let i = 1; i < centers.length; i++) {
          const lower = outputs.slice(i), state = cx === inputX && !fromRail ? incoming : lower.includes(true) ? true : lower.every(s => s === false) ? false : undefined;
          wire(cx, centers[i - 1], cx, centers[i], state);
        }
        for (const [i, cy] of centers.entries()) drawing.append(svg('circle', { cx, cy, r: 3, class: 'junction' + (fresh && (cx === inputX && !fromRail ? incoming : outputs[i]) === true ? ' live-on' : '') }));
      }
      return;
    }
    // CNT has two independent expressions. R never becomes an OR branch of C.
    const inputWidth = m.w - FUNCTION_WIDTH, boxX = x + inputWidth + 12;
    let nextY = y;
    for (const [i, child] of node.children.entries()) {
      const d = dimensions(child, fromRail), cy = nextY + BASELINE;
      draw(child, x, nextY, fromRail, incoming);
      const portState = andState(incoming, pathState(child, online));
      const portY = node.op === 'CNT' ? y + BASELINE + i * ROW : cy;
      // Keep CNT's two ports and block height fixed even with a branched C input.
      // Route R in the free gap after the input circuits, outside their branch buses.
      wire(x + d.w, cy, boxX + 2, cy, portState);
      if (cy !== portY) wire(boxX + 2, cy, boxX + 2, portY, portState);
      wire(boxX + 2, portY, boxX + 16, portY, portState);
      if (node.op === 'CNT') text(boxX + 9, portY - 8, i === 0 ? 'C ↑' : 'R', 'signal-name', 'end');
      nextY += d.h;
    }
    block(node, boxX, y, { w: 184, h: node.op === 'CNT' ? 2 * ROW : ROW, through: true });
  }
  const y = 20, rowY = y + BASELINE;
  const fresh = online?.enabled && online.status === 'live' && online.validUntil > Date.now();
  line(25, 19, 25, height - 19, 'rail' + (fresh && !grouped ? ' live-on' : ''));
  if (grouped) {
    line(25, rowY, 64, rowY);
    block(n.graph.output, 64, y, { title: 'GRP', rows: { above: [{ label: 'S', value: n.graph.input.args[0] }], below: [{ label: 'D', value: n.graph.output.args[0] }] }, groupedInput: n.graph.input });
  } else {
    draw(n.graph.input, 38, y, true); symbol(n.graph.output, 38 + size.w, y, pathState(n.graph.input, online));
    // Arithmetic, transfer, compare and pulse blocks terminate a network.
    // Their D/S2 data operand must not be drawn as a Boolean output terminal.
    if (n.graph.output.kind === 'coil') { const output = liveReading(n.graph.output.args[0], online)?.bit; line(width - 25, 19, width - 25, height - 19, 'rail' + (fresh && output === true ? ' live-on' : '')); wire(38 + size.w + CONTACT_WIDTH, rowY, width - 25, rowY, output); }
  }
  canvas.append(drawing); canvas.scrollLeft = horizontalScroll;
  if (focusedIndex !== null) drawing.querySelector(`[data-index="${focusedIndex}"]`)?.focus({ preventScroll: true });
}
module.exports = { dimensions, drawNetwork, liveReading, pathState };
