'use strict';
// Private authenticated IDE IPC. Public MCP transport is stdio, not this HTTP endpoint.
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const LIMIT = 1024 * 1024;
class IdeBridge {
  constructor({ file, invoke, changed = () => {} }) { Object.assign(this, { file, invoke, changed }); this.pending = new Set(); this.sockets = new Set(); }
  view() { return { running: !!this.server, pending: this.pending.size, last: this.last, connectionFile: this.server ? this.file : undefined }; }
  async start() {
    if (this.server) return this.file;
    const token = crypto.randomBytes(32).toString('hex'), id = crypto.randomUUID();
    const server = http.createServer(async (req, res) => {
      const reply = (status, value) => { if (!res.destroyed) { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(value)); } };
      const auth = Buffer.from(String(req.headers.authorization || '')), expected = Buffer.from(`Bearer ${token}`);
      if (req.headers.origin !== undefined || req.headers.host !== `127.0.0.1:${server.address()?.port}` || auth.length !== expected.length || !crypto.timingSafeEqual(auth, expected)) return reply(403, { error: 'Forbidden' });
      if (req.method !== 'POST' || req.url !== '/rpc' || req.headers['content-type'] !== 'application/json') return reply(400, { error: 'Invalid request' });
      const controller = new AbortController();
      const abort = () => controller.abort();
      req.on('aborted', abort); res.on('close', () => { if (!res.writableEnded) abort(); });
      this.pending.add(controller); this.changed();
      try {
        let length = 0; const chunks = [];
        for await (const chunk of req) { length += chunk.length; if (length > LIMIT) { reply(413, { error: 'Request too large' }); return; } chunks.push(chunk); }
        const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (controller.signal.aborted) throw new Error('MCP request cancelled');
        if (input?.kind === 'ping') { reply(200, { result: { id } }); return; }
        this.last = { tool: typeof input?.name === 'string' ? input.name.slice(0, 80) : 'resource', at: new Date().toISOString(), state: 'running' }; this.changed();
        const result = await this.invoke(input, controller.signal);
        this.last = { ...this.last, state: controller.signal.aborted ? 'cancelled' : 'complete' };
        const serialized = JSON.stringify({ result });
        if (Buffer.byteLength(serialized) > 8 * LIMIT) throw new Error('Result too large; narrow the request.');
        if (!res.destroyed) { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(serialized); }
      } catch (e) { this.last = { ...this.last, state: 'failed', error: e.message }; reply(200, { error: e.message }); }
      finally { this.pending.delete(controller); this.changed(); }
    });
    server.requestTimeout = 30000; server.headersTimeout = 10000;
    server.on('connection', socket => { this.sockets.add(socket); socket.on('close', () => this.sockets.delete(socket)); });
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    const descriptor = { version: 1, id, port: server.address().port, token };
    try {
      await fs.mkdir(path.dirname(this.file), { recursive: true });
      try {
        const old = JSON.parse(await fs.readFile(this.file, 'utf8'));
        if (validDescriptor(old)) {
          let alive = false;
          try { const response = await fetch(`http://127.0.0.1:${old.port}/rpc`, { method: 'POST', headers: { authorization: `Bearer ${old.token}`, 'content-type': 'application/json' }, body: '{"kind":"ping"}', signal: AbortSignal.timeout(1000) }); alive = response.ok && (await response.json()).result?.id === old.id; } catch { /* stale descriptor */ }
          if (alive) throw new Error('MCP ist für dieses Projekt bereits in einem anderen IDE-Fenster aktiv.');
        }
      } catch (e) { if (e.code !== 'ENOENT' && !(e instanceof SyntaxError)) throw e; }
      await fs.writeFile(this.file, JSON.stringify(descriptor), { mode: 0o600 });
      this.server = server; this.id = id; this.changed(); return this.file;
    } catch (e) { server.close(); throw e; }
  }
  async stop() {
    const server = this.server; if (!server) return;
    const id = this.id; this.server = undefined;
    for (const pending of this.pending) pending.abort();
    for (const socket of this.sockets) socket.destroy();
    server.close(); this.changed();
    try { const current = JSON.parse(await fs.readFile(this.file, 'utf8')); if (current.id === id) await fs.unlink(this.file); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  }
  cancel() { for (const pending of this.pending) pending.abort(); }
}
function validDescriptor(d) { return d?.version === 1 && typeof d.id === 'string' && Number.isInteger(d.port) && d.port > 0 && d.port <= 65535 && /^[a-f0-9]{64}$/.test(d.token); }
module.exports = { IdeBridge, validDescriptor };
