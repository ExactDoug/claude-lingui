// Global quick-capture prompt bar (Spotlight/Raycast-style): a small
// borderless always-on-top window that pops up from anywhere via a global
// hotkey. The window itself only collects the text — submitting it forwards
// to the primary window's renderer, which does the actual chat creation and
// session send (all of that logic already lives there), so the result shows
// up as a normal chat in the sidebar and a "turn finished" notification
// fires the same way it does for any background chat.

const { BrowserWindow, screen } = require('electron');
const path = require('path');
const { registerWindow } = require('./ipcSecurity');
const { lockWindow } = require('./windowSecurity');

const DEFAULT_QUICKCAPTURE_ACCELERATOR = 'Control+Alt+K';
const WIDTH = 640;
const HEIGHT = 76;

let popup = null;

function getOrCreatePopup() {
  if (popup && !popup.isDestroyed()) return popup;
  popup = new BrowserWindow({
    width: WIDTH,
    height: HEIGHT,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    show: false,
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, 'quickCapturePreload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  popup.setAlwaysOnTop(true, 'screen-saver');
  registerWindow(popup, 'quickcapture');
  lockWindow(popup);
  popup.loadFile(path.join(__dirname, '..', 'renderer', 'quickcapture.html'));
  popup.on('blur', () => hideQuickCapture());
  popup.on('closed', () => {
    popup = null;
  });
  return popup;
}

function showQuickCapture() {
  const win = getOrCreatePopup();
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const x = Math.round(display.bounds.x + (display.bounds.width - WIDTH) / 2);
  const y = Math.round(display.bounds.y + display.bounds.height * 0.25);
  win.setPosition(x, y);
  win.show();
  win.focus();
  win.webContents.send('quickcapture:shown');
}

function hideQuickCapture() {
  if (popup && !popup.isDestroyed()) popup.hide();
}

module.exports = { showQuickCapture, hideQuickCapture, DEFAULT_QUICKCAPTURE_ACCELERATOR };
