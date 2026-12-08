// Synthetic host coverage; native Herdr rendering and live OpenCode are separate checks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

async function harness({ remote = false, autoApprove = false } = {}) {
  const nodes = new Map(), executions = [], spawned = [], commands = [];
  const task = { id: 'task-fixture', state: 'queued', payload: { repo: '/repo with spaces', title: 'Fixture', task: 'literal $() task', lane: 'normal', readonly: false, ui: false, max_minutes: 45, max_cost_usd: 10, max_repairs: 2, profile: { checks: [{ name: 'unit', argv: ['npm', 'test'] }] } }, runtime: {} };
  function element() {
    const node = new Proxy({}, { get(obj, key) {
      if (key in obj) return obj[key];
      if (key === 'then') return undefined;
      return (...args) => {
        if (key === 'id') nodes.set(args[0], node);
        if (key === 'on_click') node.click = args[0];
        if (key === 'when' && args[0]) args[1](node);
        return node;
      };
    } });
    return node;
  }
  const textarea = ({ value = '' } = {}) => ({ value: () => value, set_value: next => { value = next; } });
  const cx = { focus_handle: () => ({}), notify() {}, timer: { every() {} }, spawn: fn => spawned.push(fn(cx)), write_to_clipboard() {} };
  const host = { theme: () => ({}), props: () => ({}), shared: key => key === 'workbench.auto-approve' && autoApprove,
    focused: () => ({ space: 'space-1', cwd: '/repo with spaces' }),
    spaces: () => [{ id: 'space-1', machine: remote ? 'remote' : null, tabs: [] }], panes: () => [], checking: () => true,
    closeOverlay() {}, nextCommand: () => new Promise(() => {}), knownAgents: async () => [{ key: 'opencode', installed: true, run: ['opencode'] }], run: (...args) => commands.push(args),
    exec: async (bin, args) => {
      executions.push([bin, args]);
      const command = args[1];
      if (command === 'list') return { code: 0, stdout: JSON.stringify({ ok: true, data: [task] }) };
      return { code: 0, stdout: JSON.stringify({ ok: true, data: { ...task, state: command === 'start' ? 'starting' : task.state } }) };
    } };
  const synthetic = (name, values) => new vm.SyntheticModule(Object.keys(values), function () {
    for (const [key, value] of Object.entries(values)) this.setExport(key, value);
  });
  const modules = new Map([
    ['gpui-kit', synthetic('gpui-kit', { View: class {}, div: element })],
    ['gpui-base', synthetic('gpui-base', { v_flex: element, h_flex: element, TextareaState: { new: textarea }, Textarea: { new: element } })],
    ['herdr', synthetic('herdr', host)],
  ]);
  const main = new vm.SourceTextModule(await readFile(new URL('./main.js', import.meta.url), 'utf8'));
  await main.link(name => modules.get(name)); await main.evaluate();
  const view = new main.namespace.default(); view.init({}, cx);
  const settle = async () => { for (let i = 0; i < spawned.length; i++) await spawned[i]; };
  return { view, cx, nodes, executions, commands, task, settle };
}

test('opening panel never creates or submits work', async () => {
  const h = await harness();
  h.view.render(h.cx);
  assert.ok(h.nodes.get('task-preview'));
  assert.equal(h.executions.length, 0);
});

test('preview freezes task via argv and only explicit approval starts it', async () => {
  const h = await harness();
  h.view.title.set_value('Fixture');
  h.view.task.set_value('literal $(do-not-execute) and "quoted"');
  h.view.queue(h.cx); h.view.queue(h.cx); // Busy guard.
  await h.settle();
  assert.equal(h.executions.filter(([, args]) => args[1] === 'create').length, 1);
  const [, args] = h.executions.find(([, args]) => args[1] === 'create');
  const payload = JSON.parse(args.at(-1));
  assert.equal(payload.task, 'literal $(do-not-execute) and "quoted"');
  assert.equal(h.executions.some(([, args]) => args[1] === 'start'), false);
  h.view.render(h.cx);
  h.nodes.get('task-run').click({}, h.cx);
  await h.settle();
  const starts = h.executions.filter(([, args]) => args[1] === 'start');
  assert.equal(starts.length, 1);
  assert.equal(starts[0][1].includes('--approved'), true);
  assert.equal(h.commands.length, 0, 'no terminal typing or rearrangement');
});

test('global auto-approval starts a queued task after creation', async () => {
  const h = await harness({ autoApprove: true });
  h.view.title.set_value('Fixture');
  h.view.task.set_value('run automatically');
  h.view.queue(h.cx);
  await h.settle();
  assert.equal(h.executions.filter(([, args]) => args[1] === 'create').length, 1);
  assert.equal(h.executions.filter(([, args]) => args[1] === 'start').length, 1);
  assert.equal(h.view.preview, false);
});

test('remote execution is refused before task creation', async () => {
  const h = await harness({ remote: true });
  h.view.queue(h.cx); await h.settle();
  assert.match(h.view.error, /local workspaces only/);
  assert.equal(h.executions.length, 0);
});

test('opening saved queued task requires review before approval', async () => {
  const h = await harness();
  h.view.selected = h.task;
  h.view.preview = false;
  h.view.render(h.cx);
  h.nodes.get('task-run').click({}, h.cx);
  await h.settle();
  assert.equal(h.view.preview, true);
  assert.equal(h.executions.length, 0);
});

test('high-risk plan requires a separate explicit approval action', async () => {
  const h = await harness();
  h.view.selected = { ...h.task, state: 'awaiting_plan_approval', runtime: { plan: 'Reviewed fixture plan', plan_review: { verdict: 'pass', findings: [] } } };
  h.view.render(h.cx);
  h.nodes.get('task-approve-plan').click({}, h.cx);
  assert.equal(h.executions.length, 0);
  h.view.render(h.cx);
  h.nodes.get('task-approve-plan').click({}, h.cx);
  await h.settle();
  assert.equal(h.executions.filter(([, args]) => args[1] === 'approve-plan').length, 1);
});

test('stale refresh cannot replace a newer reviewed selection or approve the wrong task', async () => {
  const h = await harness();
  const first = { ...h.task, id: 'task-A' }, second = { ...h.task, id: 'task-B' };
  let resolveShow, started;
  const showing = new Promise(resolve => { started = resolve; });
  const pending = new Promise(resolve => { resolveShow = resolve; });
  const calls = [];
  h.view.call = async (command, args) => {
    calls.push([command, args]);
    if (command === 'list') return [first, second];
    if (command === 'show' && args[0] === first.id) { started(); return pending; }
    return second;
  };
  h.view.select(first);
  h.view.refresh(h.cx);
  await showing;
  h.view.select(second);
  h.view.render(h.cx);
  h.nodes.get('task-run').click({}, h.cx); // Review B, not A.
  resolveShow(first);
  await h.settle();
  assert.equal(h.view.selected.id, second.id);
  assert.equal(h.view.previewTask, second.id);
  h.view.render(h.cx);
  h.nodes.get('task-run').click({}, h.cx);
  await h.settle();
  const starts = calls.filter(([command]) => command === 'start');
  assert.equal(starts.length, 1);
  assert.equal(starts[0][1][0], second.id);
});

test('approval token for a different task is never accepted', async () => {
  const h = await harness();
  h.view.select(h.task, true);
  h.view.selected = { ...h.task, id: 'task-other' }; // Defensive against any missed selection path.
  h.view.execute(h.cx);
  await h.settle();
  assert.equal(h.executions.length, 0);
});
