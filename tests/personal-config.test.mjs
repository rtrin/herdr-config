import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const app = path.join(root, '.config/herdr-app');
const read = async file => JSON.parse(await fs.readFile(file, 'utf8'));
function* nodes(value) {
  if (Array.isArray(value)) { for (const child of value) yield* nodes(child); }
  else if (value && typeof value === 'object') {
    yield value;
    for (const child of Object.values(value)) yield* nodes(child);
  }
}

for (const layout of ['main-prs', 'workbench']) test(`${layout}: workflows extend the existing layout with resolvable modules`, async () => {
  const tree = [...nodes(await read(path.join(app, `layouts/${layout}.json`)))];
  assert.equal(tree.filter(node => node.id === 'workflows').length, 1);
  assert.equal(tree.find(node => node.id === 'workflows').content.mod, 'workflows');
  assert.equal(tree.find(node => node.id === 'spaces').content.mod, 'spaces');
  assert.equal(tree.find(node => node.id === 'tabs').content.mod, 'tabs-prs');
  assert.equal(tree.filter(node => node.id === 'side-question').length, 1);
  if (layout === 'workbench') assert.equal(tree.find(node => node.id === 'workbench-tools').content.mod, 'workbench');
  for (const node of tree) if (node.mod) await fs.access(path.join(app, 'mods', node.mod, 'main.js'));
});

test('all added shortcut panels are bundled; pane navigation and both layout aliases are retained', async () => {
  const keys = await read(path.join(app, 'keys.json'));
  for (const shortcut of ['ctrl-shift-o', 'cmd-shift-m', 'cmd-shift-k']) {
    const mod = keys.global[shortcut].split(':')[1];
    await fs.access(path.join(app, 'mods', mod, 'main.js'));
  }
  assert.equal(keys.global['cmd-shift-a'], 'side-question.open');
  assert.equal(keys.global['cmd-shift-s'].args.mod, 'skills');
  assert.equal(keys.global['cmd-alt-left'], 'pane.go:left');
  assert.equal(keys.global['cmd-alt-right'], 'pane.go:right');
  assert.equal(keys.global['cmd-alt-['], 'space.prev');
  assert.equal(keys.global['cmd-alt-]'], 'space.next');
  assert.deepEqual(keys['layout:main-prs'], keys['layout:workbench']);
});

test('relative plugin registrations and recorder copies resolve; auto-approval stays off', async () => {
  const cli = await read(path.join(root, '.config/opencode/cli.json'));
  for (const plugin of ['./herdr-opencode', './plugins/agent-revive', './plugins/herdr-side-question']) {
    assert.ok(cli.plugins.includes(plugin));
    await fs.access(path.join(root, '.config/opencode', plugin, 'tui.js'));
  }
  assert.equal(await fs.readFile(path.join(root, '.config/opencode/plugins/agent-revive/tui.js'), 'utf8'),
    await fs.readFile(path.join(app, 'mods/agent-revive/opencode-plugin/tui.js'), 'utf8'));
  const config = await read(path.join(root, '.config/opencode/agentic/config.json'));
  assert.equal(config.auto_approve, false);
  assert.equal(config.unattended, false);
});
