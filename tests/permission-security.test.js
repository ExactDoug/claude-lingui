const test = require('node:test');
const assert = require('node:assert/strict');
const { cliPermissionMode } = require('../main/permissionMode');
const { PermissionBridge } = require('../main/permissionBridge');
test('explicit native permission modes; no implicit or explicit bypass', () => {
  for (const value of [undefined, null, 'ask','default']) assert.equal(cliPermissionMode(value),'default');
  assert.equal(cliPermissionMode('plan'),'plan');
  assert.equal(cliPermissionMode('acceptEdits'),'acceptEdits');
  for (const value of ['bypassPermissions','auto','unknown']) assert.throws(()=>cliPermissionMode(value));
});
test('permission decisions are single-use, session-scoped and cannot replace arguments', () => {
  const a = new PermissionBridge(()=>{}), b = new PermissionBridge(()=>{});
  const sent = [];
  const socket = { writable:true, destroyed:false, end: value => sent.push(JSON.parse(value)) };
  a.pending.set('one',socket); a.pending.set('two',socket);
  assert.equal(b.respond('one','allow',{}),false);
  assert.equal(a.respond('one','allow',{decision:'deny',updatedInput:{bad:true}}),true);
  assert.equal(a.respond('one','allow',{}),false);
  assert.equal(a.respond('two','deny',{message:'no'}),true);
  assert.deepEqual(sent,[{decision:'allow'},{decision:'deny',message:'no'}]);
});
