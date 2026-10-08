'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const dgram = require('node:dgram');
const { HsesClient, fileName, packet, response } = require('../src/hses-client');
const { preflight, registerHsesCommands } = require('../src/hses-commands');

// Construct the controller side independently from the production packet builder.
function reply(request, block, payload = Buffer.alloc(0)) {
  const bytes = Buffer.alloc(32 + payload.length);
  Buffer.from('594552432000000003020100000000003939393939393939', 'hex').copy(bytes);
  bytes.writeUInt16LE(payload.length, 6);
  bytes[11] = request[11];
  bytes.writeUInt32LE(block >>> 0, 12);
  bytes[24] = request[29] + 0x80;
  payload.copy(bytes, 32);
  return bytes;
}

async function server(t, handler) {
  const socket = dgram.createSocket('udp4');
  await new Promise(resolve => socket.bind(0, '127.0.0.1', resolve));
  t.after(() => socket.close());
  socket.on('message', (bytes, remote) => handler(bytes, data => socket.send(data, remote.port, remote.address)));
  return new HsesClient({ host: '127.0.0.1', port: socket.address().port, timeoutMs: 40, retries: 2 });
}

test('wire header uses documented bytes and little-endian fields', () => {
  assert.equal(packet(0x16, 7, 0, Buffer.from('TEST.JBI')).toString('hex'),
    '5945524320000800030200070000000039393939393939390000000000160000544553542e4a4249');
  const answer = reply(packet(0x16, 7), 0x80000001, Buffer.from([0x82, 0xa0]));
  assert.deepEqual(response(answer, 0x16, 7).data, Buffer.from([0x82, 0xa0]));
  assert.equal(response(answer, 0x16, 8), null);
  answer.writeUInt16LE(5, 6);
  assert.throws(() => response(answer, 0x16, 7), /Antwortlänge/);
});

test('file names reject paths and non-ASCII input', () => {
  for (const name of ['../TEST.JBI', 'A/B.JBI', 'A\\B.JBI', 'a.jbi', 'Ä.JBI', 'A\0.JBI']) assert.throws(() => fileName(name));
  assert.equal(fileName('SYS_CNTRL.JBI'), 'SYS_CNTRL.JBI');
  assert.throws(() => new HsesClient({host:'robot.local'}), /IPv4/);
});

test('download retries lost request, ignores foreign ID and duplicate/out-of-order blocks', async t => {
  let initial = 0;
  let firstAck = 0;
  let finalAck;
  const acknowledged = new Promise(resolve => { finalAck = resolve; });
  const client = await server(t, (req, send) => {
    const block = req.readUInt32LE(12);
    if (block === 0) {
      if (++initial === 1) return;
      const foreign = reply(req, 1, Buffer.from('wrong')); foreign[11]++;
      send(foreign);
      send(reply(req, 3, Buffer.from('wrong order')));
      send(reply(req, 1, Buffer.from([0x82, 0xa0, 13])));
    } else if (block === 1) {
      if (++firstAck === 1) send(reply(req, 1, Buffer.from([0x82, 0xa0, 13])));
      else send(reply(req, 0x80000002, Buffer.from([10, 0xff])));
    } else if (block === 0x80000002) finalAck();
  });
  assert.deepEqual(await client.download('TEST.JBI'), Buffer.from([0x82, 0xa0, 13, 10, 0xff]));
  await acknowledged;
  assert.equal(initial, 2);
});

test('listing supports documented final block zero and split filenames', async t => {
  let mode = 0;
  const client = await server(t, (req, send) => {
    if (req[10] === 0) {
      if (mode++ === 0) send(reply(req, 0x80000000, Buffer.from('ONE.JBI\r\nTWO.JBI\r\n')));
      else send(reply(req, 1, Buffer.from('ONE.J')));
    } else if (req.readUInt32LE(12) === 1) send(reply(req, 0x80000002, Buffer.from('BI\r\nTWO.JBI\r\n')));
  });
  assert.deepEqual(await client.list(), ['ONE.JBI', 'TWO.JBI']);
  assert.deepEqual(await client.list(), ['ONE.JBI', 'TWO.JBI']);
});

for (const size of [0, 1, 479, 480, 958, 1100]) {
  test(`upload ${size} bytes uses bounded blocks and final-bit acknowledgement`, async t => {
    const chunks = new Map();
    let dropped = false;
    const client = await server(t, (req, send) => {
      assert.equal(req[29], 0x15);
      const block = req.readUInt32LE(12);
      if (!block) { assert.equal(req.subarray(32).toString(), 'TEST.JBI'); send(reply(req, 0)); return; }
      assert.equal(req[10], 1);
      assert.ok(req.length <= 511);
      chunks.set(block, req.subarray(32));
      if (!dropped) { dropped = true; return; }
      send(reply(req, block));
    });
    const bytes = Buffer.alloc(size, 0xa5);
    await client.upload('TEST.JBI', bytes);
    assert.deepEqual(Buffer.concat([...chunks.values()]), bytes);
    assert.ok([...chunks.keys()].at(-1) & 0x80000000);
  });
}

test('controller errors include status and additional code', async t => {
  const client = await server(t, (req, send) => {
    const bytes = reply(req, 0); bytes[25] = 0x1f; bytes[26] = 2; bytes.writeUInt16LE(0xe2b3, 28); send(bytes);
  });
  await assert.rejects(client.download('TEST.JBI'), /0x1f.*0xe2b3/);
  assert.equal(client.busy, false);
});

test('timeout and abort release socket and busy state', async t => {
  const client = await server(t, () => {});
  await assert.rejects(client.download('TEST.JBI'), /Zeitüberschreitung/);
  const abort = new AbortController();
  const pending = client.download('TEST.JBI', abort.signal);
  await assert.rejects(client.download('OTHER.JBI'), /bereits/);
  abort.abort();
  await assert.rejects(pending, /abgebrochen/);
  assert.equal(client.busy, false);
  await assert.rejects(client.download('TEST.JBI', abort.signal), /abgebrochen/);
});

test('upload preflight rejects wrong job name and structural errors without changing bytes', () => {
  const bytes = Buffer.from('/JOB\r\n//NAME TEST\r\n//INST\r\nNOP\r\nEND\r\n');
  const before = Buffer.from(bytes);
  assert.equal(preflight('TEST.JBI', bytes, {}).diagnostics.length, 0);
  assert.deepEqual(bytes, before);
  assert.throws(() => preflight('OTHER.JBI', bytes, {}), /NAME/);
  assert.throws(() => preflight('TEST.JBI', Buffer.from('/JOB\n//NAME TEST\n//INST\nIFTHENEXP B000=1\nEND\n'), {}), /Prüfung fehlgeschlagen/);
});

function commandHarness({ confirm = true, changed = false, backupFails = false, trusted = true, command = 'NOP' } = {}) {
  const uri = value => ({ path: value, fsPath: value, toString: () => value });
  const source = uri('/workspace/TEST.JBI');
  const bytes = Buffer.from(`/JOB\r\n//NAME TEST\r\n//INST\r\n${command}\r\nEND\r\n`);
  const before = Buffer.from('/JOB\r\n//NAME TEST\r\n//INST\r\nNOP\r\nTIMER T=1.00\r\nEND\r\n');
  const writes = new Map();
  const errors = [];
  const commands = new Map();
  let uploads = 0;
  let reads = 0;
  const client = {
    host: '127.0.0.1', port: 10041,
    list: async () => ['TEST.JBI'],
    download: async () => {
      reads++;
      return uploads || (changed && reads > 1) ? bytes : before;
    },
    upload: async (name, data) => {
      assert.equal(name, 'TEST.JBI'); assert.deepEqual(data, bytes);
      assert.ok([...writes.entries()].some(([key, value]) => key.endsWith('/TEST.JBI') && value.equals(before)), 'backup must precede upload');
      uploads++;
    }
  };
  const vscode = {
    Uri: { joinPath: (base, ...parts) => uri([base.path, ...parts].join('/')), parse: uri },
    FileType: { File: 1, Directory: 2 },
    ProgressLocation: { Notification: 1 },
    commands: {
      registerCommand: (name, callback) => { commands.set(name, callback); return { dispose() {} }; },
      executeCommand: async name => { assert.equal(name, 'vscode.diff'); }
    },
    workspace: {
      isTrusted: trusted, textDocuments: [], workspaceFolders: [{ uri: uri('/workspace') }],
      getConfiguration: () => ({ get: (key, fallback) => key === 'hses.host' ? '127.0.0.1' : fallback }),
      fs: {
        readFile: async () => bytes, createDirectory: async () => {},
        writeFile: async (target, data) => {
          if (backupFails && target.path.endsWith('/TEST.JBI')) throw new Error('Backup fehlgeschlagen');
          writes.set(target.path, Buffer.from(data));
        }
      }
    },
    window: {
      createOutputChannel: () => ({ appendLine() {}, dispose() {} }),
      showOpenDialog: async () => [source],
      showWarningMessage: async () => confirm ? 'Auf Roboter laden' : undefined,
      showInformationMessage: async () => {},
      showErrorMessage: async message => errors.push(message),
      withProgress: async (_, operation) => operation({}, { isCancellationRequested: false, onCancellationRequested: () => ({ dispose() {} }) })
    }
  };
  registerHsesCommands({ subscriptions: [], globalStorageUri: uri('/storage') }, vscode, () => client);
  return { run: () => commands.get('inform.hses.upload')(), download: () => commands.get('inform.hses.download')(), compare: () => commands.get('inform.hses.compare')(), vscode, client, writes, errors, uploads: () => uploads };
}

test('upload command uses custom instructions of the actual target and keeps read-only and structural checks', async t => {
  const project = require('../src/studio-project').currentProject;
  const old = { root: project.root, data: project.data, activeId: project.activeId };
  t.after(() => Object.assign(project, old));
  project.root = require('node:path').resolve('/workspace');
  const target = { id: 'target', host: '127.0.0.1', port: 10041, folder: 'target', customInstructions: ['ARCON'], readOnly: false };
  project.data = { devices: [target] };
  const allowed = commandHarness({ command: 'ARCON' });
  await allowed.run(); assert.deepEqual(allowed.errors, []); assert.equal(allowed.uploads(), 1);
  for (const mutate of [
    () => { target.customInstructions = []; project.data.devices.push({ ...target, id: 'other', host: '127.0.0.2', folder: '.', customInstructions: ['ARCON'] }); },
    () => { target.customInstructions = ['ARCON']; target.readOnly = true; }
  ]) {
    mutate(); const denied = commandHarness({ command: 'ARCON' }); await denied.run();
    assert.equal(denied.uploads(), 0); assert.equal(denied.errors.length, 1);
  }
  target.readOnly = false;
  const broken = commandHarness({ command: 'ARCON\r\nIFTHENEXP I000=1' }); await broken.run();
  assert.equal(broken.uploads(), 0); assert.match(broken.errors[0], /ENDIF/);
});

test('upload command backs up and verifies the confirmed snapshot', async () => {
  const harness = commandHarness();
  await harness.run();
  assert.equal(harness.uploads(), 1);
  assert.deepEqual(harness.errors, []);
  const report = [...harness.writes.entries()].find(([key]) => key.endsWith('transfer.json'))[1];
  assert.equal(JSON.parse(report).state, 'verified');
});

test('upload command never writes to controller after cancel, backup failure, remote change or lack of trust', async () => {
  for (const options of [{ confirm: false }, { backupFails: true }, { changed: true }, { trusted: false }]) {
    const harness = commandHarness(options);
    await harness.run();
    assert.equal(harness.uploads(), 0, JSON.stringify(options));
    if (options.confirm !== false) assert.equal(harness.errors.length, 1);
  }
});

test('Alles laden downloads every listed type without individual selection and retains overwrite protection', async () => {
  for (const overwrite of [false, true]) {
    const harness = commandHarness();
    const listed = [];
    const downloaded = [];
    let pickCount = 0;
    harness.vscode.window.showQuickPick = async items => {
      assert.ok(items.includes('Alles laden'));
      pickCount++;
      return 'Alles laden';
    };
    harness.vscode.workspace.getWorkspaceFolder = () => undefined;
    harness.vscode.workspace.fs.stat = async () => ({});
    harness.vscode.window.showWarningMessage = async () => overwrite ? 'Überschreiben' : undefined;
    harness.client.list = async type => {
      listed.push(type);
      return type === 'SYS' ? [] : [`FILE.${type}`, `FILE.${type}`];
    };
    harness.client.download = async name => {
      downloaded.push(name);
      return Buffer.from(name);
    };
    await harness.download();
    assert.deepEqual(harness.errors, []);
    assert.equal(pickCount, 1);
    assert.deepEqual(listed, ['JBI', 'DAT', 'CND', 'PRM', 'SYS', 'LST']);
    assert.deepEqual(downloaded, overwrite ? ['FILE.JBI', 'FILE.DAT', 'FILE.CND', 'FILE.PRM', 'FILE.LST'] : []);
    assert.equal(harness.writes.size, overwrite ? 5 : 0);
  }
});

test('comparison filters types, classifies bytes and missing files, and diffs snapshots only', async () => {
  const h = commandHarness();
  const local = { 'same.jbi': 'same', 'CHANGE.JBI': 'line\n', 'LOCAL.DAT': 'local', 'DIRTY.JBI': 'saved' };
  const remote = { 'SAME.JBI': 'same', 'CHANGE.JBI': 'line\r\n', 'REMOTE.DAT': 'remote', 'FAIL.JBI': 'error', 'DIRTY.JBI': 'saved' };
  const types = [];
  h.vscode.workspace.getWorkspaceFolder = () => undefined;
  h.vscode.workspace.fs.readDirectory = async () => [...Object.keys(local).map(name => [name, 1]), ['IGNORE.SYS', 1], ['SUBDIR.JBI', 2]];
  h.vscode.workspace.fs.readFile = async uri => Buffer.from(local[uri.path.split('/').pop()]);
  h.vscode.workspace.textDocuments = [{ uri: h.vscode.Uri.parse('/workspace/TEST.JBI/DIRTY.JBI'), isDirty: true }];
  h.client.list = async type => { types.push(type); return Object.keys(remote).filter(name => name.endsWith(type)); };
  h.client.download = async name => { if (name === 'FAIL.JBI') throw new Error('Controllerfehler'); return Buffer.from(remote[name]); };
  let picks = 0;
  h.vscode.window.showQuickPick = async items => {
    if (picks++ === 0) return ['JBI', 'DAT'];
    const statuses = Object.fromEntries(items.map(row => [row.label, row.description]));
    assert.deepEqual(statuses, { 'CHANGE.JBI': 'Geändert', 'DIRTY.JBI': 'Fehler', 'FAIL.JBI': 'Fehler', 'LOCAL.DAT': 'Nur offline', 'REMOTE.DAT': 'Nur online', 'SAME.JBI': 'Gleich' });
    return picks === 2 ? items.find(row => row.label === 'CHANGE.JBI') : undefined;
  };
  let diffs = 0;
  h.vscode.commands.executeCommand = async (command, online, offline) => {
    assert.equal(command, 'vscode.diff');
    assert.equal(h.writes.get(online.path).toString(), 'line\r\n');
    assert.equal(h.writes.get(offline.path).toString(), 'line\n');
    diffs++;
  };
  await h.compare();
  assert.deepEqual(h.errors, []);
  assert.deepEqual(types, ['JBI', 'DAT']);
  assert.equal(diffs, 1);
  assert.equal(h.uploads(), 0);
  assert.ok([...h.writes.keys()].every(key => key.startsWith('/storage/')));
  const report = JSON.parse([...h.writes.entries()].find(([key]) => key.endsWith('compare.json'))[1]);
  assert.equal(report.files.length, 6);
  assert.ok(report.finished);
});

test('comparison rejects ambiguous local names and cancellation produces no completed report', async () => {
  for (const abort of [false, true]) {
    const h = commandHarness();
    h.vscode.workspace.getWorkspaceFolder = () => undefined;
    h.vscode.window.showQuickPick = async () => ['JBI'];
    h.vscode.workspace.fs.readDirectory = async () => abort ? [] : [['JOB.JBI', 1], ['job.jbi', 1]];
    if (abort) h.vscode.window.withProgress = async (_, operation) => operation({}, { isCancellationRequested: true, onCancellationRequested: () => ({ dispose() {} }) });
    await h.compare();
    assert.equal(h.errors.length, 1);
    assert.match(h.errors[0], abort ? /abgebrochen/ : /Mehrdeutig/);
    assert.equal(h.writes.size, 0);
    assert.equal(h.uploads(), 0);
  }
});


test('controller additional status is measured in words, never truncated to one byte', () => {
  for (const [size,code] of [[1,0xfff6],[1,0xe2b3],[2,0x1234fff6]]) {
    const bytes=reply(packet(0x15,7),0);bytes[25]=0x1f;bytes[26]=size;bytes.writeUInt32LE(code,28);
    assert.throws(()=>response(bytes,0x15,7), error=>{
      assert.equal(error.addedStatus,code);assert.equal(error.controller,true);
      assert.ok(error.message.includes('0x'+code.toString(16)));return true;
    });
  }
});
test('upload rejection names the file and explains busy without automatic retry',async t=>{
  let requests=0;
  const client=await server(t,(request,send)=>{requests++;const bytes=reply(request,0);bytes[25]=0x1f;bytes[26]=1;bytes.writeUInt16LE(0xfff6,28);send(bytes);});
  await assert.rejects(client.upload('FC_CALCOPENING.JBI',Buffer.from('test')),error=>{
    assert.match(error.message,/FC_CALCOPENING.JBI/);assert.match(error.message,/Hochladen/);assert.match(error.message,/beschäftigt/);assert.match(error.message,/0xfff6/);assert.equal(error.controller,true);return true;
  });
  assert.equal(requests,1);assert.equal(client.busy,false);
});
test('unknown and absent controller codes remain explicit instead of guessing a reason',()=>{
  for(const [size,code] of [[1,0x00f6],[0,0xe2b3]]){
    const bytes=reply(packet(0x16,2),0);bytes[25]=0x1f;bytes[26]=size;bytes.writeUInt16LE(code,28);
    assert.throws(()=>response(bytes,0x16,2),error=>{
      assert.doesNotMatch(error.message,/Datei nicht gefunden|zu viele Anfragen/);
      assert.match(error.message,size?/nicht zugeordnet/:/ohne Zusatzstatus/);return true;
    });
  }
});


test('known errors and malformed status lengths are readable without using unrelated codes',()=>{
  const bytes=reply(packet(0x16,3),0);bytes[25]=0x1f;bytes[26]=1;bytes.writeUInt16LE(0xe2b3,28);
  assert.throws(()=>response(bytes,0x16,3),/Datei nicht gefunden/);
  bytes[25]=0x08;assert.throws(()=>response(bytes,0x16,3),error=>{assert.match(error.message,/Befehl nicht unterstützt/);assert.doesNotMatch(error.message,/Datei nicht gefunden/);return true;});
  bytes[26]=3;assert.throws(()=>response(bytes,0x16,3),/Antwortlänge/);
});


test('diagnostic errors use the complete word and reject malformed status sizes safely',async t=>{
  const {HsesMonitor}=require('../src/hses-monitor');let malformed=false;
  const client=await server(t,(request,send)=>{const bytes=reply(request,0);bytes[9]=1;bytes[25]=0x1f;bytes[26]=malformed?3:1;bytes.writeUInt16LE(0xfff6,28);send(bytes);});
  const monitor=new HsesMonitor({host:'127.0.0.1',monitorPort:client.port,timeoutMs:100,retries:0});
  await assert.rejects(monitor.status(),/beschäftigt.*0xfff6/);
  malformed=true;await assert.rejects(monitor.status(),/Ungültige Diagnoseantwort/);
});


test('upload preflight rejects blank instruction lines with a readable line number',()=>{
  const bytes=Buffer.from('/JOB\r\n//NAME TEST\r\n//INST\r\nNOP\r\n \t\r\nEND\r\n');
  assert.throws(()=>preflight('TEST.JBI',bytes,{}),/Zeile 5:.*Leerzeile/);
  assert.doesNotThrow(()=>preflight('TEST.JBI',Buffer.from("/JOB\n//NAME TEST\n//INST\nNOP\n'\nEND\n"),{}));
});


test('upload preflight requires a blank line after END and preserves source bytes', () => {
  const bytes = Buffer.from('/JOB\r\n//NAME TEST\r\n//INST\r\nNOP\r\nEND');
  const original = Buffer.from(bytes);
  assert.throws(() => preflight('TEST.JBI', bytes, {}), /Zeile 5:.*Nach END muss eine Leerzeile folgen/);
  assert.deepEqual(bytes, original);
  assert.doesNotThrow(() => preflight('TEST.JBI', Buffer.concat([bytes, Buffer.from('\r\n')]), {}));
});
