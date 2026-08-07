'use strict';

const NODE_WIDTH = 190;
const NODE_HEIGHT = 62;
const NODE_GAP = 42;
const LAYER_GAP = 104;
const MARGIN = 64;
const MAX_NODES_PER_LAYER = 4;

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
}

function stronglyConnectedComponents(index) {
  const names = [...index.jobs.keys()].sort((a, b) => a.localeCompare(b));
  const indices = new Map();
  const lowLinks = new Map();
  const stack = [];
  const stacked = new Set();
  const components = [];
  let nextIndex = 0;

  function visit(name) {
    indices.set(name, nextIndex);
    lowLinks.set(name, nextIndex++);
    stack.push(name);
    stacked.add(name);
    const targets = (index.jobs.get(name)?.calls || []).map(call => call.target).filter(target => index.jobs.has(target)).sort((a, b) => a.localeCompare(b));
    for (const target of targets) {
      if (!indices.has(target)) {
        visit(target);
        lowLinks.set(name, Math.min(lowLinks.get(name), lowLinks.get(target)));
      } else if (stacked.has(target)) {
        lowLinks.set(name, Math.min(lowLinks.get(name), indices.get(target)));
      }
    }
    if (lowLinks.get(name) !== indices.get(name)) return;
    const component = [];
    let member;
    do {
      member = stack.pop();
      stacked.delete(member);
      component.push(member);
    } while (member !== name);
    components.push(component.sort((a, b) => a.localeCompare(b)));
  }

  for (const name of names) if (!indices.has(name)) visit(name);
  return components;
}

function componentRanks(index, components) {
  const componentOf = new Map();
  components.forEach((members, component) => members.forEach(name => componentOf.set(name, component)));
  const outgoing = components.map(() => new Set());
  const indegree = components.map(() => 0);
  for (const job of index.jobs.values()) {
    const source = componentOf.get(job.name);
    for (const call of job.calls) {
      const target = componentOf.get(call.target);
      if (target === undefined || target === source || outgoing[source].has(target)) continue;
      outgoing[source].add(target);
      indegree[target]++;
    }
  }
  const componentName = component => components[component].join('|');
  const queue = indegree.map((value, component) => ({ value, component })).filter(item => item.value === 0).map(item => item.component).sort((a, b) => componentName(a).localeCompare(componentName(b)));
  const ranks = components.map(() => 0);
  while (queue.length) {
    const source = queue.shift();
    for (const target of [...outgoing[source]].sort((a, b) => componentName(a).localeCompare(componentName(b)))) {
      ranks[target] = Math.max(ranks[target], ranks[source] + 1);
      indegree[target]--;
      if (indegree[target] === 0) {
        queue.push(target);
        queue.sort((a, b) => componentName(a).localeCompare(componentName(b)));
      }
    }
  }
  return { componentOf, outgoing, ranks };
}

function packComponentRanks(components, outgoing, ranks) {
  const componentName = component => components[component].join('|');
  const enforceDependencies = () => {
    let changed;
    do {
      changed = false;
      outgoing.forEach((targets, source) => targets.forEach(target => {
        if (ranks[target] <= ranks[source]) { ranks[target] = ranks[source] + 1; changed = true; }
      }));
    } while (changed);
  };
  for (let rank = 0; rank <= Math.max(0, ...ranks); rank++) {
    const members = ranks.map((value, component) => ({ value, component })).filter(item => item.value === rank).map(item => item.component).sort((left, right) => outgoing[right].size - outgoing[left].size || components[right].length - components[left].length || componentName(left).localeCompare(componentName(right)));
    let occupied = 0;
    for (const component of members) {
      const size = components[component].length;
      if (occupied === 0 || occupied + size <= MAX_NODES_PER_LAYER) occupied += size;
      else ranks[component]++;
    }
    enforceDependencies();
  }
}

function orderLayers(index, layers) {
  const predecessors = new Map([...index.jobs.keys()].map(name => [name, []]));
  const successors = new Map([...index.jobs.keys()].map(name => [name, []]));
  for (const job of index.jobs.values()) {
    for (const call of job.calls) if (index.jobs.has(call.target)) {
      successors.get(job.name).push(call.target);
      predecessors.get(call.target).push(job.name);
    }
  }
  const positions = () => new Map(layers.flatMap(layer => layer.map((name, position) => [name, position])));
  const sortByNeighbors = (layer, neighbors, currentPositions) => layer.sort((left, right) => {
    const average = name => {
      const values = neighbors.get(name).map(item => currentPositions.get(item)).filter(value => value !== undefined);
      return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : currentPositions.get(name);
    };
    return average(left) - average(right) || left.localeCompare(right);
  });
  for (let pass = 0; pass < 6; pass++) {
    let current = positions();
    for (let layer = 1; layer < layers.length; layer++) sortByNeighbors(layers[layer], predecessors, current);
    current = positions();
    for (let layer = layers.length - 2; layer >= 0; layer--) sortByNeighbors(layers[layer], successors, current);
  }
}

function layoutJobGraph(index) {
  const components = stronglyConnectedComponents(index);
  const { componentOf, outgoing, ranks } = componentRanks(index, components);
  packComponentRanks(components, outgoing, ranks);
  const maximumRank = Math.max(0, ...ranks);
  const layers = Array.from({ length: maximumRank + 1 }, () => []);
  for (const name of [...index.jobs.keys()].sort((a, b) => a.localeCompare(b))) layers[ranks[componentOf.get(name)]].push(name);
  orderLayers(index, layers);
  const widestLayer = Math.max(1, ...layers.map(layer => layer.length));
  const width = Math.max(760, MARGIN * 2 + widestLayer * NODE_WIDTH + (widestLayer - 1) * NODE_GAP);
  const height = Math.max(420, MARGIN * 2 + layers.length * NODE_HEIGHT + (layers.length - 1) * LAYER_GAP);
  const nodes = new Map();
  layers.forEach((layer, rank) => {
    const layerWidth = layer.length * NODE_WIDTH + Math.max(0, layer.length - 1) * NODE_GAP;
    const start = (width - layerWidth) / 2;
    layer.forEach((name, position) => nodes.set(name, { name, rank, x: start + position * (NODE_WIDTH + NODE_GAP), y: MARGIN + rank * (NODE_HEIGHT + LAYER_GAP), width: NODE_WIDTH, height: NODE_HEIGHT }));
  });
  return { width, height, layers, nodes };
}

function edgePath(source, target, sourceOffset, targetOffset) {
  if (target.y > source.y) {
    const startX = source.x + source.width / 2 + sourceOffset;
    const startY = source.y + source.height;
    const endX = target.x + target.width / 2 + targetOffset;
    const endY = target.y;
    const middleY = startY + (endY - startY) / 2;
    return `M ${startX} ${startY} C ${startX} ${middleY}, ${endX} ${middleY}, ${endX} ${endY}`;
  }
  const startX = source.x + source.width;
  const startY = source.y + source.height / 2 + sourceOffset;
  const endX = target.x + target.width;
  const endY = target.y + target.height / 2 + targetOffset;
  const routeX = Math.max(startX, endX) + 42 + Math.abs(sourceOffset);
  return `M ${startX} ${startY} C ${routeX} ${startY}, ${routeX} ${endY}, ${endX} ${endY}`;
}

function generateJobGraphHtml(index, graph, nonce, sourceLabel = '') {
  const layout = layoutJobGraph(index);
  const cycleEdges = new Set(graph.cycles.flatMap(cycle => cycle.slice(0, -1).map((name, position) => `${name}|${cycle[position + 1]}`)));
  const entries = new Set(graph.entries);
  const unreachable = new Set(graph.unreachable);
  const cycleNodes = new Set(graph.cycles.flatMap(cycle => cycle));
  const edgeRecords = [];
  for (const job of [...index.jobs.values()].sort((left, right) => left.name.localeCompare(right.name))) {
    const validCalls = job.calls.filter(call => layout.nodes.has(call.target)).sort((left, right) => left.target.localeCompare(right.target) || left.line - right.line);
    validCalls.forEach(call => edgeRecords.push({ sourceName: job.name, targetName: call.target, call, cycle: cycleEdges.has(`${job.name}|${call.target}`), sourceOffset: 0, targetOffset: 0 }));
  }
  const portOffset = (position, count) => (position - (count - 1) / 2) * Math.min(12, 72 / Math.max(1, count - 1));
  for (const name of layout.nodes.keys()) {
    const outgoing = edgeRecords.filter(edge => edge.sourceName === name).sort((left, right) => layout.nodes.get(left.targetName).x - layout.nodes.get(right.targetName).x || left.call.line - right.call.line);
    outgoing.forEach((edge, position) => { edge.sourceOffset = portOffset(position, outgoing.length); });
    const incoming = edgeRecords.filter(edge => edge.targetName === name).sort((left, right) => layout.nodes.get(left.sourceName).x - layout.nodes.get(right.sourceName).x || left.call.line - right.call.line);
    incoming.forEach((edge, position) => { edge.targetOffset = portOffset(position, incoming.length); });
  }
  const edges = edgeRecords.map(edge => {
    const source = layout.nodes.get(edge.sourceName);
    const target = layout.nodes.get(edge.targetName);
    return `<path d="${edgePath(source, target, edge.sourceOffset, edge.targetOffset)}" class="edge ${edge.call.kind.toLowerCase()}${edge.cycle ? ' cycle' : ''}" data-source="${escapeHtml(edge.sourceName)}" data-target="${escapeHtml(edge.targetName)}" marker-end="url(#arrow-${edge.cycle ? 'cycle' : edge.call.kind.toLowerCase()})"><title>${escapeHtml(`${edge.call.kind} ${edge.sourceName} → ${edge.targetName} · Zeile ${edge.call.line + 1}`)}</title></path>`;
  });
  const nodes = [...layout.nodes.values()].map(node => {
    const job = index.jobs.get(node.name);
    const classes = ['node', entries.has(node.name) ? 'entry' : '', unreachable.has(node.name) ? 'unreachable' : '', cycleNodes.has(node.name) ? 'cycle-node' : ''].filter(Boolean).join(' ');
    const callers = graph.callers.get(node.name)?.length || 0;
    return `<g class="${classes}" data-name="${escapeHtml(node.name)}" transform="translate(${node.x} ${node.y})" tabindex="0" role="button"><title>${escapeHtml(`${node.name}\n${callers} Aufrufer · ${job.calls.length} Aufrufe\n${job.path}`)}</title><rect width="${node.width}" height="${node.height}" rx="9"/><text x="${node.width / 2}" y="25" class="name">${escapeHtml(node.name)}</text><text x="${node.width / 2}" y="46" class="counts">${callers} Aufrufer · ${job.calls.length} Aufrufe</text></g>`;
  }).join('');
  const missing = index.missingJobs.length;
  const stats = `${index.jobs.size} Jobs · ${edges.length} Kanten · ${graph.cycles.length} Zyklen${missing ? ` · ${missing} fehlende Ziele` : ''}`;
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'"><meta name="viewport" content="width=device-width,initial-scale=1"><title>INFORM Job-Abhängigkeitsgraph</title><style>
:root{color-scheme:light dark}*{box-sizing:border-box}body{height:100vh;display:flex;flex-direction:column;margin:0;color:var(--vscode-foreground);background:var(--vscode-editor-background);font-family:var(--vscode-font-family);font-size:13px;overflow:hidden}.header{position:relative;z-index:5;flex:none;padding:14px 18px 12px;border-bottom:1px solid var(--vscode-panel-border);background:var(--vscode-sideBar-background)}.headline{display:flex;gap:16px;align-items:flex-start;justify-content:space-between;flex-wrap:wrap}.headline h1{font-size:18px;margin:0 0 5px}.meta{color:var(--vscode-descriptionForeground);line-height:1.5;overflow-wrap:anywhere}.tools{display:flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:flex-end;margin-left:auto}.tools input{width:210px;padding:6px 9px;color:var(--vscode-input-foreground);background:var(--vscode-input-background);border:1px solid var(--vscode-input-border);outline:none}.tools input:focus{border-color:var(--vscode-focusBorder)}button{min-width:30px;padding:5px 9px;color:var(--vscode-button-foreground);background:var(--vscode-button-background);border:0;border-radius:3px;cursor:pointer}button:hover{background:var(--vscode-button-hoverBackground)}#zoom-label{min-width:44px;text-align:center;color:var(--vscode-descriptionForeground)}.legend{display:flex;gap:9px 16px;align-items:center;flex-wrap:wrap;margin-top:9px;color:var(--vscode-descriptionForeground);font-size:12px}.swatch{display:inline-block;width:22px;height:0;margin-right:5px;vertical-align:middle;border-top:2px solid var(--vscode-charts-blue)}.swatch.jump{border-color:var(--vscode-charts-orange);border-top-style:dashed}.swatch.cycle{border-color:var(--vscode-errorForeground);border-top-width:3px}.entry-mark{display:inline-block;width:10px;height:10px;margin-right:5px;border:2px solid var(--vscode-charts-green);border-radius:3px;vertical-align:-1px}#viewport{flex:1;min-height:0;overflow:auto;cursor:grab;background:radial-gradient(circle at 1px 1px,var(--vscode-panel-border) 1px,transparent 0);background-size:24px 24px}#viewport.dragging{cursor:grabbing;user-select:none}svg{display:block;margin:auto;overflow:visible}.edge{fill:none;stroke:var(--vscode-charts-blue);stroke-width:1.6;opacity:.62;transition:opacity .14s,stroke-width .14s}.edge.jump{stroke:var(--vscode-charts-orange);stroke-dasharray:7 4}.edge.cycle{stroke:var(--vscode-errorForeground);stroke-width:2.6;stroke-dasharray:none}.node{cursor:pointer;outline:none;transition:opacity .14s}.node rect{fill:var(--vscode-editorWidget-background);stroke:var(--vscode-focusBorder);stroke-width:1.4;filter:drop-shadow(0 2px 3px rgba(0,0,0,.22));transition:stroke-width .14s,filter .14s}.node.entry rect{stroke:var(--vscode-charts-green);stroke-width:2.2}.node.unreachable rect{stroke:var(--vscode-disabledForeground);stroke-dasharray:5 3}.node.cycle-node rect{stroke:var(--vscode-errorForeground)}.node:hover rect,.node:focus rect,.node.match rect{stroke-width:3;filter:drop-shadow(0 3px 7px rgba(0,0,0,.38))}.node text{text-anchor:middle;pointer-events:none}.node .name{fill:var(--vscode-foreground);font-size:11.5px;font-weight:600}.node .counts{fill:var(--vscode-descriptionForeground);font-size:10px}.has-focus .node:not(.related),.has-focus .edge:not(.related),.searching .node:not(.match){opacity:.1}.has-focus .edge.related{opacity:1;stroke-width:3}.searching .edge{opacity:.08}
</style></head><body><header class="header"><div class="headline"><div><h1>INFORM Job-Abhängigkeitsgraph</h1><div class="meta">${sourceLabel ? `Quellordner: ${escapeHtml(sourceLabel)}<br>` : ''}${escapeHtml(stats)}</div></div><div class="tools"><input id="search" type="search" placeholder="Job suchen…" aria-label="Job suchen"><button id="zoom-out" title="Verkleinern">−</button><span id="zoom-label">100 %</span><button id="zoom-in" title="Vergrößern">+</button><button id="reset" title="Ansicht zurücksetzen">Zurücksetzen</button></div></div><div class="legend"><span><i class="swatch"></i>CALL</span><span><i class="swatch jump"></i>JUMP</span><span><i class="swatch cycle"></i>Zyklus</span><span><i class="entry-mark"></i>Einstieg</span><span>Job überfahren: Pfad hervorheben · Job anklicken: öffnen</span></div></header><main id="viewport"><svg id="graph" width="${layout.width}" height="${layout.height}" viewBox="0 0 ${layout.width} ${layout.height}" role="img" aria-label="INFORM Job-Abhängigkeitsgraph"><defs><marker id="arrow-call" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="var(--vscode-charts-blue)"/></marker><marker id="arrow-jump" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="var(--vscode-charts-orange)"/></marker><marker id="arrow-cycle" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="var(--vscode-errorForeground)"/></marker></defs><g class="edges">${edges.join('')}</g><g class="nodes">${nodes}</g></svg></main><script nonce="${nonce}">
const vscode=acquireVsCodeApi(),graph=document.getElementById('graph'),viewport=document.getElementById('viewport'),nodeElements=[...document.querySelectorAll('.node')],edgeElements=[...document.querySelectorAll('.edge')];let scale=1,drag;
function setScale(value){scale=Math.max(.45,Math.min(2,value));graph.style.width=(${layout.width}*scale)+'px';graph.style.height=(${layout.height}*scale)+'px';document.getElementById('zoom-label').textContent=Math.round(scale*100)+' %'}
function clearFocus(){graph.classList.remove('has-focus');nodeElements.forEach(node=>node.classList.remove('related'));edgeElements.forEach(edge=>edge.classList.remove('related'))}
function focusNode(node){clearFocus();const name=node.dataset.name,related=new Set([name]);edgeElements.forEach(edge=>{if(edge.dataset.source===name||edge.dataset.target===name){edge.classList.add('related');related.add(edge.dataset.source);related.add(edge.dataset.target)}});nodeElements.forEach(item=>item.classList.toggle('related',related.has(item.dataset.name)));graph.classList.add('has-focus')}
nodeElements.forEach(node=>{node.addEventListener('mouseenter',()=>focusNode(node));node.addEventListener('mouseleave',clearFocus);node.addEventListener('focus',()=>focusNode(node));node.addEventListener('blur',clearFocus);node.addEventListener('click',()=>vscode.postMessage({name:node.dataset.name}));node.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();vscode.postMessage({name:node.dataset.name})}})});
document.getElementById('search').addEventListener('input',event=>{const query=event.target.value.trim().toLocaleUpperCase();graph.classList.toggle('searching',Boolean(query));nodeElements.forEach(node=>node.classList.toggle('match',Boolean(query)&&node.dataset.name.toLocaleUpperCase().includes(query)))});
document.getElementById('zoom-in').addEventListener('click',()=>setScale(scale+.15));document.getElementById('zoom-out').addEventListener('click',()=>setScale(scale-.15));document.getElementById('reset').addEventListener('click',()=>{setScale(1);viewport.scrollTo({left:0,top:0,behavior:'smooth'});const search=document.getElementById('search');search.value='';search.dispatchEvent(new Event('input'))});
viewport.addEventListener('pointerdown',event=>{if(event.target.closest('.node'))return;drag={x:event.clientX,y:event.clientY,left:viewport.scrollLeft,top:viewport.scrollTop};viewport.classList.add('dragging');viewport.setPointerCapture(event.pointerId)});viewport.addEventListener('pointermove',event=>{if(!drag)return;viewport.scrollLeft=drag.left-(event.clientX-drag.x);viewport.scrollTop=drag.top-(event.clientY-drag.y)});viewport.addEventListener('pointerup',()=>{drag=undefined;viewport.classList.remove('dragging')});viewport.addEventListener('pointercancel',()=>{drag=undefined;viewport.classList.remove('dragging')});
requestAnimationFrame(()=>setScale(Math.max(.72,Math.min(1,(viewport.clientWidth-24)/${layout.width}))));
</script></body></html>`;
}

module.exports = { generateJobGraphHtml, layoutJobGraph };
