'use strict';
const { randomUUID } = require('node:crypto');

// Request/reply channel to the visible WebGL view. Never dispatches robot commands.
function createViewerBridge({ scope, post, timeoutMs = 10000 }) {
  const pending = new Map();
  function cancel(reason = '3D-Anfrage abgebrochen; Ansicht geändert.') {
    for (const request of [...pending.values()]) request.finish(new Error(reason));
  }
  function request(name, args, signal) {
    const current = scope();
    if (!current.visible || current.deviceId !== args.deviceId) return Promise.reject(new Error('Live & 3D oder Positionen & Bahn für das ausgewählte Gerät sichtbar öffnen.'));
    if (signal?.aborted) return Promise.reject(new Error('3D-Anfrage abgebrochen.'));
    const requestId = randomUUID();
    return new Promise((resolve, reject) => {
      const abort = () => finish(new Error('3D-Anfrage abgebrochen.'));
      const timer = setTimeout(() => finish(new Error('3D-Ansicht antwortet nicht (Zeitüberschreitung).')), timeoutMs);
      const finish = (error, result) => {
        if (!pending.delete(requestId)) return;
        clearTimeout(timer); signal?.removeEventListener('abort', abort);
        if (error) { void Promise.resolve().then(() => post({ type: 'viewerCancel', requestId })).catch(() => {}); reject(error); }
        else resolve(result);
      };
      pending.set(requestId, { current, finish });
      signal?.addEventListener('abort', abort, { once: true });
      let delivery;
      try { delivery = post({ type: 'viewerRequest', requestId, name, args, ...current, expiresAt: Date.now() + timeoutMs }); }
      catch (error) { finish(error); return; }
      Promise.resolve(delivery).then(sent => {
        if (sent === false) finish(new Error('3D-Ansicht nicht erreichbar.'));
      }, finish);
    });
  }
  function receive(message) {
    const request = pending.get(message.requestId);
    if (!request) return;
    const current = scope();
    if (!current.visible || current.root !== request.current.root || current.deviceId !== request.current.deviceId || current.epoch !== request.current.epoch || message.root !== current.root || message.deviceId !== current.deviceId) {
      request.finish(new Error('3D-Antwort gehört nicht mehr zur aktuellen Ansicht.')); return;
    }
    request.finish(message.error ? new Error(String(message.error).slice(0, 1000)) : undefined, message.result);
  }
  return { request, receive, cancel, dispose: cancel };
}
module.exports = { createViewerBridge };
