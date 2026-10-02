'use strict';
// Isolated local UI preview. All edits and saves use synthetic data under tmp.
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { LadderDocument } = require('../src/ladder-document');
const { networks } = require('../src/ladder');
const { ladderHtml } = require('../src/ladder-view');
async function main() {
  const root = path.join(__dirname, '..', 'tmp', 'ladder-preview'); await fs.mkdir(root, { recursive: true });
  const file = path.join(root, 'CIOPRG.LST');
  await fs.writeFile(file, ['/CIOPRG YBS', '//NAME STANDARD', '//ATTR SC', '//CIOAP GENERAL', 'PART 1', 'STR #80011', 'OUT #70025', 'PART 2',
    'STR #20010', 'AND-NOT #20011', 'STR #70000', 'AND-NOT #20011', 'OR-STR', 'AND #20012', 'OUT #70000',
    'STR #70000', 'TMR M010,25', 'OUT #70001',
    'STR #20013', 'STR #20014', 'CNT M011,10', 'OUT #70002',
    'GSTR #15030', 'GOUT #05030',
    'STR #20015', 'MOV 12,M100',
    'STR #20016', 'AND-NOT #20017', 'OUT #70003', 'END', '//ALARM1', '', '//MESSAGE1', '', 'Synthetic offline preview', ''].join('\r\n'));
  await fs.unlink(file + '.comments.json').catch(error => { if (error.code !== 'ENOENT') throw error; });
  const doc = await LadderDocument.open({ fsPath: file });
  for (const [index, title, comment] of [[0, 'Freigabe Förderband', 'Start und Selbsthaltung bei freigegebener Automatik. Stop unterbricht beide Zweige.'], [1, 'Einschaltverzögerung', 'Freigabe nach 2,5 Sekunden.'], [2, 'Teile zählen', 'C zählt die Teile. R setzt den Zähler zurück.'], [3, 'Prozessdaten übernehmen', 'Ein Byte der Eingangsgruppe übernehmen.'], [4, 'Rezeptnummer vorbelegen', 'Startwert für den nachfolgenden Ablauf.']]) {
    doc.edit({ type: 'notes', networkId: networks(doc.model).filter(n => n.part === 2)[index].id, title, comment }, doc.revision);
  }
  for (const [address, title] of [['#20010', 'Start'], ['#20011', 'Stop'], ['#20012', 'Automatik bereit'], ['#70000', 'Bandfreigabe'], ['#70001', 'Verzögert bereit']]) doc.edit({ type: 'signal', address, title, comment: '' }, doc.revision);
  await doc.save(); const undo = [], redo = [];
  const mock = `window.acquireVsCodeApi=()=>({postMessage:async(input)=>{const response=await fetch('/action',{method:'POST',body:JSON.stringify(input)});window.postMessage(await response.json(),'*')}});`;
  const server = http.createServer(async (req, res) => {
    try {
      if (req.url === '/action' && req.method === 'POST') {
        let body = ''; for await (const chunk of req) { body += chunk; if (body.length > 100000) throw new Error('Request too large'); }
        let message, requestId;
        try {
          const input = JSON.parse(body);
          requestId = input.requestId;
          if (input.action === 'edit') { undo.push(doc.edit(input.operation, input.revision)); redo.length = 0; message = 'Änderung übernommen'; }
          if (input.action === 'undo' && undo.length) { const change = undo.pop(); redo.push(change); doc.restore(change.before); }
          if (input.action === 'redo' && redo.length) { const change = redo.pop(); undo.push(change); doc.restore(change.after); }
          if (input.action === 'save') { await doc.save(); message = 'Gespeichert · synthetisches Testprojekt'; }
        } catch (error) { message = error.message; }
        res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ type: 'state', state: doc.view(), trusted: true, message, requestId })); return;
      }
      if (req.url === '/') {
        let html = ladderHtml({ nonce: 'preview', script: '/ladder-editor.js', style: '/ladder-editor.css', cspSource: "'self'" });
        html = html.replace("default-src 'none';", "default-src 'none'; connect-src 'self';").replace('<script nonce="preview"', '<script nonce="preview">' + mock + '</script><script nonce="preview"');
        res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(html); return;
      }
      if (!['/ladder-editor.js', '/ladder-editor.css'].includes(req.url)) { res.writeHead(404); res.end(); return; }
      res.setHeader('Content-Type', req.url.endsWith('.css') ? 'text/css' : 'text/javascript'); res.end(await fs.readFile(path.join(__dirname, '..', 'resources', req.url.slice(1))));
    } catch (error) { res.writeHead(500); res.end(error.message); }
  });
  server.listen(4174, '127.0.0.1', () => console.log('Synthetic KOP preview: http://127.0.0.1:4174'));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
