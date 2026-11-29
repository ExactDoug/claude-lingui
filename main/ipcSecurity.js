'use strict';
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const trusted = new WeakMap();
const documents = { main: 'index.html', quickcapture: 'quickcapture.html', overlay: 'overlay.html' };
function registerWindow(win, role) {
  if (!Object.hasOwn(documents, role)) throw new Error('Unknown window role');
  trusted.set(win.webContents, { role, url: pathToFileURL(path.join(__dirname, '..', 'renderer', documents[role])).href });
}
function trustedSender(event, role) {
  try {
    const wc = event.sender;
    const entry = trusted.get(wc);
    const frame = event.senderFrame;
    return !!(entry && entry.role === role && !wc.isDestroyed() && frame && frame === wc.mainFrame && frame.url === entry.url);
  } catch { return false; }
}
const str = (v, max = 65536) => typeof v === 'string' && v.length <= max;
const text = v => str(v, 16 * 1024 * 1024);
const nonempty = v => str(v, 4096) && v.length > 0 && !v.includes('\0');
const arg = v => nonempty(v) && !v.startsWith('-');
const id = v => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const absolute = v => nonempty(v) && path.isAbsolute(v);
const bool = v => typeof v === 'boolean';
const int = v => Number.isInteger(v) && v > 0 && v <= 1000;
const optional = check => v => v == null || check(v);
const oneOf = (...values) => v => values.includes(v);
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v) && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const unsafeKey = k => ['__proto__', 'constructor', 'prototype'].includes(k);
const MAX_ARRAY_LENGTH = 100000;
// Bound structured input and reject prototype-bearing keys before persistence.
function json(value) {
  let remaining = 128 * 1024 * 1024, nodes = 500000;
  function walk(v, depth) {
    if (--nodes < 0 || depth > 40) return false;
    if (typeof v === 'string') { remaining -= v.length; return remaining >= 0; }
    if (v == null || typeof v === 'boolean') return true;
    if (typeof v === 'number') return Number.isFinite(v);
    if (Array.isArray(v)) return v.length <= MAX_ARRAY_LENGTH && v.every(x => walk(x, depth + 1));
    return object(v) && Object.entries(v).every(([k,x]) => !unsafeKey(k) && walk(x, depth + 1));
  }
  return walk(value, 0);
}
const shape = schema => v => object(v) && Object.keys(v).every(k => Object.hasOwn(schema,k)) && Object.entries(schema).every(([k, check]) => check(v[k]));
const mode = oneOf('ask','default','acceptEdits','plan','bypassPermissions');
const attachment = shape({ kind: oneOf('image','pdf','text'), mediaType: optional(nonempty), name: optional(nonempty), textContent: optional(text), base64Data: optional(v => str(v, 48 * 1024 * 1024)) });
const MAX_ATTACHMENT_TOTAL = 128 * 1024 * 1024;
const attachmentSize = a => object(a) ? (typeof a.base64Data === 'string' ? a.base64Data.length : 0) + (typeof a.textContent === 'string' ? a.textContent.length : 0) : 0;
const attachments = v => Array.isArray(v) && v.length <= 40 && v.reduce((n, a) => n + attachmentSize(a), 0) <= MAX_ATTACHMENT_TOTAL && v.every(a => attachment(a) && (a.kind === 'text' ? text(a.textContent) : typeof a.base64Data === 'string' && /^[A-Za-z0-9+/]*={0,2}$/.test(a.base64Data)));
const options = shape({ cwd: absolute, model: optional(arg), permissionMode: optional(mode), resumeSessionId: optional(arg), fork: optional(bool), cloudTarget: optional(arg), attachments: optional(attachments) });
const settings = shape({ lastOpenChatId: optional(id), lastNewProjectLocation: optional(absolute), lastCwd: optional(absolute), lastModel: optional(arg), lastPermissionMode: optional(mode), theme: optional(nonempty), accentColor: optional(nonempty), projectDefaults: optional(v => object(v) && json(v)) });
// Block chatId may reference a source chat on chats branched before this PR; it is only required to be a well-formed id.
const chat = v => object(v) && id(v.id) && absolute(v.cwd) && optional(arg)(v.model) && optional(mode)(v.permissionMode) && optional(arg)(v.sessionId) && Array.isArray(v.blocks) && v.blocks.length <= MAX_ARRAY_LENGTH && v.blocks.every(b => object(b) && nonempty(b.id) && nonempty(b.kind) && (!Object.hasOwn(b,'chatId') || id(b.chatId))) && json(v);
const schemas = {};
function add(channels, ...checks) { for (const channel of channels.split(' ')) schemas[channel] = checks; }
add('cli:check auth:status auth:logout auth:login-cancel fs:home-dir store:get-settings store:list-chats screenshot:capture tools:mcp-list tools:plugin-list tools:agents-list find:stop window:new app:get-login-item app:check-update quickcapture:cancel overlay:cancel');
add('auth:login-start', oneOf('claudeai','console'));
add('auth:login-submit-code', nonempty);
add('shell:open-external', nonempty);
add('shell:open-path shell:show-in-folder fs:list-files fs:read-claude-md tools:project-sessions', absolute);
add('dialog:choose-directory', v => v == null || v === '' || absolute(v));
add('project:create-directory', shape({ parentDir: absolute, name: nonempty }));
add('store:set-settings', settings);
add('store:upsert-chat', chat);
add('store:get-chat store:delete-chat session:has-active session:stop terminal:stop', id);
add('session:send', shape({ localId: id, text, opts: options }));
add('session:permission-respond', shape({ localId: id, requestId: id, decision: oneOf('allow','deny'), extra: optional(shape({message: optional(text), updatedInput: optional(v => object(v) && json(v))})) }));
add('tray:set-hotkey screenshot:set-hotkey quickcapture:set-hotkey', optional(v => str(v, 256)));
add('quickcapture:submit', text);
add('fs:write-claude-md', shape({ cwd: absolute, text }));
add('fs:revert-edit', shape({ filePath: absolute, oldString: text, newString: v => text(v) && v.length > 0 }));
add('dialog:export-chat', shape({ defaultName: nonempty, markdown: text }));
add('tools:mcp-add', shape({ name: arg, json: v => { try { return text(v) && object(JSON.parse(v)) && json(JSON.parse(v)); } catch { return false; } }, scope: optional(oneOf('local','user','project')) }));
add('tools:mcp-remove tools:plugin-enable tools:plugin-disable tools:agents-stop tools:agents-remove', arg);
add('preview:open', shape({ title: optional(nonempty), html: text }));
add('find:start', shape({ text, forward: bool, findNext: bool }));
add('app:set-login-item', bool);
add('terminal:start', shape({ id, mode: oneOf('attach','remote-control','interactive'), targetId: optional(arg), cwd: optional(absolute), cols: int, rows: int }));
add('terminal:write', shape({ id, data: text }));
add('terminal:resize', shape({ id, cols: int, rows: int }));
add('overlay:selection', shape({ x: v => Number.isFinite(v) && v >= 0, y: v => Number.isFinite(v) && v >= 0, width: v => Number.isFinite(v) && v >= 3, height: v => Number.isFinite(v) && v >= 3 }));
function validPayload(channel, args) {
  if (!Object.hasOwn(schemas, channel)) return false;
  const checks = schemas[channel];
  return !!checks && args.length === checks.length && checks.every((check,i) => check(args[i]));
}
function roleFor(channel) {
  if (channel === 'quickcapture:submit' || channel === 'quickcapture:cancel') return 'quickcapture';
  if (channel === 'overlay:selection' || channel === 'overlay:cancel') return 'overlay';
  return 'main';
}
function allowed(event, channel, args) {
  return trustedSender(event, roleFor(channel)) && validPayload(channel, args);
}
// Opt-in diagnostics: logs only channel and frame URL (never payloads) when LINGUI_DEBUG_IPC is set.
function logRejected(event, channel) {
  if (!process.env.LINGUI_DEBUG_IPC) return;
  try {
    const entry = trusted.get(event && event.sender);
    console.warn('[ipc] rejected', channel, 'frame:', event && event.senderFrame && event.senderFrame.url, 'expected:', entry && entry.url);
  } catch {}
}
function guardedHandle(ipc, channel, handler) {
  if (!Object.hasOwn(schemas, channel)) throw new Error('Missing IPC schema: ' + channel);
  ipc.handle(channel, (event, ...args) => {
    if (!allowed(event, channel, args)) { logRejected(event, channel); throw new Error('Rejected IPC request: ' + channel); }
    return handler(event, ...args);
  });
}
function guardedListener(channel, handler) {
  if (!Object.hasOwn(schemas, channel)) throw new Error('Missing IPC schema: ' + channel);
  return (event, ...args) => { if (allowed(event, channel, args)) return handler(event, ...args); logRejected(event, channel); };
}
module.exports = { registerWindow, trustedSender, validPayload, guardedHandle, guardedListener };
