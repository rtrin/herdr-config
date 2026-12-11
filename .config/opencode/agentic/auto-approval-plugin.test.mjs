import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { Effect } from "effect";

const pluginPath = path.resolve(
  import.meta.dirname,
  "../plugins/agentic-auto-approval-v2.js",
);
const source = fs.readFileSync(pluginPath, "utf8");

async function loadPlugin(readFileSync) {
  const module = new vm.SourceTextModule(source, {
    identifier: pluginPath,
  });
  await module.link(async (specifier) => {
    if (specifier === "node:fs") {
      return new vm.SyntheticModule(["default"], function () {
        this.setExport("default", { readFileSync });
      });
    }
    const imported = await import(specifier);
    return new vm.SyntheticModule(Object.keys(imported), function () {
      for (const [key, value] of Object.entries(imported)) this.setExport(key, value);
    });
  });
  await module.evaluate();
  return module.namespace.default;
}

async function register(readFileSync) {
  const plugin = await loadPlugin(readFileSync);
  const hooks = { permission: {}, session: {} };
  const ctx = {
    permission: {
      hook: (name, callback) =>
        Effect.sync(() => {
          hooks.permission[name] = callback;
        }),
    },
    session: {
      hook: (name, callback) =>
        Effect.sync(() => {
          hooks.session[name] = callback;
        }),
    },
  };
  await Effect.runPromise(plugin.effect(ctx));
  return hooks;
}

function fileReader(value, { error } = {}) {
  const calls = [];
  return {
    calls,
    readFileSync(file, encoding) {
      calls.push([file, encoding]);
      if (error) throw error;
      return value;
    },
  };
}

test("permission hook preserves existing decisions and allows ask only when enabled", async () => {
  for (const [value, expected] of [
    ['{"workbench.auto-approve":true}', "allow"],
    ['{"workbench.auto-approve":false}', "ask"],
    ['{}', "ask"],
    ['{"workbench.auto-approve":"true"}', "ask"],
    ["null", "ask"],
    ["{", "ask"],
  ]) {
    const reader = fileReader(value);
    const hooks = await register(reader.readFileSync.bind(reader));
    const evaluate = { effect: "ask" };
    await Effect.runPromise(hooks.permission.evaluate(evaluate));
    assert.equal(evaluate.effect, expected, value);
    assert.deepEqual(reader.calls.at(-1)?.[1], "utf8");
    for (const effect of ["allow", "deny"]) {
      const unchanged = { effect };
      await Effect.runPromise(hooks.permission.evaluate(unchanged));
      assert.equal(unchanged.effect, effect);
    }
  }

  const reader = fileReader("", { error: new Error("unavailable") });
  const hooks = await register(reader.readFileSync.bind(reader));
  const evaluate = { effect: "ask" };
  await Effect.runPromise(hooks.permission.evaluate(evaluate));
  assert.equal(evaluate.effect, "ask");
});

test("context hook reads current toggle on every call, preserving systems and child-session scope", async () => {
  let current = '{"workbench.auto-approve":true}';
  const reader = fileReader("");
  reader.readFileSync = (file, encoding) => {
    reader.calls.push([file, encoding]);
    return current;
  };
  const hooks = await register(reader.readFileSync);

  for (const [state, mode] of [
    [true, "ON"],
    [false, "OFF"],
  ]) {
    current = JSON.stringify({ "workbench.auto-approve": state });
    const event = {
      sessionID: "parent",
      system: [{ type: "text", text: "existing system prompt" }],
    };
    await Effect.runPromise(hooks.session.context(event));
    assert.equal(event.system.length, 2);
    assert.equal(event.system[0].text, "existing system prompt");
    assert.ok(event.system[1].text.includes(`auto-approval is ${mode}`));
    if (mode === "ON") {
      for (const phrase of [
        "up to two repair rounds",
        "separate explicit approval",
        "does not resolve semantic choices",
        "satisfy actual decision or human-approval gates",
        "wait for owner",
        "not an answer to a pending question or form",
        "replay uncertain submissions",
        "explicit stops",
      ]) {
        assert.ok(event.system[1].text.includes(phrase), phrase);
      }
    } else {
      assert.match(event.system[1].text, /A prior ON state does not persist/);
      assert.match(event.system[1].text, /Separate explicit user approvals remain valid/);
    }
  }

  const child = { sessionID: "child", system: [] };
  await Effect.runPromise(hooks.session.context(child));
  assert.match(child.system[0].text, /auto-approval is OFF/);
  assert.equal(reader.calls.length, 3);
});

test("context hook fails closed for invalid or unreadable settings", async () => {
  for (const value of [
    '{"workbench.auto-approve":false}',
    '{"workbench.auto-approve":"true"}',
    "{}",
    "null",
    "{",
    new Error("unavailable"),
  ]) {
    const hooks = await register(() => {
      if (value instanceof Error) throw value;
      return value;
    });
    const event = { sessionID: "existing", system: [] };
    await Effect.runPromise(hooks.session.context(event));
    assert.match(event.system[0].text, /auto-approval is OFF/);
  }
});
