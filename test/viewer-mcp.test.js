'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { createViewerBridge } = require('../src/viewer-bridge');
const { validateCall } = require('../src/mcp-contract');

test('3D tools reject non-finite numbers, malformed points and ambiguous poses', () => {
  for (const [name, args] of [
    ['viewer_camera', { action: 'set', position: [0, 0, 0], target: [0, 0, 0] }],
    ['viewer_camera', { action: 'preset' }],
    ['viewer_pose', { mode: 'ik', pose: [0, 0, 0, 0, 0, 0] }],
    ['viewer_pose', { mode: 'joints', joints: { j1: Infinity } }],
    ['viewer_pose', { mode: 'joints', joints: { j1: 0 }, positionKey: 'P0' }],
    ['viewer_targets', { frame: 'robot', points: [{ xyz: [1, 2] }] }],
    ['viewer_targets', { frame: 'guessed', points: [] }],
    ['viewer_capture', { maxSize: 2048.5 }],
    ['viewer_visibility', { kind: 'robot', visible: true }],
    ['viewer_visibility', { kind: 'tcp', visible: 'false' }],
    ['viewer_scene', { host: '192.0.2.1' }]
  ]) assert.throws(() => validateCall(name, { deviceId: 'r', ...args }), name);
  validateCall('viewer_pose', { deviceId: 'r', mode: 'joints', joints: { joint1: .5 } });
  validateCall('viewer_targets', { deviceId: 'r', frame: 'scene', points: [] });
});

test('viewer replies are bound to request, project, selection and visible view epoch', async () => {
  let scope = { root: 'project', deviceId: 'r', epoch: 1, visible: true }, sent;
  const bridge = createViewerBridge({ scope: () => scope, post: m => { sent = m; return true; } });
  const first = bridge.request('viewer_scene', { deviceId: 'r' });
  bridge.receive({ ...sent, requestId: 'wrong', result: 'ignored' });
  bridge.receive({ ...sent, result: { camera: 'current' } }); assert.deepEqual(await first, { camera: 'current' });
  for (const change of [{ root: 'other' }, { deviceId: 'other' }, { epoch: 2 }, { visible: false }]) {
    scope = { root: 'project', deviceId: 'r', epoch: 1, visible: true };
    const pending = bridge.request('viewer_scene', { deviceId: 'r' }), reply = sent;
    scope = { ...scope, ...change }; bridge.receive({ ...reply, result: {} });
    await assert.rejects(pending, /aktuellen Ansicht/);
  }
  await assert.rejects(bridge.request('viewer_scene', { deviceId: 'r' }), /sichtbar öffnen/);
});

test('viewer cancellation and timeouts invalidate late responses', async () => {
  let sent;
  const bridge = createViewerBridge({ scope: () => ({ root: 'p', deviceId: 'r', epoch: 1, visible: true }), post: m => { sent = m; return true; }, timeoutMs: 20 });
  const controller = new AbortController(), pending = bridge.request('viewer_scene', { deviceId: 'r' }, controller.signal), reply = sent;
  controller.abort(); await assert.rejects(pending, /abgebrochen/); assert.equal(sent.type, 'viewerCancel');
  bridge.receive({ ...reply, result: {} });
  await assert.rejects(bridge.request('viewer_scene', { deviceId: 'r' }), /Zeitüberschreitung/);
  const stopped = bridge.request('viewer_scene', { deviceId: 'r' }); bridge.cancel(); await assert.rejects(stopped, /abgebrochen/);
});

test('offline joint and IK requests preserve pose on rejection and respect model limits', async () => {
  const fs = require('node:fs'), path = require('node:path');
  const { parseUrdf } = require('../src/robot-model');
  const { offlinePose } = await import('../frontend/viewer-mcp.mjs');
  const model = { ...parseUrdf(fs.readFileSync(path.join(__dirname, '../resources/demo/robot.urdf'), 'utf8')), id: 'demo' };
  const joint = model.joints.find(j => j.type !== 'fixed' && !j.mimic), current = { [joint.name]: 0 };
  const next = offlinePose(model, current, { mode: 'joints', joints: { [joint.name]: .1 } });
  assert.equal(next[joint.name], .1); assert.equal(current[joint.name], 0);
  assert.throws(() => offlinePose(model, current, { mode: 'joints', joints: { [joint.name]: 1000 } }), /Gelenkgrenze/);
  assert.throws(() => offlinePose(model, current, { mode: 'joints', joints: { nonexistent: 0 } }), /Gelenkachse/);
  assert.throws(() => offlinePose(model, current, { mode: 'ik', link: model.links.at(-1), pose: [1e7, 1e7, 1e7, 0, 0, 0] }), /nicht erreichbar/);
  assert.throws(() => offlinePose(model, current, { mode: 'position', positionKey: 'var:P0' }, undefined, [{ key: 'var:P0', reason: 'Pulszuordnung fehlt.' }]), /Pulszuordnung/);
  assert.deepEqual(current, { [joint.name]: 0 });
});
