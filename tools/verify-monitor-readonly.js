'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { HsesMonitor } = require('../src/hses-monitor');
const { endpointLock } = require('../src/studio-session');
(async () => {
  const args = process.argv.slice(2), host = args[args.indexOf('--host') + 1], output = args[args.indexOf('--out') + 1];
  if (!args.includes('--host') || !args.includes('--out') || !path.isAbsolute(output)) throw new Error('--host IPv4 --out absolute-new-file.json required');
  const monitor = new HsesMonitor({ host, timeoutMs: 1500, retries: 1 }), release = await endpointLock(host, 10041);
  const result = { host, access: 'read-only', commands: ['0x72', '0x73', '0x89', '0x70 if alarm', '0x7A', '0x7B', '0x78'], writes: 0, samples: [] };
  try { for (let i = 0; i < 3; i++) result.samples.push(await monitor.sample(['B9', 'I0', 'IN#(1)', 'OT#(1)'])); }
  catch (error) { result.error = error.message; process.exitCode = 1; }
  finally { await release(); await fs.writeFile(output, JSON.stringify(result, null, 2), { flag: 'wx' }); console.log(JSON.stringify(result, null, 2)); }
})().catch(error => { console.error(error); process.exitCode = 1; });
