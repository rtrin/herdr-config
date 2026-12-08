import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const code = (await fs.readFile(new URL('./main.js', import.meta.url), 'utf8'))
  .replace(/^import .* from 'gpui-kit';$/m, 'const {View, div} = globalThis.__sideQuestionTest;')
  .replace(/^import .* from 'herdr';$/m, 'const {appHome, checking, exec, focused, nextCommand, notify, panes, run} = globalThis.__sideQuestionTest;');

async function exercise({ check = false, focus, paneList = [], result = { code: 0 }, commands = ['open'] }) {
  const calls = [];
  let task;
  const end = Error('end command stream');
  globalThis.__sideQuestionTest = {
    View: class {}, div: () => ({}), appHome: () => '/herdr', checking: () => check,
    focused: () => focus, panes: () => paneList,
    exec: async (...args) => { calls.push(['exec', ...args]); return result; },
    run: (...args) => calls.push(['run', ...args]), notify: data => calls.push(['notify', data]),
    nextCommand: async () => { if (!commands.length) throw end; return commands.shift(); },
  };
  const { default: Mod } = await import(`data:text/javascript,${encodeURIComponent(code)}#${Math.random()}`);
  new Mod().init({}, { spawn: fn => { task = fn({ notify() {} }).catch(e => { if (e !== end) throw e; }); } });
  await task;
  delete globalThis.__sideQuestionTest;
  return calls;
}

const focus = { terminal: 't123', pane: 'p123', selection: { start: { row: 1, col: 1 }, end: { row: 1, col: 3 } } };
const paneList = [{ pane: 'p123', terminal: 't123' }];

test('native check guard does not start commands or subprocesses', async () => {
  assert.deepEqual(await exercise({ check: true }), []);
});

test('one action copies the current selection before invoking the explicit target helper', async () => {
  const calls = await exercise({ focus, paneList });
  assert.deepEqual(calls[0], ['run', 'terminal.copy']);
  assert.deepEqual(calls[1], ['exec', 'node', ['/herdr/mods/side-question/open.mjs', 't123', 'p123', 'native']]);
  assert.equal(calls[2][1].level, 'success');
});

test('nonterminal focus and displayed replacement fail without copying or spawning', async () => {
  for (const f of [null, { ...focus, terminal: 't124' }, { ...focus, terminal: 'remote/t123' }]) {
    const calls = await exercise({ focus: f, paneList });
    assert.equal(calls.length, 1);
    assert.equal(calls[0][0], 'notify');
    assert.equal(calls[0][1].level, 'error');
  }
});

test('OpenCode-owned selection is requested without reading an unrelated clipboard', async () => {
  const calls = await exercise({ focus: { ...focus, selection: null }, paneList });
  assert.deepEqual(calls[0], ['exec', 'node', ['/herdr/mods/side-question/open.mjs', 't123', 'p123', 'renderer']]);
  assert.equal(calls.some(c => c[0] === 'run'), false);
});

test('helper failure is reported rather than pretending a draft opened', async () => {
  const calls = await exercise({ focus, paneList, result: { code: 1, stderr: 'not ready' } });
  assert.equal(calls.at(-1)[1].level, 'error');
  assert.equal(calls.at(-1)[1].body, 'not ready');
});
