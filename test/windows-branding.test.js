'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { installWindowsBranding } = require('../resources/windows-branding.cjs');
const { brandStudio } = require('../tools/brand-studio');

test('main and later windows get a PID icon and a quoted portable relaunch target', () => {
  const app = new EventEmitter();
  const iconPath = 'C:\\Robot Studio Ä\\resources\\app\\resources\\win32\\pidRoboStudio.ico';
  const launcherPath = 'C:\\Robot Studio Ä\\pidRoboStudio.exe';
  installWindowsBranding(app, { iconPath, launcherPath, appId: 'pidRoboStudio', displayName: 'pidRoboStudio' });
  for (let index = 0; index < 2; index++) {
    let icon, details;
    app.emit('browser-window-created', {}, { setIcon: value => { icon = value; }, setAppDetails: value => { details = value; } });
    assert.equal(icon, iconPath);
    assert.deepEqual(details, { appId: 'pidRoboStudio', appIconPath: iconPath, appIconIndex: 0, relaunchCommand: `"${launcherPath}"`, relaunchDisplayName: 'pidRoboStudio' });
  }
});

test('a branding failure does not stop app startup or prevent later windows', t => {
  const app = new EventEmitter();
  t.mock.method(console, 'warn', () => {});
  installWindowsBranding(app, {});
  assert.doesNotThrow(() => app.emit('browser-window-created', {}, { setIcon() { throw Error('Missing icon'); } }));
  assert.equal(console.warn.mock.callCount(), 1);
  let applied = false;
  app.emit('browser-window-created', {}, { setIcon() {}, setAppDetails() { applied = true; } });
  assert.equal(applied, true);
});

test('packaging preserves upstream startup and licenses, supports refresh and rejects unknown entry points', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-branding-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const app = path.join(directory, 'resources/app');
  const source = path.join(directory, 'source');
  fs.mkdirSync(path.join(app, 'resources/win32'), { recursive: true });
  fs.mkdirSync(path.join(app, 'out'));
  fs.mkdirSync(path.join(source, 'native/launcher/bin/win32-x64'), { recursive: true });
  fs.mkdirSync(path.join(source, 'resources'));
  fs.writeFileSync(path.join(source, 'native/launcher/bin/win32-x64/pidRoboStudio.ico'), 'test-icon');
  for (const file of ['studio-main.mjs', 'windows-branding.cjs']) fs.copyFileSync(path.join(__dirname, '../resources', file), path.join(source, 'resources', file));
  const upstream = { name: 'VSCodium', type: 'module', main: './out/main.js', version: 'test' };
  fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify(upstream));
  fs.writeFileSync(path.join(app, 'out/main.js'), 'upstream code');
  fs.writeFileSync(path.join(app, 'LICENSE'), 'upstream notice');
  brandStudio(directory, source);
  brandStudio(directory, source);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(app, 'package.json'))), { ...upstream, main: './pidrobostudio-main.mjs' });
  assert.equal(fs.readFileSync(path.join(app, 'out/main.js'), 'utf8'), 'upstream code');
  assert.equal(fs.readFileSync(path.join(app, 'LICENSE'), 'utf8'), 'upstream notice');
  assert.equal(fs.readFileSync(path.join(app, 'resources/win32/pidRoboStudio.ico'), 'utf8'), 'test-icon');
  fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify({ ...upstream, main: './unknown.js' }));
  const before = fs.readFileSync(path.join(app, 'package.json'));
  assert.throws(() => brandStudio(directory, source), /Unsupported desktop entry point/);
  assert.deepEqual(fs.readFileSync(path.join(app, 'package.json')), before);
});
