'use strict';
(function (root) {
  // HSES coordinate types and units: Yaskawa "Read Position Data" and
  // "Calculating Position Variable Data" (knowledge.motoman.com).
  function positionDisplay(value, kind = 'P') {
    if (!['P', 'BP', 'EX'].includes(kind) || !value || !Array.isArray(value.axes)) return;
    const frames = { 16: 'Basis', 17: 'Roboter', 18: 'User', 19: 'Tool' };
    const cartesian = Object.hasOwn(frames, value.type) && kind !== 'EX';
    const pulse = value.type === 0;
    const axisNames = cartesian ? ['X', 'Y', 'Z', 'Rx', 'Ry', 'Rz'] : pulse && kind === 'P' ? ['S', 'L', 'U', 'R', 'B', 'T'] : [];
    const axes = value.axes.map((raw, index) => {
      const converted = cartesian && index < 6;
      const digits = converted ? (index < 3 ? 3 : 4) : 0;
      const unit = converted ? (index < 3 ? 'mm' : '°') : pulse ? 'Pulse' : 'Rohwert';
      const number = converted ? raw / (index < 3 ? 1000 : 10000) : raw;
      return { label: axisNames[index] || 'Achse ' + (index + 1), unit, raw,
        text: typeof raw === 'number' && Number.isFinite(raw) ? number.toLocaleString('de-DE', { useGrouping: false, minimumFractionDigits: digits, maximumFractionDigits: digits }) : '—' };
    });
    const metadata = [['Tool', value.tool], ['User', value.user], ['Konfig.', value.figure], ['Erweitert', value.extended]].filter(([, field]) => field !== undefined);
    return { title: cartesian ? frames[value.type] : pulse ? 'Pulsposition' : 'Typ ' + String(value.type ?? '?'), axes, metadata };
  }
  if (typeof module === 'object' && module.exports) module.exports = { positionDisplay };
  else root.pidPositionValues = { positionDisplay };
})(typeof window === 'object' ? window : globalThis);
