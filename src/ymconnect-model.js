'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { parseUrdf } = require('./robot-model');
const fingerprints = new Map();
const fingerprint = model => JSON.stringify({ root: model.root, links: model.links, joints: model.joints });
async function angleJoints(model, sample, axisNames, axisCount, extensionRoot) {
  if (!model) throw new Error('Kein URDF-Modell geladen. Gelenkwinkel sind verfügbar.');
  const controller = sample.model.toUpperCase();
  // The short identifier is what this HC20DTP reports over its system-info interface.
  const variant = /(?:^|[^A-Z0-9])HC20DTP(?:[^A-Z0-9]|$)|^1-06VXCP20-B0(?:\*|\(|$)/.test(controller) ? 'hc20dtp'
    : /(?:^|[^A-Z0-9])HC20(?:DT|XP)?(?:[^A-Z0-9]|$)/.test(controller) ? 'hc20' : undefined;
  if (!variant) throw new Error(`Keine geprüfte URDF-Winkelzuordnung für Robotertyp ${sample.model || 'unbekannt'}.`);
  const file = path.join(extensionRoot, 'resources', 'models', 'motoman_hc20_support', 'urdf', variant + '.urdf');
  if (!fingerprints.has(file)) fingerprints.set(file, fingerprint(parseUrdf(await fs.readFile(file, 'utf8'))));
  if (fingerprint(model) !== fingerprints.get(file)) throw new Error(`URDF passt nicht zur geprüften ${variant.toUpperCase()}-Kinematik. Passendes HC20-Modell wählen oder Pulszuordnung prüfen.`);
  if (axisCount !== 6 || !Array.isArray(axisNames) || axisNames.slice(0, 6).join(',') !== 'S,L,U,R,B,T') throw new Error('Achsen passen nicht zur geprüften S/L/U/R/B/T-Zuordnung.');
  const joints = {};
  for (const [i, axis] of ['s', 'l', 'u', 'r', 'b', 't'].entries()) {
    const name = `joint_${i + 1}_${axis}`, joint = model.joints.find(j => j.name === name), rad = sample.degrees[i] * Math.PI / 180;
    if (!Number.isFinite(rad) || rad < joint.lower - 1e-6 || rad > joint.upper + 1e-6) throw new Error(`${name}: Livewinkel außerhalb der URDF-Grenzen.`);
    joints[name] = rad;
  }
  return joints;
}
module.exports = { angleJoints };
