'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const root = path.resolve(__dirname, '..');

async function run(executable, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { windowsHide: true, ...options });
    let log = '';
    child.stdout.on('data', data => { log += data; });
    child.stderr.on('data', data => { log += data; });
    const timer = setTimeout(() => { child.kill(); reject(new Error(`Process timed out: ${executable}`)); }, 20000);
    child.on('error', error => { clearTimeout(timer); reject(error); });
    child.on('close', code => { clearTimeout(timer); resolve({ code, log }); });
  });
}
async function readReport(file) {
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      const records = (await fs.readFile(file, 'utf8')).trimEnd().split(/\r?\n/);
      const report = { args: [] };
      for (const record of records) {
        const [key, encoded = ''] = record.split('\t');
        const value = Buffer.from(encoded, 'base64').toString('utf8');
        if (key === 'arg') report.args.push(value); else report[key] = value;
      }
      return report;
    } catch (error) { if (error.code !== 'ENOENT') throw error; await delay(50); }
  }
  throw new Error(`No launcher child report: ${file}`);
}

test('native Windows launcher', { skip: process.platform !== 'win32', timeout: 60000 }, async t => {
  const binary = path.join(root, 'native/launcher/bin/win32-x64/pidRoboStudio.exe');
  const bytes = await fs.readFile(binary); // Run npm run test:launcher to build first.
  const pe = bytes.readUInt32LE(0x3c);
  assert.equal(bytes.readUInt16LE(pe + 4), 0x8664, 'x64 binary');
  assert.equal(bytes.readUInt16LE(pe + 24 + 68), 2, 'Windows GUI subsystem, no launcher console');
  await fs.mkdir(path.join(root, 'tmp'), { recursive: true });
  const temp = await fs.mkdtemp(path.join(root, 'tmp/launcher-'));
  t.after(() => fs.rm(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  const application = path.join(temp, 'Robo Studio Ä & (Test)');
  const caller = path.join(temp, 'caller');
  await fs.mkdir(application); await fs.mkdir(caller);
  const launcher = path.join(application, 'pidRoboStudio.exe');
  await fs.copyFile(binary, launcher);
  const probe = path.join(temp, 'probe.exe');
  const compiler = path.join(process.env.WINDIR, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
  const build = await run(compiler, ['/nologo', '/target:exe', `/out:${probe}`, path.join(__dirname, 'fixtures/launcher-probe.cs')]);
  assert.equal(build.code, 0, build.log);
  const childExecutable = path.join(application, 'VSCodium.exe');
  await fs.copyFile(probe, childExecutable);
  // A broken executable in the caller directory must never be selected.
  await fs.writeFile(path.join(caller, 'VSCodium.exe'), 'decoy');

  for (const electron of [undefined, '1']) {
    await t.test(`arguments and environment, ELECTRON_RUN_AS_NODE=${electron}`, async () => {
      const file = path.join(temp, `result-${electron}.txt`);
      const env = { ...process.env, VSCODE_PORTABLE: path.join(temp, 'portable data'), PIDROBOSTUDIO_LAUNCHER_TEST_RESULT: file };
      for (const key of Object.keys(env)) if (key.toUpperCase() === 'ELECTRON_RUN_AS_NODE') delete env[key];
      if (electron) env.Electron_Run_As_Node = electron;
      const args = ['--new-window', 'Projekt Ä/MAIN.JBI', 'C:\\Pfad mit Leerzeichen\\', 'quote"inside', '', 'a&b|c%PATH%^(test)', '日本語'];
      const result = await run(launcher, args, { cwd: caller, env });
      assert.equal(result.code, 0, result.log);
      const report = await readReport(file);
      assert.deepEqual(report.args, args);
      assert.equal(report.electron, '<unset>');
      assert.equal(report.portable, env.VSCODE_PORTABLE);
      assert.equal(report.cwd.toLowerCase(), caller.toLowerCase());
      assert.equal(report.exe.toLowerCase(), childExecutable.toLowerCase());
      assert.equal(report.console, 'False', 'even a console child must not create a console');
    });
  }

  await t.test('double-click equivalent without arguments', async () => {
    const file = path.join(temp, 'no-args.txt');
    const result = await run(launcher, [], { cwd: caller, env: { ...process.env, PIDROBOSTUDIO_LAUNCHER_TEST_RESULT: file } });
    assert.equal(result.code, 0, result.log);
    assert.deepEqual((await readReport(file)).args, []);
  });

  for (const mode of ['missing', 'invalid']) {
    await t.test(`${mode} application shows an actionable dialog`, async () => {
      await fs.rm(childExecutable, { force: true, maxRetries: 20, retryDelay: 100 });
      if (mode === 'invalid') await fs.writeFile(childExecutable, 'not an executable');
      const file = path.join(temp, `${mode}.txt`);
      const result = await run(probe, ['--watch-error', launcher, file]);
      assert.equal(result.code, 0, result.log);
      const report = await readReport(file);
      assert.equal(report.exit, '1');
      assert.match(report.message, mode === 'missing' ? /gesamte pidRoboStudio-Paket/ : /Windows-Fehler/);
      assert.ok(report.message.includes(childExecutable));
    });
  }
});
