import * as THREE from 'three';
import { forward, inverse } from './kinematics.mjs';
import { jointStep, projectPosition } from './model-jog.mjs';
import { validateCall } from '../src/mcp-contract.js';

export function offlinePose(model, current, args, geometry, positions) {
  if (!model.id) throw new Error('Robotermodell fehlt.');
  if (args.mode === 'joints') {
    let next = { ...current };
    for (const [name, value] of Object.entries(args.joints)) next = jointStep(model, next, name, value - (next[name] ?? 0));
    return next;
  }
  if (args.mode === 'position') return projectPosition(model, current, geometry, positions?.find(p => p.key === args.positionKey));
  if (!model.links.includes(args.link)) throw new Error('Unbekannter URDF-Link.');
  const solved = inverse(model, args.link, args.pose.map((n, i) => i < 3 ? n / 1000 : THREE.MathUtils.degToRad(n)), current);
  if (!solved.converged) throw new Error('IK-Ziel nicht erreichbar; Modellpose unverändert.');
  return solved.values;
}

export function transformState(object) {
  object.updateWorldMatrix(true, false);
  return { position: object.position.toArray().map(n => n * 1000), rotation: [object.rotation.x, object.rotation.y, object.rotation.z].map(THREE.MathUtils.radToDeg), scale: object.scale.toArray(), visible: object.visible, worldMatrix: object.matrixWorld.toArray() };
}

export function createViewerCommands(api) {
  const { camera, orbit, scene, robotWorld, renderer } = api;
  const targetRoot = new THREE.Group(); targetRoot.name = 'mcp-targets'; scene.add(targetRoot);
  let targets = { frame: 'scene', points: [], connect: false };
  function clearTargets() {
    targetRoot.traverse(n => { n.geometry?.dispose(); for (const m of Array.isArray(n.material) ? n.material : n.material ? [n.material] : []) { m.map?.dispose(); m.dispose(); } });
    targetRoot.clear();
  }
  function cameraState() {
    return { position: camera.position.toArray().map(n => n * 1000), target: orbit.target.toArray().map(n => n * 1000), up: camera.up.toArray(), zoom: camera.zoom, units: 'mm', frame: 'scene' };
  }
  function settleCamera() {
    const damping = orbit.enableDamping; orbit.enableDamping = false; orbit.update(); orbit.enableDamping = damping;
  }
  function snapshot() {
    const result = api.snapshot();
    return { ...result, camera: cameraState(), targets: structuredClone(targets), units: { position: 'mm', rotation: 'degrees (ZYX)', joints: 'rad / m', worldMatrix: 'column-major, translations in m' }, at: new Date().toISOString(), localOnly: true };
  }
  function execute(name, args) {
    validateCall(name, args);
    if (name === 'viewer_scene') return snapshot();
    if (name === 'viewer_camera') {
      settleCamera();
      if (args.action === 'fit') api.fit();
      else if (args.action === 'set') {
        camera.position.fromArray(args.position.map(n => n / 1000)); orbit.target.fromArray(args.target.map(n => n / 1000)); camera.up.set(0, 0, 1);
        if (new THREE.Vector3().subVectors(camera.position, orbit.target).normalize().dot(camera.up) ** 2 > .999999) camera.up.set(0, 1, 0);
      } else {
        api.fit();
        const direction = { top: [0, 0, 1], bottom: [0, 0, -1], front: [0, -1, 0], back: [0, 1, 0], left: [-1, 0, 0], right: [1, 0, 0], isometric: [1, -1.4, .9] }[args.preset];
        const distance = Math.max(camera.position.distanceTo(orbit.target), .1);
        camera.up.set(...(['top', 'bottom'].includes(args.preset) ? [0, 1, 0] : [0, 0, 1]));
        camera.position.copy(orbit.target).add(new THREE.Vector3(...direction).normalize().multiplyScalar(distance));
      }
      if (args.zoom !== undefined) camera.zoom = args.zoom;
      camera.updateProjectionMatrix(); settleCamera(); return { camera: cameraState(), localOnly: true };
    }
    if (name === 'viewer_pose') {
      const next = offlinePose(api.model, api.values(), args, api.geometry(), api.positions());
      api.setPose(next); return snapshot();
    }
    if (name === 'viewer_visibility') { api.visibility(args); return snapshot(); }
    if (name === 'viewer_targets') {
      if (args.frame === 'robot' && !api.model.id) throw new Error('URDF-Basis fehlt.');
      clearTargets(); (args.frame === 'robot' ? robotWorld : scene).add(targetRoot);
      targets = { frame: args.frame, points: structuredClone(args.points), connect: args.connect === true };
      const points = args.points.map(p => new THREE.Vector3(...p.xyz.map(n => n / 1000)));
      if (points.length) {
        targetRoot.add(new THREE.Points(new THREE.BufferGeometry().setFromPoints(points), new THREE.PointsMaterial({ color: 0xffc14f, size: 9, sizeAttenuation: false })));
        if (targets.connect && points.length > 1) targetRoot.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color: 0x63deff })));
        args.points.forEach((point, i) => {
          if (!point.label) return;
          const canvas = document.createElement('canvas'); canvas.width = 320; canvas.height = 48;
          const ctx = canvas.getContext('2d'); ctx.fillStyle = '#111b25'; ctx.fillRect(0, 0, 320, 48); ctx.fillStyle = '#fff'; ctx.font = '24px sans-serif'; ctx.fillText(point.label, 8, 33, 304);
          const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas), depthTest: false }));
          sprite.position.copy(points[i]).add(new THREE.Vector3(0, 0, .045)); sprite.scale.set(.32, .048, 1); targetRoot.add(sprite);
        });
      }
      return { targets: structuredClone(targets), localOnly: true, note: 'Statische Zielpunkte; keine Bahninterpolation.' };
    }
    if (name === 'viewer_capture') {
      if (renderer.getContext().isContextLost()) throw new Error('WebGL-Kontext nicht verfügbar.');
      const source = renderer.domElement, maxSize = args.maxSize || 1280, ratio = Math.min(1, maxSize / Math.max(source.width, source.height));
      if (!source.width || !source.height) throw new Error('3D-Ansicht hat keine sichtbare Größe.');
      renderer.render(scene, camera);
      const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(source.width * ratio)); canvas.height = Math.max(1, Math.round(source.height * ratio));
      canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL('image/png').split(',')[1];
      if (!data || data.length > 6 * 1024 * 1024) throw new Error('Bild zu groß; maxSize verkleinern.');
      return { image: { mimeType: 'image/png', data }, width: canvas.width, height: canvas.height, scene: snapshot() };
    }
    throw new Error('Unbekannte 3D-Funktion.');
  }
  return { execute, bounds: () => new THREE.Box3().setFromObject(targetRoot), dispose() { clearTargets(); targetRoot.removeFromParent(); } };
}
