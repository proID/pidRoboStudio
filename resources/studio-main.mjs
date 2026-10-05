import { app } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installWindowsBranding } from './pidrobostudio-branding.cjs';

if (process.platform === 'win32') {
  installWindowsBranding(app, {
    iconPath: fileURLToPath(new URL('./resources/win32/pidRoboStudio.ico', import.meta.url)),
    launcherPath: path.join(path.dirname(process.execPath), 'pidRoboStudio.exe'),
    appId: 'pidRoboStudio',
    displayName: 'pidRoboStudio'
  });
}

// Dynamic import is intentional: register window branding before Code-OSS starts.
await import('./out/main.js');
