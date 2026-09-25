'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { StudioProject } = require('../src/studio-project');

async function main() {
  const repository = path.resolve(__dirname, '..');
  const executable = process.argv[2] || path.join(process.env.LOCALAPPDATA, 'Programs', 'Microsoft VS Code', 'Code.exe');
  const extensionPath = process.argv.includes('--packaged') ? path.join(path.dirname(executable), 'resources', 'app', 'extensions', 'proinform') : repository;
  const output = path.join(repository, 'tmp', `studio-host-${Date.now()}`);
  await fs.mkdir(output, { recursive: true }); const root = path.join(output, 'project'); await fs.mkdir(root);
  const project = new StudioProject(); await project.create(root, 'Studio Integration Test');
  for (const id of ['r1', 'r2']) {
    await project.saveDevice({ id, name: id, host: '127.0.0.1', profile: 'yrc1000micro', folder: `robots/${id}`, readOnly: true });
    await fs.writeFile(path.join(project.folder(), 'MAIN.JBI'), '/JOB\n//NAME MAIN\n//INST\nNOP\nCALL JOB:TEST\nSET I000 1\nEND\n');
    await fs.writeFile(path.join(project.folder(), 'TEST.JBI'), '/JOB\n//NAME TEST\n//INST\nNOP\nSET I000 2\nEND\n');
  }
  const result = path.join(output, 'result.json');
  const env = { ...process.env, STUDIO_TEST_RESULT: result }; delete env.ELECTRON_RUN_AS_NODE;
  // A portable base ignores --user-data-dir unless its portable data path is overridden.
  env.VSCODE_PORTABLE = path.join(output, 'portable'); await fs.mkdir(env.VSCODE_PORTABLE);
  const child = spawn(executable, ['--new-window', '--disable-extensions', '--disable-workspace-trust', '--skip-welcome', '--skip-release-notes', '--user-data-dir', path.join(output, 'user'), '--extensions-dir', path.join(output, 'extensions'), '--extensionDevelopmentPath', extensionPath, '--extensionTestsPath', path.join(repository, 'test', 'vscode-studio.js'), root], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let logs = ''; child.stdout.on('data', data => { logs += data; }); child.stderr.on('data', data => { logs += data; });
  const timer = setTimeout(() => child.kill(), 90000);
  const code = await new Promise((resolve, reject) => { child.on('error', reject); child.on('exit', resolve); }); clearTimeout(timer);
  await fs.writeFile(path.join(output, 'host.log'), logs);
  try { const report = JSON.parse(await fs.readFile(result, 'utf8')); console.log(JSON.stringify({ ...report, output, exitCode: code }, null, 2)); if (!report.success) process.exitCode = 1; }
  catch { console.error(`Kein Testergebnis. Exit ${code}. Log: ${output}`); process.exitCode = 1; }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
