const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Store } = require('../main/store');

function storeWith(data) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lingui-store-'));
  if (data !== undefined) fs.writeFileSync(path.join(dir, 'lingui-data.json'), typeof data === 'string' ? data : JSON.stringify(data));
  return new Store({ getPath: () => dir });
}

test('legacy bypassPermissions chats and settings migrate to ask and set the flag', () => {
  const s = storeWith({
    settings: { lastPermissionMode: 'bypassPermissions' },
    chats: {
      a: { id: 'a', permissionMode: 'bypassPermissions' },
      b: { id: 'b', permissionMode: 'plan' },
      c: { id: 'c' },
    },
  });
  assert.equal(s.getSettings().lastPermissionMode, 'ask');
  assert.equal(s.getChat('a').permissionMode, 'ask');
  assert.equal(s.getChat('b').permissionMode, 'plan');
  assert.equal(s.getChat('c').permissionMode, undefined);
  assert.equal(s.getSettings().legacyPermissionModeMigrated, true);
});

test('valid modes are untouched and no migration flag is set', () => {
  const s = storeWith({
    settings: { lastPermissionMode: 'acceptEdits' },
    chats: { a: { id: 'a', permissionMode: 'default' } },
  });
  assert.equal(s.getSettings().lastPermissionMode, 'acceptEdits');
  assert.equal(s.getChat('a').permissionMode, 'default');
  assert.equal(s.getSettings().legacyPermissionModeMigrated, undefined);
});

test('missing or malformed store file yields empty defaults', () => {
  for (const input of [undefined, 'not json', 'null']) {
    const s = storeWith(input);
    assert.deepEqual(s.listChats(), []);
    assert.equal(s.getSettings().legacyPermissionModeMigrated, undefined);
  }
});
