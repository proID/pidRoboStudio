'use strict';

// HSES Cartesian axes: XYZ in micrometres, Rx/Ry/Rz in 0.0001 degrees.
// Figure bits (front, upper-arm, flip, R/T/S turns) must be reordered for
// RCONF (flip, upper-arm, front, R/T/S turns). Extended configurations and
// extra axes must not be silently replaced with zeroes.
function onlinePositionSource(key, sample, group = '///GROUP1 RB1') {
  if (!/^P\d{1,5}$/.test(key) || sample?.quality !== 'good') return undefined;
  const value = sample.value;
  if (!value || !Number.isInteger(value.tool) || value.tool < 0 || value.tool > 63 ||
      !Array.isArray(value.axes) || value.axes.length < 6 || value.axes.length > 8 ||
      !value.axes.every(Number.isSafeInteger) || value.axes.slice(6).some(axis => axis !== 0)) return undefined;
  const frames = { 0: 'PULSE', 16: 'BASE', 17: 'ROBOT', 18: 'USER', 19: 'TOOL' };
  const frame = frames[value.type];
  if (!frame || (frame === 'USER' && (!Number.isInteger(value.user) || value.user < 1 || value.user > 63))) return undefined;
  if (frame !== 'PULSE' && (!Number.isInteger(value.figure) || value.figure < 0 || value.figure > 63 || value.extended !== 0)) return undefined;
  const headers = frame === 'USER' ? ['///USER ' + value.user] : [];
  headers.push('///TOOL ' + value.tool, '///POSTYPE ' + frame, frame === 'PULSE' ? '///PULSE' : '///RECTAN');
  if (frame !== 'PULSE') headers.push('///RCONF ' + [...[2, 1, 0, 3, 4, 5].map(bit => (value.figure >> bit) & 1), ...Array(18).fill(0)].join(','));
  const axes = value.axes.slice(0, 6).map((axis, index) => frame === 'PULSE' ? String(axis) :
    (axis / (index < 3 ? 1000 : 10000)).toFixed(index < 3 ? 3 : 4));
  const id = 'P' + String(Number(key.slice(1))).padStart(5, '0');
  return ['/JOB', '//NAME ONLINE_POSITION', '//POS', '///NPOS 0,0,0,1,0,0', ...headers,
    id + '=' + axes.join(','), '//INST', group, 'NOP', 'END', ''].join('\r\n');
}

module.exports = { onlinePositionSource };
