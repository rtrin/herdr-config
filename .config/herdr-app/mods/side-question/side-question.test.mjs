import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { EventEmitter } from 'node:events';
import { buildDraft, openSideQuestion, readClipboard, requirePane } from './open.mjs';
import { createInputGuard, prefillHome, requestBridge, requestSource, serveBridge, socketPath, sourceInfo } from '../../../opencode/plugins/herdr-side-question/bridge.mjs';

const source = { sessionID: 'ses_test123', directory: '/a repo/with spaces' };
const world = { spaces: [{ tabs: [{ terminals: [{ pane: 'p123', terminal: 't123', app: 'opencode' }] }] }] };

test('draft includes exact source ID, quoted Unicode/multiline text and an unfinished question', () => {
  const draft = buildDraft(source, 'relevant HCP controller/region.\r\n$(touch /bad); `oops` 日本語');
  assert.ok(draft.includes('Source OpenCode session: ses_test123'));
  assert.ok(draft.includes('> relevant HCP controller/region.\n> $(touch /bad); `oops` 日本語'));
  assert.ok(draft.endsWith('My question: '));
  assert.ok(draft.includes('do not modify code'));
});

test('empty, overlong and invalid sources fail closed', () => {
  for (const quote of ['', ' \n', 'x'.repeat(65537)]) assert.throws(() => buildDraft(source, quote));
  assert.throws(() => buildDraft({ ...source, sessionID: '../bad' }, 'quote'));
  assert.throws(() => buildDraft({ ...source, directory: 'relative' }, 'quote'));
  assert.equal(buildDraft(source, '\x1b[31mhello\x00').includes('\x1b'), false);
});

test('only the exact local OpenCode pane is eligible', () => {
  requirePane(world, 't123', 'p123');
  assert.throws(() => requirePane(world, 't124', 'p123'));
  assert.throws(() => requirePane(world, 't123', 'p124'));
  assert.throws(() => requirePane({ spaces: [] }, 't123', 'p123'));
});

test('one split, explicit source pane, no submit or source navigation', async () => {
  const calls = [];
  const result = await openSideQuestion('t123', 'p123', {
    source: async t => { calls.push(['metadata', t]); return source; },
    clipboard: async () => 'quoted text',
    world: async () => world,
    split: async (...args) => { calls.push(['split', ...args]); return { terminal: 't124', pane: 'p124' }; },
    prefill: async (...args) => { calls.push(['prefill', ...args]); },
  });
  assert.deepEqual(result, { terminal: 't124', pane: 'p124' });
  assert.equal(calls.filter(c => c[0] === 'split').length, 1);
  assert.ok(calls.at(-1)[2].endsWith('My question: '));
  assert.deepEqual(calls.find(c => c[0] === 'split'), ['split', 'p123', source.directory]);
});

test('remote targets, clipboard errors and changed panes never open anything', async () => {
  let splits = 0;
  const deps = { source: async () => source, clipboard: async () => 'quote', world: async () => world, split: () => { splits++; } };
  await assert.rejects(openSideQuestion('host/t123', 'p123', deps));
  await assert.rejects(openSideQuestion('t123', 'p124', deps));
  await assert.rejects(openSideQuestion('t123', 'p123', { ...deps, clipboard: async () => { throw Error('clipboard'); } }));
  await assert.rejects(openSideQuestion('t123', 'p123', { ...deps, source: async () => { throw Error('not ready'); } }));
  assert.equal(splits, 0);
});

test('route metadata uses displayed fork/child, never root, and follows switches', () => {
  let id = 'ses_child';
  const context = {
    ui: { router: { current: () => ({ type: 'session', sessionID: id }) } },
    data: { session: { get: () => ({ location: { directory: '/repo' }, parentID: 'ses_parent' }), root: () => { throw Error('must not use root'); } } },
  };
  assert.equal(sourceInfo(context, {}, []).sessionID, 'ses_child');
  id = 'ses_next';
  assert.equal(sourceInfo(context, {}, []).sessionID, 'ses_next');
  assert.throws(() => sourceInfo(context, {}, ['--standalone']));
  assert.throws(() => sourceInfo(context, {}, ['--server=http://remote']));
  assert.throws(() => sourceInfo(context, { OPENCODE_DB: 'alternate' }, []));
  context.ui.router.current = () => ({ type: 'home' });
  assert.throws(() => sourceInfo(context, {}, []));
});

test('socket target validation prevents path traversal and remote addresses', () => {
  assert.ok(socketPath('t123', '/Users/test').endsWith('/t123.sock'));
  for (const id of ['../t1', 'host/t1', '', undefined]) assert.throws(() => socketPath(id));
  assert.throws(() => socketPath('t123', `/${'a'.repeat(110)}`));
});

test('real owner-only Unix bridge reads current metadata, forwards errors, cleans up', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-sq-'));
  const file = path.join(dir, 't1.sock');
  let data = source;
  let stop;
  try {
    stop = await serveBridge(file, () => { if (!data) throw Error('No source session'); return data; });
    assert.equal((await fs.stat(dir)).mode & 0o777, 0o700);
    assert.equal((await fs.stat(file)).mode & 0o777, 0o600);
    assert.deepEqual(await requestSource(file), source);
    data = { ...source, sessionID: 'ses_changed' };
    assert.equal((await requestSource(file)).sessionID, 'ses_changed');
    await assert.rejects(serveBridge(file, () => source), /already owns/);
    data = null;
    await assert.rejects(requestSource(file), /No source session/);
  } finally {
    stop?.();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('bridge safely replaces a stale socket', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-sq-'));
  const file = path.join(dir, 't1.sock');
  // Keep the stale inode by moving it before closing the original listener.
  const old = net.createServer();
  await new Promise(resolve => old.listen(`${file}.old`, resolve));
  await fs.rename(`${file}.old`, file);
  await new Promise(resolve => old.close(resolve));
  const stop = await serveBridge(file, () => source);
  try { assert.deepEqual(await requestSource(file), source); }
  finally { stop(); await fs.rm(dir, { recursive: true, force: true }); }
});

test('clipboard captured once, source route change fails before a split', async () => {
  let clipboardReads = 0, metadataReads = 0, splits = 0;
  await assert.rejects(openSideQuestion('t123', 'p123', {
    clipboard: async () => { clipboardReads++; return 'original'; },
    source: async () => ({ ...source, sessionID: ++metadataReads === 1 ? 'ses_original' : 'ses_changed' }),
    world: async () => world,
    split: async () => { splits++; },
  }), /changed during capture/);
  assert.equal(clipboardReads, 1);
  assert.equal(splits, 0);
});

test('fragmented UTF-8 metadata preserves Unicode directories', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-sq-'));
  const file = path.join(dir, 't1.sock');
  const expected = { ...source, directory: '/repo/日本語' };
  const bytes = Buffer.from(JSON.stringify({ data: expected }));
  const split = bytes.indexOf(Buffer.from('日')) + 1;
  const server = net.createServer(socket => {
    socket.once('data', () => {
      socket.write(bytes.subarray(0, split));
      setImmediate(() => socket.end(bytes.subarray(split)));
    });
  });
  await new Promise(resolve => server.listen(file, resolve));
  try { assert.deepEqual(await requestSource(file), expected); }
  finally { await new Promise(resolve => server.close(resolve)); await fs.rm(dir, { recursive: true, force: true }); }
});

test('draft-only route is applied to empty home, never a session, without submit', async () => {
  const routes = [];
  const ctx = { renderer: { idle: async () => {} }, ui: { router: {
    current: () => ({ type: 'home' }), navigate: route => routes.push(route),
  } } };
  const text = buildDraft(source, 'excerpt');
  assert.deepEqual(await prefillHome(ctx, text), { prefilled: true });
  assert.equal(routes[0].prompt.text, text);
  assert.deepEqual(routes[0].prompt.files, []);
  ctx.ui.router.current = () => ({ type: 'session', sessionID: 'ses_busy' });
  await assert.rejects(prefillHome(ctx, text), /no longer/);
  assert.equal(routes.length, 1);
});

test('draft transfer stays in local socket and does not become process arguments', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-sq-'));
  const file = path.join(dir, 't1.sock');
  let captured;
  const stop = await serveBridge(file, () => source, async text => { captured = text; return { prefilled: true }; });
  try {
    const text = buildDraft(source, 'quote\n$(touch /bad) 日本語');
    assert.deepEqual(await requestBridge(file, { type: 'prefill', text }), { prefilled: true });
    assert.equal(captured, text);
    await assert.rejects(requestBridge(file, { type: 'prefill', text }), /already received/);
    await assert.rejects(requestBridge(file, { type: 'unknown' }), /Unsupported/);
  } finally { stop(); await fs.rm(dir, { recursive: true, force: true }); }
});

test('renderer selection never substitutes the global clipboard', async () => {
  let reads = 0;
  let draft;
  await openSideQuestion('t123', 'p123', {
    clipboard: async () => { reads++; return 'unrelated clipboard'; },
    source: async () => ({ ...source, excerpt: 'OpenCode selected text' }),
    world: async () => world,
    split: async () => ({ terminal: 't124', pane: 'p124' }),
    prefill: async (_terminal, text) => { draft = text; },
  }, 'renderer');
  assert.equal(reads, 0);
  assert.ok(draft.includes('> OpenCode selected text'));
  assert.equal(draft.includes('unrelated clipboard'), false);
});

test('missing renderer selection and changed renderer selection fail before opening', async () => {
  let reads = 0, splits = 0;
  const deps = {
    source: async () => ({ ...source, excerpt: ++reads === 1 ? 'original' : 'different' }),
    world: async () => world,
    split: async () => { splits++; },
  };
  await assert.rejects(openSideQuestion('t123', 'p123', deps, 'renderer'), /changed during capture/);
  await assert.rejects(openSideQuestion('t123', 'p123', { ...deps, source: async () => source }, 'renderer'), /Select the passage/);
  assert.equal(splits, 0);
});

test('typed or pasted child drafts are never overwritten, even while still on home', async () => {
  for (const event of ['keypress', 'paste']) {
    const keyInput = new EventEmitter();
    const guard = createInputGuard({ keyInput });
    let navigated = false;
    const context = {
      renderer: { idle: async () => { keyInput.emit(event, 'already typing'); } },
      ui: { router: { current: () => ({ type: 'home' }), navigate: () => { navigated = true; } } },
    };
    await assert.rejects(prefillHome(context, buildDraft(source, 'excerpt'), guard.untouched), /was edited/);
    assert.equal(navigated, false);
    guard.dispose();
    assert.equal(keyInput.listenerCount('keypress'), 0);
    assert.equal(keyInput.listenerCount('paste'), 0);
  }
});

test('a valid renderer excerpt above 16 KiB survives the real metadata socket', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-sq-'));
  const file = path.join(dir, 't1.sock');
  const expected = { ...source, excerpt: '\t日本語\n'.repeat(5000) };
  assert.ok(Buffer.byteLength(expected.excerpt) < 65536);
  assert.ok(Buffer.byteLength(expected.excerpt) > 16384);
  const stop = await serveBridge(file, () => expected);
  try { assert.deepEqual(await requestSource(file), expected); }
  finally { stop(); await fs.rm(dir, { recursive: true, force: true }); }
});

test('native clipboard reads explicitly request UTF-8 in the GUI environment', async () => {
  const text = '日本語 · ┃ café 😀';
  const actual = await readClipboard(async (command, args, options) => {
    assert.equal(command, '/usr/bin/pbpaste');
    assert.deepEqual(args, []);
    assert.equal(options.env.LC_ALL, 'en_US.UTF-8');
    return { stdout: text };
  });
  assert.equal(actual, text);
});

test('renderer source capture enforces the same 64-KiB byte bound before IPC', () => {
  let selected = '日本語';
  const context = {
    renderer: { getSelection: () => ({ getSelectedText: () => selected }) },
    ui: { router: { current: () => ({ type: 'session', sessionID: source.sessionID }) } },
    data: { session: { get: () => ({ location: { directory: source.directory } }) } },
  };
  assert.equal(sourceInfo(context, {}, []).excerpt, selected);
  selected = '日'.repeat(22000);
  assert.throws(() => sourceInfo(context, {}, []), /64 KiB/);
});
