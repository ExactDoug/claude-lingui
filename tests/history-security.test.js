const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Store } = require('../main/store');
test('legacy and newly saved cached HTML are never returned or persisted', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'lingui-history-'));
  try {
    const file = path.join(dir,'lingui-data.json');
    const id = 'chat';
    const legacy = { id, blocks: [
      { id: 'text', kind: 'text', text: '# Safe', _renderedHtml: '<img src=x onerror="alert(1)">' },
      { id: 'missing', kind: 'text', _renderedHtml: '<script>alert(1)</script>' },
      { id: 'tool', kind: 'tool', input: { _renderedHtml: 'user input, not a cache' } }
    ] };
    fs.writeFileSync(file, JSON.stringify({ settings: {}, chats: { [id]: legacy } }));
    const store = new Store({ getPath: () => dir });
    for (const block of store.getChat(id).blocks) assert.equal(Object.hasOwn(block,'_renderedHtml'),false);
    assert.equal(store.getChat(id).blocks[0].text,'# Safe');
    assert.equal(store.getChat(id).blocks[2].input._renderedHtml,'user input, not a cache');
    assert.equal(Object.hasOwn(store.listChats()[0].blocks[1],'_renderedHtml'),false);
    store.upsertChat(legacy);
    const saved = JSON.parse(fs.readFileSync(file,'utf8'));
    assert.equal(Object.hasOwn(saved.chats[id].blocks[0],'_renderedHtml'),false);
    assert.equal(Object.hasOwn(saved.chats[id].blocks[1],'_renderedHtml'),false);
    assert.equal(new Store({ getPath: () => dir }).getChat(id).blocks[0].text,'# Safe');
  } finally { fs.rmSync(dir,{recursive:true,force:true}); }
});
test('renderer only uses derived in-memory cache and current Markdown sanitizer', () => {
  const source = fs.readFileSync(path.join(__dirname,'../renderer/app.js'),'utf8');
  assert.doesNotMatch(source, /block\._renderedHtml/);
  assert.match(source, /renderedHtmlCache = new WeakMap\(\)/);
  assert.match(source, /window\.markdown\.renderMarkdown\(source\)/);
  assert.match(source, /cached\.source === source/);
  assert.match(source, /typeof block\.text === 'string' \? block\.text : ''/);
});
