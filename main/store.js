// Small JSON-file persistence layer for app settings and chat history.
// Lives entirely on disk under Electron's userData directory — nothing
// leaves the machine.

const fs = require('fs');
const path = require('path');

const VALID_MODES = ['ask', 'default', 'acceptEdits', 'plan'];

// Only remove the derived field on chat blocks, not identically named
// properties inside tool input or user-authored content.
function stripRenderedHtml(chat) {
  if (!chat || !Array.isArray(chat.blocks)) return chat;
  return { ...chat, blocks: chat.blocks.map(block => {
    if (!block || typeof block !== 'object' || !Object.hasOwn(block, '_renderedHtml')) return block;
    const { _renderedHtml, ...source } = block;
    return source;
  }) };
}

class Store {
  constructor(app) {
    this.dir = app.getPath('userData');
    this.file = path.join(this.dir, 'lingui-data.json');
    this.data = this._load();
  }

  _load() {
    try {
      const raw = fs.readFileSync(this.file, 'utf-8');
      const data = JSON.parse(raw);
      if (!data || typeof data !== 'object' || Array.isArray(data)) return { settings: {}, chats: {} };
      const chats = data.chats && typeof data.chats === 'object' && !Array.isArray(data.chats) ? data.chats : {};
      data.chats = Object.fromEntries(Object.entries(chats).map(([id, chat]) => [id, stripRenderedHtml(chat)]));
      return this._normalizeLegacyModes(data);
    } catch {
      return { settings: {}, chats: {} };
    }
  }

  // Legacy data may hold bypassPermissions (or other removed modes). Fall back
  // to 'ask' so those chats still pass IPC validation instead of getting stuck.
  _normalizeLegacyModes(data) {
    if (!data || typeof data !== 'object') return { settings: {}, chats: {} };
    if (!data.settings || typeof data.settings !== 'object') data.settings = {};
    if (!data.chats || typeof data.chats !== 'object') data.chats = {};
    let migrated = false;
    const bad = (m) => m !== undefined && m !== null && !VALID_MODES.includes(m);
    if (bad(data.settings.lastPermissionMode)) {
      data.settings.lastPermissionMode = 'ask';
      migrated = true;
    }
    for (const chat of Object.values(data.chats)) {
      if (chat && typeof chat === 'object' && bad(chat.permissionMode)) {
        chat.permissionMode = 'ask';
        migrated = true;
      }
    }
    if (migrated) data.settings.legacyPermissionModeMigrated = true;
    return data;
  }

  _save() {
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(this.data, null, 2), 'utf-8');
    } catch (err) {
      console.error('Failed to persist store:', err);
    }
  }

  getSettings() {
    return this.data.settings || {};
  }

  setSettings(patch) {
    this.data.settings = { ...this.data.settings, ...patch };
    this._save();
    return this.data.settings;
  }

  listChats() {
    return Object.values(this.data.chats || {}).sort(
      (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)
    );
  }

  getChat(id) {
    return this.data.chats[id] || null;
  }

  upsertChat(chat) {
    this.data.chats[chat.id] = stripRenderedHtml({ ...this.data.chats[chat.id], ...chat, updatedAt: Date.now() });
    this._save();
    return this.data.chats[chat.id];
  }

  deleteChat(id) {
    delete this.data.chats[id];
    this._save();
  }
}

module.exports = { Store };
