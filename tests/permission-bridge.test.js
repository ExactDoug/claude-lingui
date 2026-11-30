const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('net');
const crypto = require('crypto');
const { PermissionBridge } = require('../main/permissionBridge');

const skip = process.platform === 'win32' ? 'unix sockets unavailable' : false;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function setup() {
  const requests = [];
  const bridge = new PermissionBridge((r) => requests.push(r));
  const sock = bridge.start();
  return { bridge, sock, requests };
}
function connect(sock) {
  return new Promise((resolve, reject) => {
    const c = net.connect(sock, () => resolve(c));
    c.on('error', reject);
  });
}
const msg = (id, extra) => JSON.stringify({ id, tool_name: 'Bash', input: { command: 'ls' }, ...extra }) + '\n';

test('valid request is delivered and answered once', { skip }, async () => {
  const { bridge, sock, requests } = setup();
  try {
    const c = await connect(sock);
    const id = crypto.randomUUID();
    let out = '';
    c.on('data', (d) => { out += d; });
    c.write(msg(id));
    await wait(100);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].id, id);
    assert.equal(bridge.respond(id, 'allow', { updatedInput: { x: 1 } }), true);
    await wait(100);
    assert.deepEqual(JSON.parse(out.trim()), { decision: 'allow' });
    assert.equal(bridge.respond(id, 'allow', {}), false);
  } finally { bridge.stop(); }
});

test('invalid ids and shapes are rejected without a pending entry', { skip }, async () => {
  const { bridge, sock, requests } = setup();
  try {
    const bad = [
      msg('not-a-uuid'),
      JSON.stringify({ id: crypto.randomUUID(), tool_name: 'Bash', input: [] }) + '\n',
      JSON.stringify({ id: crypto.randomUUID(), tool_name: 5, input: {} }) + '\n',
      'null\n',
    ];
    for (const line of bad) {
      const c = await connect(sock);
      c.on('error', () => {});
      c.write(line);
      await wait(60);
      c.destroy();
    }
    assert.equal(requests.length, 0);
    assert.equal(bridge.pending.size, 0);
  } finally { bridge.stop(); }
});

test('duplicate id and second message on one socket are ignored', { skip }, async () => {
  const { bridge, sock, requests } = setup();
  try {
    const id = crypto.randomUUID();
    const c1 = await connect(sock);
    c1.on('error', () => {});
    c1.write(msg(id));
    await wait(80);
    c1.write(msg(crypto.randomUUID()));
    await wait(80);
    const c2 = await connect(sock);
    c2.on('error', () => {});
    c2.write(msg(id));
    await wait(80);
    assert.equal(requests.length, 1);
    assert.equal(bridge.pending.size, 1);
    c1.destroy(); c2.destroy();
  } finally { bridge.stop(); }
});

test('socket close removes the pending entry', { skip }, async () => {
  const { bridge, sock } = setup();
  try {
    const id = crypto.randomUUID();
    const c = await connect(sock);
    c.write(msg(id));
    await wait(80);
    assert.equal(bridge.pending.has(id), true);
    c.destroy();
    await wait(100);
    assert.equal(bridge.pending.has(id), false);
    assert.equal(bridge.respond(id, 'allow', {}), false);
  } finally { bridge.stop(); }
});

test('stop() denies waiting requests', { skip }, async () => {
  const { bridge, sock } = setup();
  const id = crypto.randomUUID();
  const c = await connect(sock);
  let out = '';
  c.on('data', (d) => { out += d; });
  c.write(msg(id));
  await wait(80);
  bridge.stop();
  await wait(100);
  assert.equal(JSON.parse(out.trim()).decision, 'deny');
});
