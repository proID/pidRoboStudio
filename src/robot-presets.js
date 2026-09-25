'use strict';
const path = require('node:path');
const { importModel } = require('./robot-model');
const PRESETS = [
  { id: 'hc20', label: 'Yaskawa HC20 / HC20DT / HC20XP', description: 'ROS-Industrial · HC20-Meshes und Gelenkgrenzen' },
  { id: 'hc20dtp', label: 'Yaskawa HC20DTP', description: 'DTP-Handgelenk und eigener S-Achsbereich' }
];
async function importPreset(id, extensionRoot, deviceRoot) {
  if (!PRESETS.some(p => p.id === id)) throw new Error('Unbekanntes Robotermodell.');
  const root = path.join(extensionRoot, 'resources', 'models');
  return importModel(path.join(root, 'motoman_hc20_support', 'urdf', `${id}.urdf`), root, deviceRoot);
}
module.exports = { PRESETS, importPreset };
