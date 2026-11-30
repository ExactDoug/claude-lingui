const { app, BrowserWindow, ipcMain, dialog, shell, nativeTheme, globalShortcut } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');
const https = require('https');
const { execFile } = require('child_process');

const { registerWindow, guardedHandle, guardedListener } = require('./ipcSecurity');
const { matchesSessionContext, TerminalOwners } = require('./ipcLifecycle');
const { lockWindow, openSafeExternal } = require('./windowSecurity');
const { Store } = require('./store');
const { SessionManager } = require('./claudeSession');
const { AuthManager } = require('./authManager');
const { TrayManager, notify, DEFAULT_ACCELERATOR } = require('./trayManager');
const cliTools = require('./cliTools');
const { PtyManager } = require('./ptyManager');
const { captureRegion, DEFAULT_SCREENSHOT_ACCELERATOR } = require('./screenshotCapture');
const { showQuickCapture, hideQuickCapture, DEFAULT_QUICKCAPTURE_ACCELERATOR } = require('./quickCapture');

const ICON_PATH = path.join(__dirname, '..', 'build', 'icon.png');

// Must be called before 'ready'. Without it, Electron falls back to an
// auto-generated slug for the Wayland app_id / X11 WM_CLASS — and per
// Electron's own docs, that's what's used to match the app's icon and
// window grouping on Linux. It has to match the installed .desktop file's
// base filename exactly (see packaging/*.desktop and the deb/pacman
// scripts, which both install as claude-lingui.desktop) — confirmed via a
// real KDE Plasma install that the icon doesn't show up without this,
// even with the .desktop file and icon correctly in place and the KDE
// desktop-entry cache freshly rebuilt.
if (process.platform === 'linux') {
  app.setDesktopName('claude-lingui.desktop');
  // Electron's native-Wayland Ozone backend never populates the systray's
  // IconPixmap D-Bus property — confirmed via `busctl --user call ...
  // org.freedesktop.DBus.Properties GetAll` on a KDE Plasma/Wayland session:
  // the tray item registers, its tooltip and menu work, but IconPixmap is
  // entirely absent from the property set, so the tray icon renders blank
  // (empty reserved space, name still shows on hover). Forcing XWayland
  // restores it — same workaround most other Electron apps rely on for
  // Linux tray icons.
  app.commandLine.appendSwitch('ozone-platform-hint', 'x11');
}

/** @type {Set<BrowserWindow>} every open app window — sessions are shared across all of them. */
const windows = new Set();
/** The window that hides-to-tray on close instead of quitting; secondary ("New Window") windows just close normally. */
let primaryWindow = null;
let store = null;
let tray = null;
let isQuitting = false;
const manager = new SessionManager();
const authManager = new AuthManager();
const ptyManager = new PtyManager();
const terminalOwners = new TerminalOwners();

const CLAUDE_BIN = process.env.CLAUDE_LINGUI_BIN || 'claude';

function anyWindowFocused() {
  for (const w of windows) if (!w.isDestroyed() && w.isFocused()) return true;
  return false;
}

/** Sends to every open window — a window with no state for `localId` just ignores the event (handleSessionEvent bails on an unknown chat). */
function broadcast(channel, payload) {
  for (const w of windows) {
    if (!w.isDestroyed()) w.webContents.send(channel, payload);
  }
}

function saveWindowBounds(win) {
  if (win !== primaryWindow || win.isDestroyed()) return;
  store.setSettings({ windowBounds: win.getBounds() });
}

function createWindow({ isPrimary = false } = {}) {
  const bounds = isPrimary && store.getSettings().windowBounds;
  const offset = windows.size * 28;

  const win = new BrowserWindow({
    width: (bounds && bounds.width) || 1280,
    height: (bounds && bounds.height) || 820,
    x: bounds ? bounds.x : undefined,
    y: bounds ? bounds.y : undefined,
    minWidth: 760,
    minHeight: 480,
    // Packaged builds get their icon from electron-builder (desktop file +
    // hicolor theme); this covers the window/taskbar icon for `npm start`
    // dev runs, where nothing else points at build/icon.png.
    icon: ICON_PATH,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1b1a19' : '#faf8f5',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
    },
  });

  if (!bounds && !isPrimary) win.setPosition(win.getPosition()[0] + offset, win.getPosition()[1] + offset);

  windows.add(win);
  if (isPrimary) primaryWindow = win;

  registerWindow(win, 'main');
  lockWindow(win, { openExternal: url => openSafeExternal(shell, url) });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));

  win.webContents.on('console-message', (_evt, level, message, line, sourceId) => {
    if (level >= 2) console.error(`[renderer] ${message} (${sourceId}:${line})`);
  });
  win.webContents.on('render-process-gone', (_evt, details) => {
    console.error('[renderer] process gone:', details);
  });
  win.webContents.on('found-in-page', (_evt, result) => {
    win.webContents.send('find:result', result);
  });

  // Dev helper: LINGUI_SCREENSHOT_PATH=/tmp/x.png electron . takes one
  // startup screenshot and quits — handy for visually checking a change
  // without needing a full display session.
  if (isPrimary && process.env.LINGUI_SCREENSHOT_PATH) {
    win.webContents.once('did-finish-load', () => {
      setTimeout(async () => {
        const img = await win.webContents.capturePage();
        fs.writeFileSync(process.env.LINGUI_SCREENSHOT_PATH, img.toPNG());
        app.quit();
      }, 600);
    });
  }

  if (isPrimary) {
    let boundsTimer = null;
    const scheduleSaveBounds = () => {
      clearTimeout(boundsTimer);
      boundsTimer = setTimeout(() => saveWindowBounds(win), 400);
    };
    win.on('resize', scheduleSaveBounds);
    win.on('move', scheduleSaveBounds);

    // The app (and any running Claude sessions) keeps going in the tray —
    // same as Slack/Discord. Tray → Quit (or a real app-level quit) is what
    // actually exits. Secondary windows close normally (see below).
    win.on('close', (event) => {
      if (!isQuitting) {
        event.preventDefault();
        win.hide();
      }
    });
  }

  win.on('closed', () => {
    windows.delete(win);
    if (win === primaryWindow) primaryWindow = null;
  });

  return win;
}

app.whenReady().then(() => {
  store = new Store(app);
  createWindow({ isPrimary: true });

  tray = new TrayManager({
    iconPath: ICON_PATH,
    getWindow: () => primaryWindow,
    onNewChat: () => primaryWindow && primaryWindow.webContents.send('tray:new-chat', null),
  });
  tray.init();
  const settings = store.getSettings();
  if (settings.trayHotkey !== null) tray.setHotkey(settings.trayHotkey || DEFAULT_ACCELERATOR);
  if (settings.screenshotHotkey !== null) registerScreenshotHotkey(settings.screenshotHotkey || DEFAULT_SCREENSHOT_ACCELERATOR);
  if (settings.quickCaptureHotkey !== null) registerQuickCaptureHotkey(settings.quickCaptureHotkey || DEFAULT_QUICKCAPTURE_ACCELERATOR);

  app.on('activate', () => {
    if (windows.size === 0) createWindow({ isPrimary: true });
    else if (primaryWindow) tray.showWindow();
  });
});

app.on('window-all-closed', () => {
  manager.destroyAll();
  authManager.cancelLogin();
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  isQuitting = true;
  manager.destroyAll();
  authManager.cancelLogin();
  ptyManager.killAll();
  if (tray) tray.destroy();
});

// ---------------------------------------------------------------------------
// CLI availability check
// ---------------------------------------------------------------------------

guardedHandle(ipcMain, 'cli:check', () => {
  return new Promise((resolve) => {
    execFile(CLAUDE_BIN, ['--version'], { timeout: 10000 }, (err, stdout) => {
      if (err) {
        resolve({ ok: false, error: err.code === 'ENOENT' ? 'not-found' : String(err.message || err) });
      } else {
        resolve({ ok: true, version: stdout.trim() });
      }
    });
  });
});

// ---------------------------------------------------------------------------
// Native Claude account login (`claude auth ...`)
// ---------------------------------------------------------------------------

guardedHandle(ipcMain, 'auth:status', () => authManager.status());

guardedHandle(ipcMain, 'auth:logout', () => authManager.logout());

guardedHandle(ipcMain, 'auth:login-start', (_evt, method) => {
  authManager.startLogin(method, {
    onOutput: (chunk) => broadcast('auth:login-output', chunk),
    onError: (message) => broadcast('auth:login-error', message),
    onExit: (info) => broadcast('auth:login-exit', info),
  });
  return { ok: true };
});

guardedHandle(ipcMain, 'auth:login-submit-code', (_evt, code) => ({ ok: authManager.submitCode(code) }));

guardedHandle(ipcMain, 'auth:login-cancel', () => {
  authManager.cancelLogin();
  return { ok: true };
});

// ---------------------------------------------------------------------------
// Filesystem / dialogs
// ---------------------------------------------------------------------------

guardedHandle(ipcMain, 'fs:home-dir', () => os.homedir());

// Only ever used for the https:// sign-in URL `claude auth login` prints —
// reject anything else so renderer-side text can't be turned into an
// arbitrary-scheme shell.openExternal call.
guardedHandle(ipcMain, 'shell:open-external', (_evt, url) => openSafeExternal(shell, url));

guardedHandle(ipcMain, 'shell:open-path', async (_evt, filePath) => {
  const err = await shell.openPath(filePath);
  return err ? { ok: false, error: err } : { ok: true };
});

guardedHandle(ipcMain, 'shell:show-in-folder', (_evt, filePath) => {
  shell.showItemInFolder(filePath);
  return { ok: true };
});

guardedHandle(ipcMain, 'dialog:choose-directory', async (evt, defaultPath) => {
  const win = BrowserWindow.fromWebContents(evt.sender);
  const result = await dialog.showOpenDialog(win, {
    properties: ['openDirectory', 'createDirectory'],
    defaultPath: defaultPath || os.homedir(),
    title: 'Choose a working directory for Claude',
  });
  if (result.canceled || !result.filePaths.length) return null;
  return result.filePaths[0];
});

// Creates <parentDir>/<name> (idempotent — a no-op if it already exists as a
// directory) for the "New project" flow. `name` is sanitized to a plain
// path segment so it can't escape parentDir via "../" or an absolute path.
guardedHandle(ipcMain, 'project:create-directory', (_evt, { parentDir, name }) => {
  const safeName = String(name || '').trim().replace(/[\/\\]+/g, '-').replace(/^\.+/, '');
  if (!parentDir || !safeName) {
    return { ok: false, error: 'A project name and location are required.' };
  }
  const fullPath = path.join(parentDir, safeName);
  try {
    const existing = fs.existsSync(fullPath) ? fs.statSync(fullPath) : null;
    if (existing && !existing.isDirectory()) {
      return { ok: false, error: `${fullPath} already exists and isn't a folder.` };
    }
    fs.mkdirSync(fullPath, { recursive: true });
    return { ok: true, path: fullPath };
  } catch (err) {
    return { ok: false, error: String(err.message || err) };
  }
});

// ---------------------------------------------------------------------------
// Persistent store (settings + chat history)
// ---------------------------------------------------------------------------

guardedHandle(ipcMain, 'store:get-settings', () => store.getSettings());
guardedHandle(ipcMain, 'store:set-settings', (_evt, patch) => store.setSettings(patch));
guardedHandle(ipcMain, 'store:list-chats', () => store.listChats());
guardedHandle(ipcMain, 'store:get-chat', (_evt, id) => store.getChat(id));
guardedHandle(ipcMain, 'store:upsert-chat', (_evt, chat) => store.upsertChat(chat));
guardedHandle(ipcMain, 'store:delete-chat', (_evt, id) => {
  manager.destroy(id);
  store.deleteChat(id);
});

// ---------------------------------------------------------------------------
// Claude session lifecycle
// ---------------------------------------------------------------------------

guardedHandle(ipcMain, 'session:has-active', (_evt, localId) => manager.has(localId));

guardedHandle(ipcMain, 'session:send', (evt, { localId, text, opts }) => {
  const chat = store.getChat(localId);
  if (!matchesSessionContext(chat, opts)) return { ok: false, error: 'Invalid chat/session context.' };
  if (opts && opts.cloudTarget) {
    manager.sendCloud(localId, text, opts, {
      onEvent: (evt) => broadcast('session:event', { localId, evt }),
      onSpawnError: (message) => broadcast('session:spawn-error', { localId, message }),
    });
    return { ok: true };
  }

  if (!manager.has(localId)) {
    // Renderer confirmation is not an authorization boundary.
    if (opts.permissionMode === 'bypassPermissions') {
      const win = BrowserWindow.fromWebContents(evt.sender);
      if (!win || win.isDestroyed() || dialog.showMessageBoxSync(win, {
        type: 'warning', title: 'Confirm full access',
        message: 'Allow Claude to run commands and edit files without approval?',
        detail: opts.cwd, buttons: ['Cancel', 'Allow full access'],
        defaultId: 0, cancelId: 0, noLink: true,
      }) !== 1) return { ok: false, error: 'Full access was not authorized.' };
    }
    manager.create(localId, opts, {
      onEvent: (evt) => {
        broadcast('session:event', { localId, evt });
        // A turn just finished — let the user know if they've tabbed away,
        // same as any chat app. Skipped while some window has focus so it
        // doesn't nag someone who's already watching it happen.
        if (evt.type === 'result' && !anyWindowFocused()) {
          const label = opts && opts.cwd ? path.basename(opts.cwd) : 'Claude';
          const isError = evt.subtype && evt.subtype !== 'success';
          notify({
            title: isError ? `${label} — stopped` : `${label} — done`,
            body: isError ? evt.subtype : evt.result ? String(evt.result).slice(0, 200) : 'Turn complete.',
            icon: ICON_PATH,
            onClick: () => {
              tray && tray.showWindow();
              broadcast('chat:focus-request', localId);
            },
          });
        }
      },
      onRawLine: (line) => broadcast('session:raw-line', { localId, line }),
      onStderr: (chunk) => broadcast('session:stderr', { localId, chunk }),
      onSpawnError: (message) => broadcast('session:spawn-error', { localId, message }),
      onPermissionRequest: (req) => {
        broadcast('session:permission-request', { localId, req });
        if (!anyWindowFocused()) {
          const label = opts && opts.cwd ? path.basename(opts.cwd) : 'Claude';
          notify({
            title: `${label} — needs your OK`,
            body: `Wants to use ${req.toolName}`,
            icon: ICON_PATH,
            onClick: () => {
              tray && tray.showWindow();
              broadcast('chat:focus-request', localId);
            },
          });
        }
      },
      onExit: (info) => broadcast('session:exit', { localId, info }),
    });
    // Give the process a tick to attach stdin before writing. Writing
    // immediately after spawn() is safe in Node (stdin is buffered), so we
    // send right away rather than waiting on the init event.
  }
  try {
    manager.send(localId, text, opts && opts.attachments);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: String(err.message || err) };
  }
});

guardedHandle(ipcMain, 'session:stop', (_evt, localId) => {
  manager.stop(localId);
  return { ok: true };
});

guardedHandle(ipcMain, 'session:permission-respond', (_evt, { localId, requestId, decision, extra }) => ({
  ok: manager.has(localId) && manager.respondPermission(localId, requestId, decision, extra),
}));

// ---------------------------------------------------------------------------
// Tray hotkey
// ---------------------------------------------------------------------------

guardedHandle(ipcMain, 'tray:set-hotkey', (_evt, accelerator) => {
  store.setSettings({ trayHotkey: accelerator || null });
  return tray ? tray.setHotkey(accelerator) : { ok: true };
});

// ---------------------------------------------------------------------------
// Screen-region screenshot capture
// ---------------------------------------------------------------------------

let screenshotAccelerator = null;

function registerScreenshotHotkey(accelerator) {
  if (screenshotAccelerator) {
    globalShortcut.unregister(screenshotAccelerator);
    screenshotAccelerator = null;
  }
  if (!accelerator) return { ok: true };
  const ok = globalShortcut.register(accelerator, () => runScreenshotCapture());
  if (ok) screenshotAccelerator = accelerator;
  return { ok, error: ok ? null : `Couldn't register "${accelerator}" — it may already be in use by another app.` };
}

// Used by the global hotkey, which has no renderer waiting on an IPC
// response — the result is pushed to whichever window we captured for once
// it's ready, instead of returned from an invoke().
async function runScreenshotCapture(preferredWindow) {
  const win = preferredWindow || primaryWindow || [...windows][0] || null;
  const result = await captureRegion(win);
  if (result && result.ok) {
    const target = win && !win.isDestroyed() ? win : primaryWindow;
    if (target && !target.isDestroyed()) {
      target.show();
      target.focus();
      target.webContents.send('screenshot:captured', result.dataUrl);
    }
  }
  return result;
}

guardedHandle(ipcMain, 'screenshot:capture', (evt) => {
  const win = BrowserWindow.fromWebContents(evt.sender);
  return captureRegion(win);
});

guardedHandle(ipcMain, 'screenshot:set-hotkey', (_evt, accelerator) => {
  store.setSettings({ screenshotHotkey: accelerator || null });
  return registerScreenshotHotkey(accelerator);
});

// ---------------------------------------------------------------------------
// Global quick-capture prompt bar
// ---------------------------------------------------------------------------

let quickCaptureAccelerator = null;

function registerQuickCaptureHotkey(accelerator) {
  if (quickCaptureAccelerator) {
    globalShortcut.unregister(quickCaptureAccelerator);
    quickCaptureAccelerator = null;
  }
  if (!accelerator) return { ok: true };
  const ok = globalShortcut.register(accelerator, () => showQuickCapture());
  if (ok) quickCaptureAccelerator = accelerator;
  return { ok, error: ok ? null : `Couldn't register "${accelerator}" — it may already be in use by another app.` };
}

guardedHandle(ipcMain, 'quickcapture:set-hotkey', (_evt, accelerator) => {
  store.setSettings({ quickCaptureHotkey: accelerator || null });
  return registerQuickCaptureHotkey(accelerator);
});

// The popup window only collects text — the primary window's renderer
// already owns chat creation/session-send, so we just forward it there.
ipcMain.on('quickcapture:submit', guardedListener('quickcapture:submit', (_evt, text) => {
  hideQuickCapture();
  if (primaryWindow && !primaryWindow.isDestroyed()) primaryWindow.webContents.send('quickcapture:run', text);
}));

ipcMain.on('quickcapture:cancel', guardedListener('quickcapture:cancel', () => hideQuickCapture()));

// ---------------------------------------------------------------------------
// @-mention file listing, CLAUDE.md editor, chat export
// ---------------------------------------------------------------------------

const IGNORED_DIR_NAMES = new Set(['.git', 'node_modules', '.venv', '__pycache__', 'dist', 'build', '.next', 'target']);

// Flat, depth-limited file listing under `root` for @-mention autocomplete.
// Deliberately simple (no .gitignore parsing) and capped hard so a huge repo
// can't stall the picker or balloon memory.
guardedHandle(ipcMain, 'fs:list-files', (_evt, root) => {
  const results = [];
  const MAX_RESULTS = 2000;
  function walk(dir, depth) {
    if (results.length >= MAX_RESULTS || depth > 6) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (results.length >= MAX_RESULTS) return;
      if (entry.name.startsWith('.') && entry.name !== '.') continue;
      if (entry.isDirectory()) {
        if (IGNORED_DIR_NAMES.has(entry.name)) continue;
        walk(path.join(dir, entry.name), depth + 1);
      } else if (entry.isFile()) {
        results.push(path.relative(root, path.join(dir, entry.name)));
      }
    }
  }
  try {
    walk(root, 0);
  } catch {
    // best-effort
  }
  return results;
});

guardedHandle(ipcMain, 'fs:read-claude-md', (_evt, cwd) => {
  const file = path.join(cwd, 'CLAUDE.md');
  try {
    return { ok: true, text: fs.readFileSync(file, 'utf-8'), exists: true };
  } catch (err) {
    if (err.code === 'ENOENT') return { ok: true, text: '', exists: false };
    return { ok: false, error: String(err.message || err) };
  }
});

guardedHandle(ipcMain, 'fs:write-claude-md', (_evt, { cwd, text }) => {
  try {
    fs.writeFileSync(path.join(cwd, 'CLAUDE.md'), text, 'utf-8');
    return { ok: true };
  } catch (err) {
    return { ok: false, error: String(err.message || err) };
  }
});

// Undoes one past Edit tool call by swapping its new_string back to
// old_string — the same anchor-text approach the Edit tool itself uses, just
// run in reverse. Fails loudly (rather than guessing) if the file has since
// changed enough that new_string no longer appears exactly once.
guardedHandle(ipcMain, 'fs:revert-edit', (_evt, { filePath, oldString, newString }) => {
  try {
    const content = fs.readFileSync(filePath, 'utf-8');
    const firstIdx = content.indexOf(newString);
    if (firstIdx === -1) {
      return { ok: false, error: 'That text is no longer in the file — it may have changed since this edit.' };
    }
    if (content.indexOf(newString, firstIdx + 1) !== -1) {
      return { ok: false, error: 'That text now appears more than once in the file — revert manually to avoid touching the wrong spot.' };
    }
    const reverted = content.slice(0, firstIdx) + oldString + content.slice(firstIdx + newString.length);
    fs.writeFileSync(filePath, reverted, 'utf-8');
    return { ok: true };
  } catch (err) {
    return { ok: false, error: String(err.message || err) };
  }
});

guardedHandle(ipcMain, 'dialog:export-chat', async (evt, { defaultName, markdown }) => {
  const win = BrowserWindow.fromWebContents(evt.sender);
  const result = await dialog.showSaveDialog(win, {
    title: 'Export chat',
    defaultPath: defaultName,
    filters: [{ name: 'Markdown', extensions: ['md'] }],
  });
  if (result.canceled || !result.filePath) return { ok: false, canceled: true };
  try {
    fs.writeFileSync(result.filePath, markdown, 'utf-8');
    return { ok: true, path: result.filePath };
  } catch (err) {
    return { ok: false, error: String(err.message || err) };
  }
});

// ---------------------------------------------------------------------------
// Tools panel: MCP servers, plugins, and the machine-wide agents list
// ---------------------------------------------------------------------------

guardedHandle(ipcMain, 'tools:mcp-list', () => cliTools.mcp.list());
guardedHandle(ipcMain, 'tools:mcp-add', (_evt, { name, json, scope }) => cliTools.mcp.addJson(name, json, scope));
guardedHandle(ipcMain, 'tools:mcp-remove', (_evt, name) => cliTools.mcp.remove(name));

guardedHandle(ipcMain, 'tools:plugin-list', () => cliTools.plugins.list());
guardedHandle(ipcMain, 'tools:plugin-enable', (_evt, name) => cliTools.plugins.enable(name));
guardedHandle(ipcMain, 'tools:plugin-disable', (_evt, name) => cliTools.plugins.disable(name));

guardedHandle(ipcMain, 'tools:agents-list', () => cliTools.agents.list());
guardedHandle(ipcMain, 'tools:agents-stop', (_evt, id) => cliTools.agents.stop(id));
guardedHandle(ipcMain, 'tools:agents-remove', (_evt, id) => cliTools.agents.remove(id));

guardedHandle(ipcMain, 'tools:project-sessions', (_evt, cwd) => cliTools.listProjectSessions(cwd));

// ---------------------------------------------------------------------------
// Live HTML preview — a separate, unsandboxed-by-CSP window (see the
// renderer-side comment on openPreview for why this isn't an in-app iframe).
// ---------------------------------------------------------------------------

guardedHandle(ipcMain, 'preview:open', (_evt, { title, html }) => {
  const win = new BrowserWindow({
    width: 900,
    height: 700,
    title: title || 'Preview',
    icon: ICON_PATH,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });
  lockWindow(win);
  win.setMenuBarVisibility(false);
  win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(String(html || '')));
  return { ok: true };
});

// ---------------------------------------------------------------------------
// In-chat find — thin wrapper over Chromium's own find-in-page, scoped to
// whichever window's renderer asked (each chat view lives in one window).
// ---------------------------------------------------------------------------

guardedHandle(ipcMain, 'find:start', (evt, { text, forward, findNext }) => {
  const win = BrowserWindow.fromWebContents(evt.sender);
  if (!win || !text) return { ok: false };
  win.webContents.findInPage(text, { forward, findNext });
  return { ok: true };
});

guardedHandle(ipcMain, 'find:stop', (evt) => {
  const win = BrowserWindow.fromWebContents(evt.sender);
  if (win) win.webContents.stopFindInPage('clearSelection');
  return { ok: true };
});

// ---------------------------------------------------------------------------
// Extra windows ("open chat in a new window")
// ---------------------------------------------------------------------------

guardedHandle(ipcMain, 'window:new', () => {
  createWindow({ isPrimary: false });
  return { ok: true };
});

// ---------------------------------------------------------------------------
// Launch on login — Electron's app.setLoginItemSettings is darwin/win32 only
// (its own type declarations say so); Linux needs a hand-written XDG
// autostart .desktop file instead.
// ---------------------------------------------------------------------------

const autostartDesktopPath = path.join(os.homedir(), '.config', 'autostart', 'claude-lingui.desktop');

function getLinuxAutostart() {
  return fs.existsSync(autostartDesktopPath);
}

function setLinuxAutostart(enabled) {
  if (!enabled) {
    try {
      fs.unlinkSync(autostartDesktopPath);
    } catch {
      // already absent
    }
    return;
  }
  // Dev runs (`npx electron .`) need the app path passed explicitly; a
  // packaged install's execPath alone is the whole app.
  const exec = app.isPackaged ? `"${process.execPath}"` : `"${process.execPath}" "${app.getAppPath()}"`;
  const contents = ['[Desktop Entry]', 'Type=Application', 'Name=Claude LinGUI', `Exec=${exec}`, 'Icon=claude-lingui', 'Terminal=false', 'X-GNOME-Autostart-enabled=true', ''].join('\n');
  fs.mkdirSync(path.dirname(autostartDesktopPath), { recursive: true });
  fs.writeFileSync(autostartDesktopPath, contents, 'utf-8');
}

guardedHandle(ipcMain, 'app:get-login-item', () => {
  if (process.platform === 'linux') return { openAtLogin: getLinuxAutostart() };
  return { openAtLogin: app.getLoginItemSettings().openAtLogin };
});

guardedHandle(ipcMain, 'app:set-login-item', (_evt, openAtLogin) => {
  if (process.platform === 'linux') setLinuxAutostart(!!openAtLogin);
  else app.setLoginItemSettings({ openAtLogin: !!openAtLogin });
  return { ok: true };
});

// ---------------------------------------------------------------------------
// Update check — reads the GitHub repo slug from package.json's
// "repository" field (empty until this project is actually published), and
// compares its latest release tag against the running version.
// ---------------------------------------------------------------------------

guardedHandle(ipcMain, 'app:check-update', () => {
  return new Promise((resolve) => {
    let pkg;
    try {
      pkg = require('../package.json');
    } catch {
      resolve({ ok: false, error: "Couldn't read package.json." });
      return;
    }
    const repoUrl = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository && pkg.repository.url;
    const match = repoUrl && repoUrl.match(/github\.com[:/]+([^/]+)\/([^/.]+)/);
    if (!match) {
      resolve({ ok: false, error: 'No GitHub repository configured yet.' });
      return;
    }
    const [, owner, repo] = match;
    const req = https.request(
      { hostname: 'api.github.com', path: `/repos/${owner}/${repo}/releases/latest`, headers: { 'User-Agent': 'claude-lingui' }, timeout: 8000 },
      (res) => {
        let body = '';
        res.on('data', (chunk) => (body += chunk));
        res.on('end', () => {
          if (res.statusCode !== 200) {
            resolve({ ok: false, error: `GitHub returned ${res.statusCode}.` });
            return;
          }
          try {
            const data = JSON.parse(body);
            const latest = String(data.tag_name || '').replace(/^v/, '');
            const current = pkg.version;
            resolve({ ok: true, current, latest, url: data.html_url, hasUpdate: latest && latest !== current });
          } catch {
            resolve({ ok: false, error: "Couldn't parse GitHub's response." });
          }
        });
      }
    );
    req.on('error', (err) => resolve({ ok: false, error: String(err.message || err) }));
    req.on('timeout', () => req.destroy(new Error('Timed out reaching GitHub.')));
    req.end();
  });
});

// ---------------------------------------------------------------------------
// Embedded terminal — a real pty running `claude`, for things a headless
// `-p` session structurally can't do: attaching to a background session,
// and anything that needs a genuine interactive TTY (Remote Control,
// /rewind, and any other terminal-only feature all just work here, native,
// because it IS a real terminal).
// ---------------------------------------------------------------------------

guardedHandle(ipcMain, 'terminal:start', (evt, { id, mode, targetId, cwd, cols, rows }) => {
  const win = BrowserWindow.fromWebContents(evt.sender);
  if (terminalOwners.has(id) || (mode === 'attach' && !targetId)) return { ok: false, error: 'Invalid terminal session.' };
  let args;
  if (mode === 'attach') args = ['attach', targetId];
  else if (mode === 'remote-control') args = ['--remote-control'];
  else args = [];

  const record = terminalOwners.reserve(id, evt.sender, terminalId => ptyManager.kill(terminalId));
  if (!record) return { ok: false, error: 'Invalid terminal session.' };
  try {
    const proc = ptyManager.spawn(
      id,
      { command: CLAUDE_BIN, args, cwd: cwd || os.homedir(), cols, rows },
      {
        onData: (data) => terminalOwners.current(record) && win && !win.isDestroyed() && win.webContents.send('terminal:data', { id, data }),
        onExit: (info) => {
          if (terminalOwners.release(record) && win && !win.isDestroyed()) win.webContents.send('terminal:exit', { id, info });
        },
      }
    );
    if (!proc) {
      terminalOwners.release(record);
      return { ok: false, error: 'Terminal process failed to start.' };
    }
    return { ok: true };
  } catch (err) {
    if (terminalOwners.release(record)) ptyManager.kill(id);
    return { ok: false, error: String(err.message || err) };
  }
});

guardedHandle(ipcMain, 'terminal:write', (evt, { id, data }) => {
  if (!terminalOwners.owns(id, evt.sender)) return { ok: false, error: 'Invalid terminal owner.' };
  ptyManager.write(id, data);
  return { ok: true };
});

guardedHandle(ipcMain, 'terminal:resize', (evt, { id, cols, rows }) => {
  if (!terminalOwners.owns(id, evt.sender)) return { ok: false, error: 'Invalid terminal owner.' };
  ptyManager.resize(id, cols, rows);
  return { ok: true };
});

guardedHandle(ipcMain, 'terminal:stop', (evt, id) => {
  if (!terminalOwners.stop(id, evt.sender)) return { ok: false, error: 'Invalid terminal owner.' };
  return { ok: true };
});
