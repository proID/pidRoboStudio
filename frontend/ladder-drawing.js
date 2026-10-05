'use strict';
const { blockRows, instructions } = require('../src/ladder-reference');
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
function drawNetwork(n, canvas, number, { zoom, signals, selectedId, selectedIndex, select }) {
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
  const text = (x, y, value, className = 'address', anchor = 'middle') => drawing.append(svg('text', { x, y, class: className, 'text-anchor': anchor }, value));
  function hit(node, x, y, w, h) {
    const selected = n.id === selectedId && node.index === selectedIndex;
    const group = svg('g', { class: 'part-symbol' + (selected ? ' selected' : ''), role: 'button', tabindex: 0, 'aria-label': `${node.op} ${node.args.join(', ')}`, 'data-index': node.index });
    group.append(svg('rect', { x, y, width: w, height: h, rx: 4, class: 'part-hit' }));
    group.append(svg('title', {}, [node.op + ' ' + node.args.join(', '), instructions[node.op]?.title, ...node.args.flatMap(address => [signals[address]?.title, signals[address]?.comment])].filter(Boolean).join('\n')));
    group.onclick = () => select(n.id, node.index);
    group.onkeydown = event => { if (['Enter', ' '].includes(event.key)) { event.preventDefault(); select(n.id, node.index); } };
    drawing.append(group);
  }
  function block(node, x, y, { w = CONTACT_WIDTH, h = ROW, through = false, rows = blockRows(node), title = node.op, groupedInput } = {}) {
    const left = x + 16, right = x + w - 16, center = (left + right) / 2, mid = y + BASELINE;
    line(x, mid, left, mid);
    if (through) line(right, mid, x + w, mid);
    drawing.append(svg('rect', { x: left, y: y + 8, width: right - left, height: h - 26, rx: 3, class: 'function-box', 'data-op': title }));
    if (groupedInput) {
      hit(groupedInput, left, y + 8, right - left, BASELINE - 10);
      hit(node, left, mid, right - left, h - BASELINE - 18);
    } else hit(node, left, y + 8, right - left, h - 26);
    text(center, mid + 4, title, 'function-name');
    const row = (entry, rowY) => { text(left + 9, rowY, entry.label, 'operand-label', 'start'); text(right - 9, rowY, entry.value, 'block-value', 'end'); };
    rows.above.forEach((entry, i) => row(entry, mid - 20 - (rows.above.length - 1 - i) * 21));
    rows.below.forEach((entry, i) => row(entry, mid + 29 + i * 21));
    const unit = instructions[node.op]?.timeBaseMs;
    if (unit) text(center, y + ROW - 3, /^\d+$/.test(node.args[1]) ? (Number(node.args[1]) * unit / 1000).toLocaleString('de-DE') + ' s · ' + unit + ' ms' : unit + ' ms / Schritt', 'signal-name');
    if (node.op === 'CMP') text(center, y + ROW - 3, 'C / Z → #51400 / #51401', 'signal-name');
    if (node.op === 'PLS' || node.op === 'PLF') text(center, y + ROW - 3, (node.op === 'PLS' ? '↑' : '↓') + ' 1 Scan', 'signal-name');
  }
  function symbol(node, x, y) {
    const center = x + CONTACT_WIDTH / 2, mid = y + BASELINE, address = node.args[0], name = signals[address]?.title;
    if (node.kind !== 'contact' && node.kind !== 'coil') { block(node, x, y); return; }
    hit(node, x + 4, y + 3, CONTACT_WIDTH - 8, ROW - 6);
    line(x, mid, center - 15, mid); line(center + 15, mid, x + CONTACT_WIDTH, mid);
    if (node.kind === 'contact') {
      line(center - 12, mid - 15, center - 12, mid + 15, 'symbol-line'); line(center + 12, mid - 15, center + 12, mid + 15, 'symbol-line');
      // The contact terminals must meet the incoming wires exactly.
      line(center - 15, mid, center - 12, mid); line(center + 12, mid, center + 15, mid);
      if (node.op.endsWith('-NOT')) line(center - 19, mid + 21, center + 19, mid - 21, 'symbol-line');
    } else drawing.append(svg('path', { d: `M ${center - 8} ${mid - 18} Q ${center - 30} ${mid} ${center - 8} ${mid + 18} M ${center + 8} ${mid - 18} Q ${center + 30} ${mid} ${center + 8} ${mid + 18}`, class: 'coil' }));
    text(center, mid - 29, address);
    if (name) text(center, mid + 39, name.length > 21 ? name.slice(0, 20) + '…' : name, 'signal-name');
  }
  function draw(node, x, y, fromRail = false) {
    const m = dimensions(node, fromRail), rowY = y + BASELINE;
    if (!node.children) {
      if (fromRail) line(25, rowY, x, rowY);
      symbol(node, x, y); return;
    }
    if (node.kind === 'series') {
      let nextX = x;
      for (const [i, child] of node.children.entries()) {
        const childFromRail = fromRail && i === 0;
        draw(child, nextX, y, childFromRail); nextX += dimensions(child, childFromRail).w;
      }
      return;
    }
    if (node.kind === 'parallel') {
      // A branch at the network entrance is fed directly by the power rail.
      // Only branches after a series condition need their own left junction.
      const inputX = fromRail ? x : x + 24;
      let nextY = y; const centers = [];
      for (const child of parallelBranches(node)) {
        const d = dimensions(child, fromRail), cy = nextY + BASELINE; centers.push(cy);
        draw(child, inputX, nextY, fromRail); line(inputX + d.w, cy, x + m.w - 24, cy); nextY += d.h;
      }
      if (!fromRail) line(x, rowY, inputX, rowY);
      line(x + m.w - 24, rowY, x + m.w, rowY);
      for (const cx of fromRail ? [x + m.w - 24] : [inputX, x + m.w - 24]) {
        line(cx, centers[0], cx, centers.at(-1));
        for (const cy of centers) drawing.append(svg('circle', { cx, cy, r: 3, class: 'junction' }));
      }
      return;
    }
    // CNT has two independent expressions. R never becomes an OR branch of C.
    const inputWidth = m.w - FUNCTION_WIDTH, boxX = x + inputWidth + 12;
    let nextY = y;
    for (const [i, child] of node.children.entries()) {
      const d = dimensions(child, fromRail), cy = nextY + BASELINE;
      draw(child, x, nextY, fromRail);
      const portY = node.op === 'CNT' ? y + BASELINE + i * ROW : cy;
      // Keep CNT's two ports and block height fixed even with a branched C input.
      // Route R in the free gap after the input circuits, outside their branch buses.
      line(x + d.w, cy, boxX + 2, cy);
      if (cy !== portY) line(boxX + 2, cy, boxX + 2, portY);
      line(boxX + 2, portY, boxX + 16, portY);
      if (node.op === 'CNT') text(boxX + 9, portY - 8, i === 0 ? 'C ↑' : 'R', 'signal-name', 'end');
      nextY += d.h;
    }
    block(node, boxX, y, { w: 184, h: node.op === 'CNT' ? 2 * ROW : ROW, through: true });
  }
  const y = 20, rowY = y + BASELINE;
  line(25, 19, 25, height - 19, 'rail');
  if (grouped) {
    line(25, rowY, 64, rowY);
    block(n.graph.output, 64, y, { title: 'GRP', rows: { above: [{ label: 'S', value: n.graph.input.args[0] }], below: [{ label: 'D', value: n.graph.output.args[0] }] }, groupedInput: n.graph.input });
  } else {
    draw(n.graph.input, 38, y, true); symbol(n.graph.output, 38 + size.w, y);
    // Arithmetic, transfer, compare and pulse blocks terminate a network.
    // Their D/S2 data operand must not be drawn as a Boolean output terminal.
    if (n.graph.output.kind === 'coil') { line(width - 25, 19, width - 25, height - 19, 'rail'); line(38 + size.w + CONTACT_WIDTH, rowY, width - 25, rowY); }
  }
  canvas.append(drawing); canvas.scrollLeft = horizontalScroll;
  if (focusedIndex !== null) drawing.querySelector(`[data-index="${focusedIndex}"]`)?.focus({ preventScroll: true });
}
module.exports = { dimensions, drawNetwork };
