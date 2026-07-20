'use strict';

class RefreshState {
  constructor() {
    this.initialized = false;
    this.pending = undefined;
  }

  refresh(operation) {
    if (this.pending) return this.pending;
    this.pending = Promise.resolve().then(operation).then(result => {
      this.initialized = true;
      return result;
    }).finally(() => { this.pending = undefined; });
    return this.pending;
  }

  ensureReady(operation) {
    if (this.pending) return this.pending;
    if (this.initialized) return Promise.resolve();
    return this.refresh(operation);
  }
}

module.exports = { RefreshState };
