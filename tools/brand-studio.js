'use strict';
const fs = require('node:fs');
const path = require('node:path');

function brandStudio(destination, repository = path.resolve(__dirname, '..')) {
  const app = path.join(destination, 'resources/app');
  const manifestPath = path.join(app, 'package.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8').replace(/^\uFEFF/, ''));
  const entry = './pidrobostudio-main.mjs';
  // The base archive is pinned. Refuse an unverified upstream startup layout.
  if (manifest.main !== './out/main.js' && manifest.main !== entry) {
    throw new Error(`Unsupported desktop entry point: ${manifest.main}`);
  }
  const copies = [
    ['native/launcher/bin/win32-x64/pidRoboStudio.ico', 'resources/win32/pidRoboStudio.ico'],
    ['resources/windows-branding.cjs', 'pidrobostudio-branding.cjs'],
    ['resources/studio-main.mjs', 'pidrobostudio-main.mjs']
  ];
  // Resolve/read every input before updating an existing distribution.
  const contents = copies.map(([source, target]) => [path.join(app, target), fs.readFileSync(path.join(repository, source))]);
  for (const [target, bytes] of contents) fs.writeFileSync(target, bytes);
  // Publish the new entry last. Executable bytes, upstream startup code and notices stay intact.
  fs.writeFileSync(manifestPath, JSON.stringify({ ...manifest, main: entry }, null, 2) + '\n');
}

if (require.main === module) {
  if (!process.argv[2]) throw new Error('Usage: node tools/brand-studio.js <portable-app-directory>');
  brandStudio(path.resolve(process.argv[2]));
  console.log('PID window and taskbar branding ready.');
}
module.exports = { brandStudio };
