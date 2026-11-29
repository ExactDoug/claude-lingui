'use strict';

// One external URL policy for all entry points. Never pass arbitrary
// operating-system protocol handlers or credential-bearing URLs to the shell.
function safeExternalUrl(value) {
  if (typeof value !== 'string' || !value || value.length > 8192 || /[\u0000-\u0020\u007f\\]/.test(value)) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

async function openSafeExternal(shell, value) {
  // Trim surrounding whitespace (e.g. trailing newline from CLI output) before strict validation.
  const url = safeExternalUrl(typeof value === 'string' ? value.trim() : value);
  if (!url) return { ok: false, error: 'Only valid HTTPS URLs are allowed.' };
  try { await shell.openExternal(url); return { ok: true }; }
  catch { return { ok: false, error: 'Unable to open external URL.' }; }
}

// The main process loads the exact application file itself; renderer-initiated
// navigation, redirects, and frames have no legitimate role in these windows.
function lockWindow(win, { openExternal } = {}) {
  const wc = win.webContents;
  wc.on('will-navigate', event => event.preventDefault());
  wc.on('will-frame-navigate', event => event.preventDefault());
  wc.on('will-redirect', event => event.preventDefault());
  wc.on('will-attach-webview', event => event.preventDefault());
  wc.setWindowOpenHandler(({ url }) => {
    if (openExternal && safeExternalUrl(url)) void openExternal(url);
    return { action: 'deny' };
  });
  wc.session.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  wc.session.setPermissionCheckHandler(() => false);
}

module.exports = { safeExternalUrl, openSafeExternal, lockWindow };
