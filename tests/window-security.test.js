const test = require('node:test');
const assert = require('node:assert/strict');
const { safeExternalUrl, openSafeExternal, lockWindow } = require('../main/windowSecurity');

test('external URLs are restricted to valid HTTPS', async () => {
  for (const url of ['http://example.com', 'file:///tmp/a', 'javascript:alert(1)', 'data:text/html,a', 'https://user:pass@example.com', 'https://example.com\\bad', 'https://', null, ' https://example.com']) assert.equal(safeExternalUrl(url), null);
  const calls = [];
  const shell = { openExternal: async url => calls.push(url) };
  assert.equal((await openSafeExternal(shell, 'https://example.com/path')).ok, true);
  assert.equal((await openSafeExternal(shell, 'file:///tmp/a')).ok, false);
  assert.deepEqual(calls, ['https://example.com/path']);
});
test('openSafeExternal trims surrounding whitespace but rejects embedded whitespace', async () => {
  const calls = [];
  const shell = { openExternal: async url => calls.push(url) };
  assert.equal((await openSafeExternal(shell, '  https://example.com/login\n')).ok, true);
  assert.equal((await openSafeExternal(shell, 'https://example.com/a b')).ok, false);
  assert.equal((await openSafeExternal(shell, ' file:///tmp/a\n')).ok, false);
  assert.deepEqual(calls, ['https://example.com/login']);
});
test('navigation, redirects, frames, webviews and permissions are denied', () => {
  const handlers = {};
  const session = { setPermissionRequestHandler(fn) { handlers.request = fn; }, setPermissionCheckHandler(fn) { handlers.check = fn; } };
  const wc = { session, on(name, fn) { handlers[name] = fn; }, setWindowOpenHandler(fn) { handlers.popup = fn; } };
  const urls = [];
  lockWindow({ webContents: wc }, { openExternal: url => urls.push(url) });
  for (const name of ['will-navigate', 'will-frame-navigate', 'will-redirect', 'will-attach-webview']) {
    let denied = false; handlers[name]({ preventDefault() { denied = true; } }); assert.equal(denied, true);
  }
  assert.deepEqual(handlers.popup({ url: 'file:///tmp/a' }), { action: 'deny' });
  assert.deepEqual(handlers.popup({ url: 'https://example.com' }), { action: 'deny' });
  assert.deepEqual(urls, ['https://example.com']);
  assert.equal(handlers.check(), false);
  handlers.request(null, 'media', allowed => assert.equal(allowed, false));
});
