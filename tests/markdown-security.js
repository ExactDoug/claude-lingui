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
  '<a href="https://example.com/t" target="_blank">tab</a>',
  '',
  '<a href="https://example.com/self" target="_self">self</a>',
  '',
  '<form><math><mtext></form><form><mglyph><style></math><img src onerror=alert(1)>',
  '',
  '<noscript><p title="</noscript><img src=x onerror=alert(1)>">',
  '',
  '[safe](https://example.com/ok)',
  '',
  '```js',
  'const x = 1;',
  '```',
].join('\n');

// Runs inside the renderer. Defined as a real function (not inside a template
// literal) so no backslash/newline escaping can corrupt the regex; it is
// injected via Function.prototype.toString().
function inspectInRenderer(md) {
  const root = document.createElement('div');
  root.innerHTML = window.lingui.renderMarkdown(md);
  const all = Array.from(root.querySelectorAll('*'));
  const badUrl = /^\s*(javascript:|data:text\/html)/i;
  const unsafe = !!root.querySelector('script') || all.some((el) => Array.from(el.attributes).some((a) =>
    /^on/i.test(a.name) || (/^(href|src|xlink:href|action)$/i.test(a.name) && badUrl.test(a.value))));
  const safeLink = !!root.querySelector('a[href="https://example.com/ok"]');
  const targeted = Array.from(root.querySelectorAll('a[target]'));
  const relOk = targeted.length > 0 && targeted.every((a) => {
    const rel = a.getAttribute('rel') || '';
    return /\bnoopener\b/i.test(rel) && /\bnoreferrer\b/i.test(rel);
  });
  const badLinksStripped = Array.from(root.querySelectorAll('a')).filter((a) => /^(bad|data)$/.test(a.textContent.trim())).every((a) => !a.hasAttribute('href'));
  return { heading: !!root.querySelector('h1'), code: !!root.querySelector('pre code'), safeLink, relOk, badLinksStripped, unsafe };
}

app.whenReady().then(async () => {
  // sandbox: false matches production (main/main.js); this does not exercise a sandboxed renderer.
  const win = new BrowserWindow({ show: false, webPreferences: {
    preload: path.join(__dirname, '../main/preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false
  } });
  try {
    await win.loadURL('about:blank');
    const result = await win.webContents.executeJavaScript(
      `(${inspectInRenderer.toString()})(${JSON.stringify(markdown)})`
    );
    assert.deepEqual(result, { heading: true, code: true, safeLink: true, relOk: true, badLinksStripped: true, unsafe: false });
    console.log('Markdown security smoke test passed');
    app.exit(0);
  } catch (error) { console.error(error); app.exit(1); }
});
