'use strict';

// Renderer-persisted chat state provides consistency, not authorization.
function matchesSessionContext(chat, opts) {
  const absent = value => value == null ? undefined : value;
  return !!chat && chat.cwd === opts.cwd &&
    (chat.model || 'default') === (opts.model || 'default') &&
    (chat.permissionMode || 'ask') === (opts.permissionMode || 'ask') &&
    absent(chat.sessionId) === absent(opts.resumeSessionId) &&
    absent(chat.mode === 'cloud' ? (chat.cloudTarget || chat.sessionId) : undefined) === absent(opts.cloudTarget);
}

// One destruction listener per window; each reservation has its own identity.
class TerminalOwners {
  constructor() {
    this.records = new Map();
    this.windows = new Map();
  }

  has(id) { return this.records.has(id); }
  owns(id, sender) { return this.records.get(id)?.sender === sender; }
  current(record) { return this.records.get(record.id) === record; }

  reserve(id, sender, kill) {
    if (this.has(id) || sender.isDestroyed()) return null;
    let state = this.windows.get(sender);
    if (!state) {
      state = { records: new Set(), destroyed: () => {
        for (const record of [...state.records]) {
          if (this.release(record)) record.kill(record.id);
        }
      } };
      this.windows.set(sender, state);
      sender.once('destroyed', state.destroyed);
    }
    const record = { id, sender, kill };
    state.records.add(record);
    this.records.set(id, record);
    return record;
  }

  release(record) {
    if (!record || !this.current(record)) return false;
    this.records.delete(record.id);
    const state = this.windows.get(record.sender);
    state.records.delete(record);
    if (state.records.size === 0) {
      record.sender.removeListener('destroyed', state.destroyed);
      this.windows.delete(record.sender);
    }
    return true;
  }

  stop(id, sender) {
    const record = this.records.get(id);
    if (!record || record.sender !== sender) return false;
    this.release(record);
    record.kill(id);
    return true;
  }
}
module.exports = { matchesSessionContext, TerminalOwners };
