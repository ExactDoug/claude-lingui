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
  root.innerHTML = window.markdown.renderMarkdown(md);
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
  const langRoot = document.createElement('div');
  langRoot.innerHTML = window.markdown.renderMarkdown(['```<b>x', 'foo', '```'].join('\n'));
  return { node: typeof require, heading: !!root.querySelector('h1'), code: !!root.querySelector('pre code'), highlighted: !!root.querySelector('pre code span[class^="hljs-"]'), safeLink, relOk, badLinksStripped, unsafe, langInjected: !!langRoot.querySelector('.code-lang b') };
}

app.whenReady().then(async () => {
  // Exercise the sandboxed renderer and browser-only Markdown implementation.
  const win = new BrowserWindow({ show: false, webPreferences: {
    preload: path.join(__dirname, '../main/preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true
  } });
  try {
    await win.loadFile(path.join(__dirname, 'markdown-fixture.html'));
    const result = await win.webContents.executeJavaScript(
      `(${inspectInRenderer.toString()})(${JSON.stringify(markdown)})`
    );
    assert.deepEqual(result, { node: 'undefined', heading: true, code: true, highlighted: true, safeLink: true, relOk: true, badLinksStripped: true, unsafe: false, langInjected: false });
    console.log('Markdown security smoke test passed');
    app.exit(0);
  } catch (error) { console.error(error); app.exit(1); }
});
