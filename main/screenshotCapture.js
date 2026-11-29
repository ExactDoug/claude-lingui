// Screen-region capture: a full-screen click-drag overlay (one transparent
// window per display) laid over a desktopCapturer screenshot taken just
// before the overlay appears, so the crop happens against a still image
// rather than racing the live screen.

const { BrowserWindow, screen, desktopCapturer, ipcMain } = require('electron');
const path = require('path');
const { registerWindow, guardedListener } = require('./ipcSecurity');
const { lockWindow } = require('./windowSecurity');

const DEFAULT_SCREENSHOT_ACCELERATOR = 'Control+Shift+S';

let activeOverlays = [];
let capturing = false;

/**
 * Hides `hostWindow` (if visible), lets the user drag-select a region across
 * any display, then restores it. Resolves `{ ok: true, dataUrl }`,
 * `{ ok: false, canceled: true }` (Esc or a too-small drag), or
 * `{ ok: false, error }`.
 */
async function captureRegion(hostWindow) {
  if (capturing) return { ok: false, error: 'A capture is already in progress.' };
  capturing = true;

  const wasVisible = !!(hostWindow && !hostWindow.isDestroyed() && hostWindow.isVisible());
  if (wasVisible) hostWindow.hide();
  // Give the compositor a moment to actually remove our own window from the
  // screen before we snapshot it — otherwise the capture can include it.
  await new Promise((resolve) => setTimeout(resolve, 250));

  const displays = screen.getAllDisplays();
  const maxDim = displays.reduce(
    (m, d) => Math.max(m, d.bounds.width * d.scaleFactor, d.bounds.height * d.scaleFactor),
    0
  );

  // On some Linux/Wayland setups the underlying portal/PipeWire negotiation
  // is slow or occasionally errors out transiently — don't leave the host
  // window hidden indefinitely if it never settles.
  let sources;
  try {
    sources = await Promise.race([
      desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: maxDim, height: maxDim } }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Timed out reaching the screen-capture backend.')), 15000)),
    ]);
  } catch (err) {
    capturing = false;
    if (wasVisible) hostWindow.show();
    return { ok: false, error: String(err.message || err) };
  }

  return new Promise((resolve) => {
    const overlayInfo = new Map(); // webContents.id -> { display, source }
    let settled = false;

    const cleanup = () => {
      ipcMain.removeListener('overlay:selection', onSelection);
      ipcMain.removeListener('overlay:cancel', onCancel);
      for (const w of activeOverlays) if (!w.isDestroyed()) w.close();
      activeOverlays = [];
      capturing = false;
      if (wasVisible && hostWindow && !hostWindow.isDestroyed()) {
        hostWindow.show();
        hostWindow.focus();
      }
    };

    const onSelection = guardedListener('overlay:selection', (evt, rectCss) => {
      if (settled) return;
      const info = overlayInfo.get(evt.sender.id);
      if (!info || rectCss.x + rectCss.width > info.display.bounds.width || rectCss.y + rectCss.height > info.display.bounds.height) return;
      settled = true;
      const { display, source } = info;
      const scale = display.scaleFactor || 1;
      const img = source.thumbnail;
      const imgSize = img.getSize();
      const realW = display.bounds.width * scale;
      const realH = display.bounds.height * scale;
      // Ratio-based rather than assuming thumbnailSize was honored exactly —
      // desktopCapturer clamps it to the source's real resolution.
      const ratioX = imgSize.width / realW;
      const ratioY = imgSize.height / realH;
      const cropRect = {
        x: Math.max(0, Math.round(rectCss.x * scale * ratioX)),
        y: Math.max(0, Math.round(rectCss.y * scale * ratioY)),
        width: Math.max(1, Math.round(rectCss.width * scale * ratioX)),
        height: Math.max(1, Math.round(rectCss.height * scale * ratioY)),
      };
      const cropped = img.crop(cropRect);
      cleanup();
      resolve({ ok: true, dataUrl: cropped.toDataURL() });
    });

    const onCancel = guardedListener('overlay:cancel', (evt) => {
      if (settled || !overlayInfo.has(evt.sender.id)) return;
      settled = true;
      cleanup();
      resolve({ ok: false, canceled: true });
    });

    ipcMain.on('overlay:selection', onSelection);
    ipcMain.on('overlay:cancel', onCancel);

    displays.forEach((display, i) => {
      const source = sources.find((s) => s.display_id === String(display.id)) || sources[i] || sources[0];
      if (!source) return;
      const overlay = new BrowserWindow({
        x: display.bounds.x,
        y: display.bounds.y,
        width: display.bounds.width,
        height: display.bounds.height,
        frame: false,
        transparent: true,
        alwaysOnTop: true,
        skipTaskbar: true,
        resizable: false,
        movable: false,
        hasShadow: false,
        fullscreenable: false,
        show: false,
        webPreferences: {
          preload: path.join(__dirname, 'overlayPreload.js'),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
        },
      });
      overlay.setAlwaysOnTop(true, 'screen-saver');
      registerWindow(overlay, 'overlay');
      lockWindow(overlay);
      overlay.loadFile(path.join(__dirname, '..', 'renderer', 'overlay.html'));
      overlay.once('ready-to-show', () => overlay.show());
      overlay.on('closed', () => {
        activeOverlays = activeOverlays.filter((w) => w !== overlay);
      });
      overlayInfo.set(overlay.webContents.id, { display, source });
      activeOverlays.push(overlay);
    });

    if (!activeOverlays.length) {
      settled = true;
      capturing = false;
      if (wasVisible && hostWindow && !hostWindow.isDestroyed()) hostWindow.show();
      resolve({ ok: false, error: 'No displays available to capture.' });
    }
  });
}

module.exports = { captureRegion, DEFAULT_SCREENSHOT_ACCELERATOR };
