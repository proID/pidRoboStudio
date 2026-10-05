'use strict';
// Use Windows PowerShell so building does not require PowerShell 7 on PATH.
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const env = { ...process.env };
// Windows PowerShell must discover its own modules, not inherited PowerShell 7 modules.
for (const key of Object.keys(env)) if (key.toLowerCase() === 'psmodulepath') delete env[key];
function build(script, args = []) {
  const result = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, script), ...args], { env, stdio: 'inherit', windowsHide: true });
  if (result.error) console.error(result.error.message);
  if (result.status !== 0) process.exit(result.status ?? 1);
}
if (!process.argv.includes('--launcher-only')) build('build-ymconnect.ps1', process.argv.slice(2));
build('build-launcher.ps1');
