const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { validPayload } = require('../main/ipcSecurity');
const read = file => fs.readFileSync(path.join(__dirname,'..',file),'utf8');
test('executable preview is absent from every application entry point', () => {
  assert.equal(validPayload('preview:open',[{title:'test',html:'<script>fetch("https://example.com")</script>'}]),false);
  assert.doesNotMatch(read('main/main.js'), /preview:open|loadURL\s*\(/);
  assert.doesNotMatch(read('main/preload.js'), /openPreview|preview:open/);
  assert.doesNotMatch(read('renderer/app.js'), /openPreview|tool-preview-btn/);
  assert.doesNotMatch(read('renderer/index.html'), /tool-preview-btn/);
});
