// Synthetic host tests. Native rendering and terminal creation are verified separately in Herdr.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

async function harness(mode) {
  const nodes = new Map(), saved = new Map(), commands = [], spawned = [];
  const state = { copied: null, mode, modelPanes: [], modelSpaces: [], executions: [] };
  function element() {
    let id;
    const node = new Proxy({}, { get(obj, key) {
      if (key in obj) return obj[key];
      if (key === 'then') return undefined;
      return (...args) => {
        if (key === 'id') { id = args[0]; nodes.set(id, node); }
        if (key === 'on_click') node.click = args[0];
        if (key === 'when' && args[0]) args[1](node);
        return node;
      };
    }, set(obj, key, value) { obj[key] = value; return true; } });
    return node;
  }
  function textarea({ value = '' } = {}) {
    const handlers = {};
    return { value: () => value, set_value: next => { value = next; }, focus() {}, on: (event, handler) => { handlers[event] = handler; },
      change(next) { value = next; handlers.change?.({}, cx); } };
  }
  const cx = { focus_handle: () => ({}), notify() {}, timer: { after() {}, every() {} },
    spawn: fn => { const job = fn(cx); spawned.push(job); }, write_to_clipboard: text => { state.copied = text; } };
  const host = {
    theme: () => ({}), props: () => ({ mode: state.mode }), spaces: () => state.modelSpaces,
    panes: () => state.modelPanes, focused: () => ({ space: 's1', cwd: '/repo' }), checking: () => true,
    layout: () => null, shared: key => saved.get(key), setShared: (key, value) => saved.set(key, value),
    run: (...args) => commands.push(args), openOverlay: (...args) => commands.push(['overlay', ...args]), closeOverlay() {},
    nextCommand: () => new Promise(() => {}), knownAgents: async () => [{ key: 'opencode', installed: true, run: ['opencode'] }],
    exec: async (...args) => { state.executions.push(args); return state.exec ? state.exec(...args) : { code: 0, stdout: '', stderr: '' }; },
    home: () => '/home/test', readTextFile: async () => null, writeTextFile: async () => null,
  };
  const kit = { View: class {}, div: element };
  const base = { v_flex: element, h_flex: element, TextareaState: { new: textarea }, Textarea: { new: element } };
  const modules = new Map();
  const synthetic = (name, values) => new vm.SyntheticModule(Object.keys(values), function () {
    for (const [key, value] of Object.entries(values)) this.setExport(key, value);
  }, { identifier: name });
  modules.set('gpui-kit', synthetic('gpui-kit', kit));
  modules.set('gpui-base', synthetic('gpui-base', base));
  modules.set('herdr', synthetic('herdr', host));
  modules.set('./prompts.js', new vm.SourceTextModule(await readFile(new URL('./prompts.js', import.meta.url), 'utf8')));
  const main = new vm.SourceTextModule(await readFile(new URL('./main.js', import.meta.url), 'utf8'));
  await main.link(name => modules.get(name)); await main.evaluate();
  const view = new main.namespace.default(); view.init({}, cx);
  return { view, cx, nodes, state, saved, commands, spawned };
}

test('all five drafts render, copy exact current text, and never run commands', async () => {
  for (const mode of ['goal', 'orchestrator', 'priority', 'readable', 'design']) {
    const h = await harness(mode);
    h.view.render(h.cx);
    const copy = h.nodes.get('copy-workflow');
    assert.ok(copy, mode);
    copy.click({}, h.cx);
    assert.equal(h.state.copied, h.view.output.value());
    assert.equal(h.commands.length, 0);
    assert.equal(h.state.executions.length, 0);
  }
});

test('feature edits and lead-workflow selection rebuild and persist the complete draft', async () => {
  const h = await harness('goal');
  h.view.render(h.cx);
  h.view.feature.change('Add reminder notifications');
  h.nodes.get('use-lead-workflow').click({}, h.cx);
  assert.ok(h.view.output.value().includes('FEATURE REQUEST:\nAdd reminder notifications'));
  assert.ok(h.view.output.value().includes('agentic-workflow'));
  assert.equal(h.saved.get('workbench.draft.goal').output, h.view.output.value());
  assert.equal(h.commands.length, 0);
});

test('template creates only a new tab, targets explicit panes and submits no agent task', async () => {
  const h = await harness('sidebar');
  h.state.modelSpaces = [{ id: 's1', folder: '/repo', tabs: [] }];
  h.state.exec = (_bin, args) => {
    const [_, command, json] = args, parameters = JSON.parse(json);
    assert.equal(parameters.task, undefined);
    if (command === 'tab.new') {
      assert.equal(parameters.focus, false);
      assert.equal(parameters.space, 's1');
      h.state.modelPanes.push({ pane: 'agent-pane', tab: 'new-tab' });
      return { code: 0, stdout: '{"tab":"new-tab"}' };
    }
    if (command === 'pane.split') {
      assert.ok(['agent-pane', 'diff-pane'].includes(parameters.pane));
      return { code: 0, stdout: JSON.stringify({ pane: parameters.mod ? 'diff-pane' : 'shell-pane' }) };
    }
    return { code: 0, stdout: '{}' };
  };
  h.view.template(h.cx); h.view.template(h.cx); // Busy guard prevents duplicate launches.
  await Promise.all(h.spawned);
  assert.equal(h.view.error, '');
  assert.equal(h.state.executions.filter(([, args]) => args[1] === 'tab.new').length, 1);
  assert.equal(h.state.executions.filter(([, args]) => args[1] === 'pane.split').length, 2);
  assert.equal(h.state.executions.some(([, args]) => /close|kill|remove/.test(args[1])), false);
});

test('global auto-approval switch is above Agentic coding and persists its state', async () => {
  const h = await harness('sidebar');
  h.state.modelSpaces = [{ id: 's1', folder: '/repo', tabs: [] }];
  h.view.render(h.cx);
  const ids = [...h.nodes.keys()];
  assert.ok(ids.indexOf('global-auto-approval') < ids.indexOf('heading-Agentic coding'));
  h.nodes.get('global-auto-approval').click({}, h.cx);
  assert.equal(h.saved.get('workbench.auto-approve'), true);
  assert.equal(h.view.autoApprove, true);
});

test('failed template keeps partially created panes and reports the failure', async () => {
  const h = await harness('sidebar');
  h.state.modelSpaces = [{ id: 's1', folder: '/repo', tabs: [] }];
  h.state.exec = (_bin, args) => args[1] === 'tab.new' ? { code: 0, stdout: '{"tab":"new-tab"}' } : { code: 1, stderr: 'failure' };
  h.view.template(h.cx); await Promise.all(h.spawned);
  assert.ok(h.view.error.includes('were kept'));
  assert.equal(h.view.busy, false);
  assert.equal(h.state.executions.length, 1);
});
