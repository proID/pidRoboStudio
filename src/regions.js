'use strict';
const crypto = require('node:crypto');
const digest = text => crypto.createHash('sha256').update(text).digest('hex');
const linesOf = text => text.split(/\r?\n/);
const normalized = text => linesOf(text).join('\n');
const sidecar = file => `${file}.regions.json`;
function validate(data) {
  if (!data || data.version !== 1 || typeof data.hash !== 'string' || !/^[a-f0-9]{64}$/.test(data.hash) || !Array.isArray(data.regions) || data.regions.length > 2000) throw new Error('Ungültige Regionsdatei.');
  const ids = new Set();
  for (const r of data.regions) {
    if (!r || typeof r.id !== 'string' || ids.has(r.id) || typeof r.name !== 'string' || !r.name.trim() || r.name.length > 100 || !Number.isInteger(r.start) || r.start < 0 || !Number.isInteger(r.end) || r.end <= r.start || typeof r.anchor !== 'string' || typeof r.before !== 'string' || typeof r.after !== 'string' || typeof r.stale !== 'boolean') throw new Error('Ungültige Region.');
    ids.add(r.id);
  }
  return data;
}
function anchor(region, text) {
  const lines = linesOf(text);
  return { ...region, anchor: lines.slice(region.start, region.end + 1).join('\n'), before: lines.slice(Math.max(0, region.start - 2), region.start).join('\n'), after: lines.slice(region.end + 1, region.end + 3).join('\n') };
}
function resolve(data, text) {
  const lines = linesOf(text), same = data.hash === digest(normalized(text));
  return data.regions.map(region => {
    if (region.stale) return { ...region };
    if (same && region.end < lines.length) return { ...region };
    const block = linesOf(region.anchor), candidates = [];
    for (let start = 0; start + block.length <= lines.length; start++) {
      if (block.every((line, i) => line === lines[start + i])) candidates.push(start);
    }
    let matches = candidates;
    if (matches.length > 1) matches = matches.filter(start => lines.slice(Math.max(0, start - 2), start).join('\n') === region.before && lines.slice(start + block.length, start + block.length + 2).join('\n') === region.after);
    return matches.length === 1 ? { ...region, start: matches[0], end: matches[0] + block.length - 1 } : { ...region, stale: true };
  });
}
function conflicts(a, b) {
  if (a.end < b.start || b.end < a.start) return false;
  if (a.start === b.start) return true;
  return !((a.start < b.start && a.end >= b.end) || (b.start < a.start && b.end >= a.end));
}
// Save participants may replace the entire document for a one-line header edit.
function effectiveChanges(before, after, changes) {
  if (changes.length !== 1 || changes[0].rangeOffset !== 0 || changes[0].rangeLength !== before.length) return changes;
  let start = 0, oldEnd = before.length, newEnd = after.length;
  while (start < oldEnd && start < newEnd && before[start] === after[start]) start++;
  while (oldEnd > start && newEnd > start && before[oldEnd-1] === after[newEnd-1]) { oldEnd--; newEnd--; }
  const position = offset => { const lines = before.slice(0,offset).split('\n'); return {line:lines.length-1,character:lines.at(-1).length}; };
  return [{rangeOffset:start,rangeLength:oldEnd-start,range:{start:position(start),end:position(oldEnd)},text:after.slice(start,newEnd)}];
}
function track(regions, changes, text) {
  const result = regions.map(r => ({ ...r }));
  for (const change of [...changes].sort((a, b) => b.rangeOffset - a.rangeOffset)) {
    const { start, end } = change.range, delta = linesOf(change.text).length - 1 - (end.line - start.line);
    for (const r of result) {
      if (r.stale) continue;
      const previous = { start: r.start, end: r.end };
      // Replacing across either boundary loses the identity of the region.
      if ((start.line < r.start && end.line >= r.start && !(end.line === r.start && end.character === 0)) || (start.line <= r.end && end.line > r.end) || (start.line === r.start && start.character === 0 && end.line >= r.end && change.rangeLength > 0)) { r.stale = true; continue; }
      if (end.line < r.start || (end.line === r.start && end.character === 0)) { r.start += delta; r.end += delta; }
      else if (start.line <= r.end) r.end += delta;
      if (r.end <= r.start || r.start < 0) Object.assign(r, previous, { stale: true });
    }
  }
  return result.map(r => r.stale ? r : anchor(r, text));
}
function serialize(regions, text) {
  return { version: 1, hash: digest(normalized(text)), regions: regions.map(r => r.stale ? r : anchor(r, text)) };
}
function mergedRanges(automatic, regions) {
  const custom = [];
  for (const r of regions.filter(r => !r.stale).sort((a,b) => a.start-b.start || b.end-a.end)) if (!custom.some(other => conflicts(r, other))) custom.push(r);
  return [...custom.map(r => ({ ...r, custom: true })), ...automatic.filter(r => !custom.some(other => conflicts(r, other)))].sort((a,b) => a.start-b.start || b.end-a.end);
}
module.exports = { effectiveChanges, digest, normalized, sidecar, validate, anchor, resolve, conflicts, track, serialize, mergedRanges };
