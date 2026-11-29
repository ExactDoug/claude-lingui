const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const path = require('node:path');

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: {
    preload: path.join(__dirname, '../main/preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false
  } });
  try {
    await win.loadURL('about:blank');
    const result = await win.webContents.executeJavaScript(`(() => {
      const root = document.createElement('div');
      root.innerHTML = window.lingui.renderMarkdown('# Heading\\n\\n<a href="javascript:alert(1)">bad</a> <img src=x onerror="alert(1)"><script>alert(1)</script>\\n\\n\`\`\`js\\nconst x = 1;\\n\`\`\`');
      return { heading: !!root.querySelector('h1'), code: !!root.querySelector('pre code'), unsafe: !!root.querySelector('script,[onerror],[href^="javascript:"]') };
    })()`);
    assert.deepEqual(result, { heading: true, code: true, unsafe: false });
    console.log('Markdown security smoke test passed');
    app.exit(0);
  } catch (error) { console.error(error); app.exit(1); }
});
