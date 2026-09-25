'use strict';

// One queue for background reads. Due times refer to request starts, not finishes.
// Slow replies reduce the effective rate; requests never overlap or accumulate.
class LivePoller {
  constructor({ busy = () => false, now = Date.now, autoStart = true } = {}) {
    this.busy = busy; this.now = now; this.jobs = new Set(); this.running = false;
    if (autoStart) { this.timer = setInterval(() => { void this.tick(); }, 25); this.timer.unref(); }
  }
  add(job) { this.jobs.add(job); return () => this.jobs.delete(job); }
  async tick() {
    if (this.running || this.busy()) return;
    const now = this.now();
    const next = [...this.jobs].filter(job => job.ready() && job.due() <= now).sort((a, b) => a.due() - b.due())[0];
    if (!next) return;
    this.running = true;
    try { await next.run(); } catch { /* Each reader publishes its error and retry time. */ }
    finally { this.running = false; }
  }
  dispose() { clearInterval(this.timer); this.jobs.clear(); }
}

function pollInterval(value, fallback) {
  return Number.isInteger(value) && value >= 250 && value <= 5000 ? value : fallback;
}
module.exports = { LivePoller, pollInterval };
