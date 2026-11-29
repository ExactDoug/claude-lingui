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

const { EventEmitter } = require('node:events');
const { matchesSessionContext, TerminalOwners } = require('../main/ipcLifecycle');
const { PtyManager } = require('../main/ptyManager');
const otherId = 'abcdefab-1234-1234-1234-123456789abc';

test('permission updatedInput accepts nested objects but rejects unsafe keys and shapes', () => {
  const valid = extra => validPayload('session:permission-respond', [{ localId:id, requestId:otherId, decision:'allow', extra }]);
  assert.equal(valid({ updatedInput: { answers: { choice: ['a', 'b'] } } }), true);
  for (const value of [[], 'text', 1, JSON.parse('{"x":{"constructor":{}}}'), JSON.parse('{"__proto__":{}}')]) {
    assert.equal(valid({updatedInput:value}), false);
  }
  let deep = {};
  for (let i=0; i<42; i++) deep = { deep };
  assert.equal(valid({updatedInput:deep}), false);
  assert.equal(valid({updatedInput:{},decision:'deny'}), false);
  assert.equal(validPayload('constructor', []), false);
});

test('session context normalizes absent identifiers but rejects mismatches', () => {
  const cwd = path.resolve('project');
  const chat = {cwd, model:'default', permissionMode:'ask', sessionId:null, cloudTarget:null};
  assert.equal(matchesSessionContext(chat,{cwd}),true);
  assert.equal(matchesSessionContext(chat,{cwd,resumeSessionId:null,cloudTarget:null}),true);
  assert.equal(matchesSessionContext(chat,{cwd,resumeSessionId:'different'}),false);
  assert.equal(matchesSessionContext(chat,{cwd,cloudTarget:'different'}),false);
  assert.equal(matchesSessionContext(chat,{cwd,permissionMode:'bypassPermissions'}),false);
  assert.equal(matchesSessionContext(chat,{cwd:path.resolve('other')}),false);
  assert.equal(matchesSessionContext(null,{cwd}),false);
  const cloud = {...chat,mode:'cloud',sessionId:'session'};
  assert.equal(matchesSessionContext(cloud,{cwd,resumeSessionId:'session',cloudTarget:'session'}),true);
  assert.equal(matchesSessionContext(cloud,{cwd,resumeSessionId:'session',cloudTarget:'other'}),false);
  assert.equal(matchesSessionContext({...cloud,cloudTarget:'https://claude.ai/code/example'},{cwd,resumeSessionId:'session',cloudTarget:'https://claude.ai/code/example'}),true);
});

test('representative persisted, branched and legacy-branched chats validate', () => {
  const chat = {id,cwd:path.resolve('project'),model:'default',permissionMode:'ask',mode:'local',sessionId:null,blocks:[
    {id:otherId,kind:'user',text:'hello'},
    {id:otherId,kind:'tool',name:'Read',input:{file_path:'/tmp/file'},resultText:'content'},
    {id:otherId,kind:'permission',chatId:id,requestId:otherId,status:'allowed',input:{command:'echo hello'}},
    {id:otherId,kind:'plan',chatId:id,requestId:otherId,status:'expired',plan:'plan'}
  ]};
  assert.equal(validPayload('store:upsert-chat',[chat]),true);
  assert.equal(validPayload('store:upsert-chat',[JSON.parse(JSON.stringify(chat))]),true);
  const branched = {...chat,id:otherId,blocks:chat.blocks.map(b => Object.hasOwn(b,'chatId') ? {...b,chatId:otherId}:b)};
  assert.equal(validPayload('store:upsert-chat',[branched]),true);
  // Chats branched before this PR kept the source chat id on copied blocks.
  assert.equal(validPayload('store:upsert-chat',[{...chat,id:otherId}]),true);
  const badChatId = {...chat,blocks:chat.blocks.map(b => Object.hasOwn(b,'chatId') ? {...b,chatId:'not-an-id'}:b)};
  assert.equal(validPayload('store:upsert-chat',[badChatId]),false);
});

test('terminal ownership cleans up failure, exit, stop and window destruction', () => {
  const owner = new EventEmitter(), other = new EventEmitter();
  owner.isDestroyed = other.isDestroyed = () => false;
  const owners = new TerminalOwners(), killed = [];
  const kill = id => killed.push(id);
  const first = owners.reserve(id,owner,kill);
  assert.equal(owners.owns(id,other),false);
  assert.equal(owners.stop(id,other),false);
  assert.equal(owners.reserve(id,other,kill),null);
  assert.equal(owners.release(first),true);
  assert.equal(owner.listenerCount('destroyed'),0);
  const second = owners.reserve(id,owner,kill);
  const sibling = owners.reserve(otherId,owner,kill);
  assert.equal(owner.listenerCount('destroyed'),1);
  assert.equal(owners.release(first),false);
  assert.equal(owners.current(second),true);
  assert.equal(owners.stop(id,owner),true);
  assert.equal(owners.current(sibling),true);
  owner.emit('destroyed');
  assert.equal(owners.has(otherId),false);
  assert.equal(owner.listenerCount('destroyed'),0);
  assert.deepEqual(killed,[id,otherId]);
});

test('PTY delayed exit cannot delete replacement; spawn failure leaves no process', () => {
  const pty = {spawn() {
    return {onData(fn){this.data=fn},onExit(fn){this.exit=fn},kill(){},write(){}};
  }};
  const manager = new PtyManager(pty);
  const args = {command:'claude',cwd:path.resolve('project')};
  const first = manager.spawn(id,args,{});
  manager.kill(id);
  const second = manager.spawn(id,args,{});
  first.exit({exitCode:0});
  assert.equal(manager.sessions.get(id),second);
  second.exit({exitCode:0});
  assert.equal(manager.sessions.has(id),false);
  const failing = new PtyManager({spawn(){throw Error('spawn failed')}});
  let error;
  assert.equal(failing.spawn(id,args,{onExit(info){error=info.error}}),null);
  assert.equal(error,'spawn failed');
  assert.equal(failing.sessions.has(id),false);
});

test('every channel used by any preload script has an IPC schema', () => {
  const fs = require('node:fs');
  const dir = path.join(__dirname, '../main');
  const preloads = fs.readdirSync(dir).filter(f => /preload.*\.js$/i.test(f));
  assert.ok(preloads.includes('preload.js'));
  const channels = new Set();
  for (const file of preloads) {
    const src = fs.readFileSync(path.join(dir, file), 'utf8');
    for (const m of src.matchAll(/ipcRenderer\.(?:invoke|send|sendSync)\(\s*['"]([^'"]+)['"]/g)) channels.add(m[1]);
  }
  assert.ok(channels.size > 40);
  for (const channel of channels) assert.doesNotThrow(() => guardedListener(channel, () => {}), channel);
  assert.throws(() => guardedListener('not:a-channel', () => {}));
});
