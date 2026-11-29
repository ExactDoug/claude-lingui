const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { registerWindow, guardedHandle, guardedListener, validPayload } = require('../main/ipcSecurity');
const id = '12345678-1234-1234-1234-123456789abc';
function windowFor(role, file) {
  const frame = { url: pathToFileURL(path.join(__dirname, '../renderer', file)).href };
  const sender = { mainFrame: frame, isDestroyed: () => false };
  registerWindow({webContents:sender},role);
  return { sender, senderFrame:frame };
}
test('sender role, exact document and top frame required before side effects', () => {
  const main = windowFor('main','index.html'), quick = windowFor('quickcapture','quickcapture.html');
  let handler, calls = 0;
  guardedHandle({handle(_name,fn){handler=fn}},'store:delete-chat',()=>++calls);
  assert.equal(handler(main,id),1);
  for (const e of [quick,{...main,senderFrame:{url:main.senderFrame.url}}, {sender:{},senderFrame:main.senderFrame}]) assert.throws(()=>handler(e,id));
  main.senderFrame.url += '?untrusted';
  assert.throws(()=>handler(main,id)); assert.equal(calls,1);
  const listener = guardedListener('quickcapture:submit',()=>++calls);
  listener(main,'hello'); assert.equal(calls,1);
  listener(quick,'hello'); assert.equal(calls,2);
});
test('payload schemas reject malformed data, cross-chat block IDs and unsafe keys', () => {
  assert.equal(validPayload('store:delete-chat',[id]),true);
  assert.equal(validPayload('store:delete-chat',['__proto__']),false);
  assert.equal(validPayload('store:set-settings',[JSON.parse('{"__proto__":{}}')]),false);
  assert.equal(validPayload('session:send',[{localId:id,text:'hello',opts:{cwd:'/tmp',permissionMode:'ask'}}]),true);
  assert.equal(validPayload('session:send',[{localId:id,text:'hello',opts:{cwd:'/tmp',permissionMode:'unexpected'}}]),false);
  assert.equal(validPayload('session:permission-respond',[{localId:id,requestId:id,decision:'allow',extra:{decision:'deny'}}]),false);
  assert.equal(validPayload('overlay:selection',[{x:0,y:0,width:NaN,height:20}]),false);
  assert.equal(validPayload('terminal:resize',[{id,cols:-1,rows:10}]),false);
  assert.equal(validPayload('unknown',[]),false);
});
