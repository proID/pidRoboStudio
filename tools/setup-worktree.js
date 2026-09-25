'use strict';
// Run from any checkout; dependencies and generated outputs belong to that checkout.
const path = require('node:path');
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} failed (${result.status})`);
}
function npm(args) {
  if (process.platform === 'win32') run('cmd.exe', ['/d', '/s', '/c', `npm ${args.join(' ')}`]);
  else run('npm', args);
}
npm(['ci']);
npm(['run', 'build:assets']);
if (process.platform === 'win32' && process.arch === 'x64' && !fs.existsSync(path.join(root, 'resources/native/win32-x64/pidrobostudio-ymconnect.exe'))) npm(['run', 'build:native']);
console.log('pidRoboStudio worktree ready. Run npm test.');
