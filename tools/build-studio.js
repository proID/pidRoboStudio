'use strict';
// Windows PowerShell must discover its own modules, not inherited PowerShell 7 modules.
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const env = { ...process.env };
for (const key of Object.keys(env)) if (key.toLowerCase() === 'psmodulepath') delete env[key];
const result = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'build-studio.ps1'), ...process.argv.slice(2)], { env, stdio: 'inherit', windowsHide: true });
if (result.error) console.error(result.error.message);
process.exitCode = result.status ?? 1;
