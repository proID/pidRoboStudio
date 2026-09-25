'use strict';
const { parentPort, workerData } = require('node:worker_threads');
(async () => {
  const occt = await require('./vendor/occt/occt-import-js.js')();
  const result = occt.ReadStepFile(new Uint8Array(workerData), { linearUnit: 'meter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.001, angularDeflection: 0.5 });
  if (!result.success || !result.meshes?.length) throw new Error('STEP enthält keine darstellbaren Körper.');
  const meshes = result.meshes.map(mesh => ({ name: mesh.name, color: mesh.color, positions: mesh.attributes.position.array, normals: mesh.attributes.normal?.array, indices: mesh.index.array }));
  parentPort.postMessage({ meshes });
})().catch(error => parentPort.postMessage({ error: error.message }));
