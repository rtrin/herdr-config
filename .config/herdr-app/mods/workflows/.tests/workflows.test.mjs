import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const catalogSource = await readFile(new URL("catalog.js", root), "utf8");
const mainSource = await readFile(new URL("main.js", root), "utf8");

async function harness({ checking = false, remote = false, gitCode = 0, installed = true, version = "opencode v2.3.0", gitWait } = {}) {
  const calls = [];
  const tasks = [];
  const context = vm.createContext({ console });
  let liveProps = {};
  let stale = false;
  const node = () => {
    let proxy;
    proxy = new Proxy({}, { get: (_target, key) => key === "then" ? undefined : (...args) => {
      if (key === "when" && args[0]) args[1](proxy);
      return proxy;
    } });
    return proxy;
  };
  const input = { new: ({ value = "" } = {}) => ({
    text: value, value() { return this.text; }, set_value(value) { this.text = value; },
    focus() { calls.push(["focus"]); }, release() { calls.push(["release"]); },
  }) };
  const space = { id: "local-space", machine: remote ? "remote" : null, active: true, folder: "/repo" };
  const modules = {
    "gpui-kit": { View: class {}, div: node },
    "gpui-base": { v_flex: node, h_flex: node, InputState: input, Input: { new: node }, TextareaState: input, Textarea: { new: node } },
    herdr: {
      checking: () => checking,
      closeOverlay: id => calls.push(["close", id]),
      exec: async (...args) => {
        calls.push(["exec", ...args]);
        if (args[0] === "git") { if (gitWait) await gitWait; return { code: gitCode }; }
        return { code: installed ? 0 : 1, stdout: version };
      },
      focused: () => ({ cwd: "/repo/worktree" }),
      home: () => "/home/test",
      layout: () => ({ id: "sidebar", size: { px: 268 } }),
      nextCommand: () => new Promise(() => {}),
      notify: data => calls.push(["notify", data]),
      openOverlay: data => calls.push(["open", data]),
      props: () => liveProps,
      run: (...args) => calls.push(["run", ...args]),
      spaces: () => [space],
      theme: () => ({}),
    },
  };
  const catalog = new vm.SourceTextModule(catalogSource, { context });
  const main = new vm.SourceTextModule(mainSource, { context });
  await catalog.link(() => {});
  await catalog.evaluate();
  await main.link(async name => {
    if (name === "./catalog.js") return catalog;
    const values = modules[name];
    assert.ok(values, `known module: ${name}`);
    return new vm.SyntheticModule(Object.keys(values), function () {
      for (const [key, value] of Object.entries(values)) this.setExport(key, value);
    }, { context });
  });
  await main.evaluate();
  const cx = {
    notify() { if (stale) throw new Error("closed or reloaded context"); }, focus_handle: () => ({}),
    spawn(fn) { tasks.push(fn(cx)); },
  };
  const view = new main.namespace.default();
  const init = p => { liveProps = p; view.init(undefined, cx); };
  const initDialog = () => init({ workflow: "review", overlay: "dialog-id", space: space.id, folder: "/repo" });
  return { view, cx, calls, tasks, init, initDialog, space, invalidate: () => { stale = true; }, catalog: catalog.namespace };
}

test("catalog has exactly the two installed skill IDs", async () => {
  const { catalog } = await harness();
  assert.deepEqual(Array.from(catalog.WORKFLOWS, item => item.skill), ["boundary-pr-review", "boundary-integration-implementation"]);
});

test("both workflows pass literal prompts via --prompt, never Herdr task or positional directory", async () => {
  const { catalog, space } = await harness();
  for (const id of ["review", "implement"]) {
    const task = 'https://github.com/hashicorp/boundary-mcp-server/pull/75\n$(touch /bad); "quote"';
    const args = catalog.launchArgs(id, task, "/repo/a 'quote'", space);
    assert.equal(args.folder, "/repo/a 'quote'");
    assert.deepEqual(Array.from(args.argv.slice(0, 2)), ["opencode", "--prompt"]);
    assert.equal(args.argv.length, 3);
    assert.equal(Object.hasOwn(args, "task"), false);
    assert.equal(args.space, space.id);
    assert.ok(args.argv[2].endsWith(task));
    assert.ok(args.argv[2].includes(`@${catalog.workflow(id).skill}`));
  }
});

test("invalid inputs, unknown workflows and remote/missing spaces fail closed", async () => {
  const { catalog, space } = await harness();
  for (const [id, task, folder, target] of [
    ["unknown", "task", "/repo", space], ["review", " ", "/repo", space],
    ["review", "task", "relative", space], ["review", "task", "/repo\nother", space],
    ["review", "task\0", "/repo", space], ["review", "x".repeat(20001), "/repo", space],
    ["review", "task", "/repo", null], ["review", "task", "/repo", { id: "remote", machine: "vps" }],
  ]) assert.throws(() => catalog.launchArgs(id, task, folder, target));
});

test("opening a row only opens a form and captures the originating space/cwd", async () => {
  const { view, calls } = await harness();
  view.open("review");
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "open");
  assert.equal(calls[0][1].props.space, "local-space");
  assert.equal(calls[0][1].props.folder, "/repo/worktree");
});

test("remote row cannot open a local workflow", async () => {
  const { view, calls } = await harness({ remote: true });
  view.open("review");
  assert.equal(calls[0][0], "notify");
  assert.ok(!calls.some(call => call[0] === "open" || call[0] === "run"));
});

for (const id of ["review", "implement"]) test(`${id}: Start launches once with absolute V2 path and explicit --prompt`, async () => {
  const { view, init, cx, calls, tasks, catalog, space } = await harness();
  init({ workflow: id, overlay: "dialog-id", space: space.id, folder: "/repo" });
  const task = 'https://hashicorp.atlassian.net/browse/ICU-20804\n$(touch /bad); "quote"';
  view.task.set_value(task);
  view.start(cx);
  view.start(cx);
  await Promise.all(tasks);
  const runs = calls.filter(call => call[0] === "run");
  assert.equal(runs.length, 1);
  assert.equal(runs[0][1], "tab.new");
  const expected = catalog.launchArgs(id, task, "/repo", space);
  assert.deepEqual(Array.from(runs[0][2].argv), ["/home/test/.opencode/bin/opencode", "--prompt", expected.argv[2]]);
  assert.equal(Object.hasOwn(runs[0][2], "task"), false);
  assert.equal(runs[0][2].folder, "/repo");
  assert.equal(runs[0][2].space, "local-space");
  assert.equal(calls.at(-1)[0], "close");
  assert.equal(calls.at(-1)[1], "dialog-id");
  assert.equal(view.error, "");
});

test("missing repo or missing OpenCode leaves the form open with an error", async () => {
  for (const options of [{ gitCode: 128 }, { installed: false }, { version: "1.18.31" }]) {
    const { view, initDialog, cx, calls, tasks } = await harness(options);
    initDialog();
    view.task.set_value("Review PR75");
    view.start(cx);
    await Promise.all(tasks);
    assert.ok(view.error);
    assert.equal(view.launching, false);
    assert.ok(!calls.some(call => call[0] === "run" || call[0] === "close"));
  }
});

test("Cancel during repository validation cannot launch a tab afterward", async () => {
  let release;
  const gitWait = new Promise(resolve => { release = resolve; });
  const { view, initDialog, cx, calls, tasks, invalidate } = await harness({ gitWait });
  initDialog();
  view.task.set_value("Review PR75");
  view.start(cx);
  view.close();
  invalidate();
  release();
  await Promise.all(tasks);
  assert.ok(!calls.some(call => call[0] === "run"));
  assert.equal(calls.filter(call => call[0] === "release").length, 2);
});

test("hot reload during validation cannot launch from an old generation", async () => {
  let release;
  const gitWait = new Promise(resolve => { release = resolve; });
  const { view, initDialog, cx, calls, tasks, invalidate } = await harness({ gitWait });
  initDialog();
  view.task.set_value("Review PR75");
  view.start(cx);
  invalidate();
  release();
  await Promise.all(tasks);
  assert.ok(!calls.some(call => call[0] === "run"));
});

test("origin space disappearing while validation runs cannot retarget another space", async () => {
  let release;
  const gitWait = new Promise(resolve => { release = resolve; });
  const { view, initDialog, cx, calls, tasks, space } = await harness({ gitWait });
  initDialog();
  view.task.set_value("Review PR75");
  view.start(cx);
  space.id = "another-space";
  release();
  await Promise.all(tasks);
  assert.match(view.error, /no longer available/);
  assert.ok(!calls.some(call => call[0] === "run"));
});

test("checking mode renders sidebar and both forms without executing or launching", async () => {
  const { view, cx, calls, tasks, init } = await harness({ checking: true });
  init({});
  view.render(cx);
  view.open("review");
  assert.equal(tasks.length, 0);
  for (const id of ["review", "implement"]) {
    init({ workflow: id, overlay: "check", space: "local-space", folder: "/repo" });
    view.render(cx);
    view.start(cx);
  }
  assert.deepEqual(calls, []);
});
