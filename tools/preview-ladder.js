'use strict';
// Isolated local UI preview. All edits and saves use synthetic data under tmp.
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { LadderDocument } = require('../src/ladder-document');
const { networks } = require('../src/ladder');
const { LadderOnline } = require('../src/ladder-online');
const { LadderTransfer } = require('../src/ladder-transfer');
const { StudioService } = require('../src/studio-service');
const { HsesClient } = require('../src/hses-client');
const { startSimulator } = require('./studio-simulator');
const { ladderHtml } = require('../src/ladder-view');
async function main() {
  const port = Number(process.env.LADDER_PREVIEW_PORT || 4174);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid preview port');
  const root = path.join(__dirname, '..', 'tmp', port === 4174 ? 'ladder-preview' : 'ladder-preview-' + port); await fs.mkdir(root, { recursive: true });
  const file = path.join(root, 'CIOPRG.LST');
  await fs.writeFile(file, ['/CIOPRG YBS', '//NAME STANDARD', '//ATTR SC', '//CIOAP GENERAL', 'PART 1', 'STR #80011', 'OUT #70025', 'PART 2',
    'STR #20010', 'AND-NOT #20011', 'STR #70010', 'AND-NOT #20011', 'OR-STR', 'AND #20012', 'OUT #70010',
    'STR #70010', 'TMR M010,25', 'OUT #70011',
    'STR #20013', 'STR #20014', 'CNT M011,10', 'OUT #70012',
    'GSTR #15030', 'GOUT #05030',
    'STR #20015', 'MOV 12,M100',
    'STR #20016', 'AND-NOT #20017', 'OUT #70013',
    'STR #20020', 'MLTMR M012,150', 'OUT #70110',
    'STR #20021', 'ADD M100,1,M120',
    'STR #20022', 'MUL M120,100,M130',
    'STR #20023', 'WNOT 255,M140',
    'STR #20024', 'CMP M120,10',
    'STR #51401', 'OUT #70111',
    'STR #20025', 'PLS #70112',
    'STR #20026', 'PLF #70113',
    'STR #20027', 'BMOV M100,5,M150',
    ...Array.from({ length: 8 }, (_, i) => `${i ? 'OR' : 'STR'} #7021${i}`), 'OUT #70220',
    'STR-NOT #70310', 'OR #70311', 'AND-NOT #70312', 'STR #70313', 'AND #70312', 'OR-STR', 'OUT #70400',
    'STR #70310', 'STR #70311', 'OR #70312', 'AND-STR', 'OUT #70401',
    'END', '//ALARM1', '', '//MESSAGE1', '', 'Synthetic offline preview', ''].join('\r\n'));
  await fs.unlink(file + '.comments.json').catch(error => { if (error.code !== 'ENOENT') throw error; });
  const doc = await LadderDocument.open({ fsPath: file });
  for (const [index, title, comment] of [[0, 'Freigabe Förderband', 'Start und Selbsthaltung bei freigegebener Automatik. Stop unterbricht beide Zweige.'], [1, 'Einschaltverzögerung', 'Freigabe nach 2,5 Sekunden.'], [2, 'Teile zählen', 'C zählt die Teile. R setzt den Zähler zurück.'], [3, 'Prozessdaten übernehmen', 'Ein Byte der Eingangsgruppe übernehmen.'], [4, 'Rezeptnummer vorbelegen', 'Startwert für den nachfolgenden Ablauf.']]) {
    doc.edit({ type: 'notes', networkId: networks(doc.model).filter(n => n.part === 2)[index].id, title, comment }, doc.revision);
  }
  for (const [address, title] of [['#20010', 'Start'], ['#20011', 'Stop'], ['#20012', 'Automatik bereit'], ['#70010', 'Bandfreigabe'], ['#70011', 'Verzögert bereit']]) doc.edit({ type: 'signal', address, title, comment: '' }, doc.revision);
  for (const [index, title] of [[6, 'Kurze Einschaltverzögerung · 150 ms'], [7, 'Teilezahl erhöhen'], [8, '32-Bit-Ergebnis in M130 / M131'], [9, 'Bits einer Konstante invertieren'], [10, 'Rezeptwert vergleichen'], [11, 'Vergleichsflag auswerten'], [12, 'Steigende Flanke · ein Scan'], [13, 'Fallende Flanke · ein Scan'], [14, 'Fünf Bytes nach M150–M152']]) doc.edit({ type: 'notes', networkId: networks(doc.model).filter(n => n.part === 2)[index].id, title, comment: '' }, doc.revision);
  await doc.save(); const undo = [], redo = [];
  const simulator = await startSimulator({ filePort: 0, monitorPort: 0, fileFixtures: new Map([['CIOPRG.LST', Buffer.from(doc.original.toString('latin1').replace('STR #20027', 'STR #20030'), 'latin1')]]) });
  const device = { id: 'loopback', host: '127.0.0.1', port: simulator.filePort, monitorPort: simulator.monitorPort, readOnly: false };
  const fileClient = new HsesClient(device), sentFiles = new Map();
  const previewClient = { list: (...args) => fileClient.list(...args), download: (name, signal) => sentFiles.has(name) ? Promise.resolve(sentFiles.get(name)) : fileClient.download(name, signal), upload: async (name, bytes) => { sentFiles.set(name, Buffer.from(bytes)); } };
  const target = () => ({ key: 'loopback', connected: true, label: 'Loopback-Simulator', device,
    run: fn => fn(new AbortController().signal), files: {
      service: () => new StudioService({ device, root, storage: path.join(root, 'transfers'), dirty: () => doc.dirty }),
      run: (_, fn) => fn(previewClient, new AbortController().signal)
    } });
  const live = new LadderOnline({ document: doc, target });
  // Only this isolated synthetic preview accepts confirmations automatically.
  const transfer = new LadderTransfer({ document: doc, target, dirty: () => false, confirm: async () => true, showDiff: async () => {} });
  const mock = `window.acquireVsCodeApi=()=>({postMessage:async(input)=>{const response=await fetch('/action',{method:'POST',body:JSON.stringify(input)});window.postMessage(await response.json(),'*')}});setInterval(async()=>{window.postMessage({type:'online',...await(await fetch('/online')).json()},'*')},500);`;
  const server = http.createServer(async (req, res) => {
    try {
      if (req.url === '/online') { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ online: live.view(), transfer: transfer.view() })); return; }
      if (req.url === '/action' && req.method === 'POST') {
        let body = ''; for await (const chunk of req) { body += chunk; if (body.length > 100000) throw new Error('Request too large'); }
        let message, requestId;
        try {
          const input = JSON.parse(body);
          requestId = input.requestId;
          if (input.action === 'visibleNetworks') live.setNetworks(input.ids);
          if (['onlineStart', 'ladderUpload', 'ladderDownload'].includes(input.action)) {
            live.stop();
            message = await transfer.perform(() => input.action === 'onlineStart' ? transfer.startOnline(live) : input.action === 'ladderUpload' ? transfer.upload() : transfer.download());
          }
          if (input.action === 'onlineStop') live.stop();
          if (live.enabled && ['edit','undo','redo'].includes(input.action)) throw new Error('Zum Bearbeiten Online anhalten.');
          if (input.action === 'edit') { undo.push(doc.edit(input.operation, input.revision)); redo.length = 0; message = 'Änderung übernommen'; }
          if (input.action === 'undo' && undo.length) { const change = undo.pop(); redo.push(change); doc.restore(change.before); }
          if (input.action === 'redo' && redo.length) { const change = redo.pop(); undo.push(change); doc.restore(change.after); }
          if (input.action === 'save') { await doc.save(); message = 'Gespeichert · synthetisches Testprojekt'; }
        } catch (error) { message = error.message; }
        res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ type: 'state', state: { ...doc.view(), online: live.view(), transfer: transfer.view() }, trusted: true, message, requestId })); return;
      }
      if (req.url === '/') {
        let html = ladderHtml({ nonce: 'preview', script: '/ladder-editor.js', style: '/ladder-editor.css', cspSource: "'self'" });
        html = html.replace("default-src 'none';", "default-src 'none'; connect-src 'self';").replace('<script nonce="preview"', '<script nonce="preview">' + mock + '</script><script nonce="preview"');
        res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(html); return;
      }
      if (!['/ladder-editor.js', '/ladder-editor.css', '/studio-theme.css'].includes(req.url)) { res.writeHead(404); res.end(); return; }
      res.setHeader('Content-Type', req.url.endsWith('.css') ? 'text/css' : 'text/javascript'); res.end(await fs.readFile(path.join(__dirname, '..', 'resources', req.url.slice(1))));
    } catch (error) { res.writeHead(500); res.end(error.message); }
  });
  process.on('SIGTERM', () => { transfer.dispose(); live.dispose(); simulator.close(); server.close(); });
  server.listen(port, '127.0.0.1', () => console.log('Synthetic KOP preview: http://127.0.0.1:' + port));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
