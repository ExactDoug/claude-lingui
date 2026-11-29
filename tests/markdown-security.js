const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const path = require('node:path');

const markdown = [
  '# Heading',
  '',
  '<a href="javascript:alert(1)">bad</a> <img src=x onerror="alert(1)"><script>alert(1)</script>',
  '',
  '<svg onload="alert(1)"><circle r="1"/></svg>',
  '',
  '<math><mi onclick="alert(1)">x</mi></math>',
  '',
  '<a href="data:text/html,<script>alert(1)</script>" target="_blank">data</a>',
  '',
  '```js',
  'const x = 1;',
  '```',
].join('\n');

app.whenReady().then(async () => {
  // sandbox: false matches production (main/main.js); this does not exercise a sandboxed renderer.
  const win = new BrowserWindow({ show: false, webPreferences: {
    preload: path.join(__dirname, '../main/preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false
  } });
  try {
    await win.loadURL('about:blank');
    const result = await win.webContents.executeJavaScript(`(() => {
      const root = document.createElement('div');
      root.innerHTML = window.lingui.renderMarkdown(${JSON.stringify(markdown)});
      const all = Array.from(root.querySelectorAll('*'));
      const badUrl = /^\\s*(javascript:|data:text\\/html)/i;
      const unsafe = !!root.querySelector('script') || all.some((el) => Array.from(el.attributes).some((a) =>
        /^on/i.test(a.name) || (/^(href|src|xlink:href|action)$/i.test(a.name) && badUrl.test(a.value))));
      return { heading: !!root.querySelector('h1'), code: !!root.querySelector('pre code'), unsafe };
    })()`);
    assert.deepEqual(result, { heading: true, code: true, unsafe: false });
    console.log('Markdown security smoke test passed');
    app.exit(0);
  } catch (error) { console.error(error); app.exit(1); }
});
