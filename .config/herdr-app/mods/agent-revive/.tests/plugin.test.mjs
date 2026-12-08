// OpenCode TUI plugin tests with a stubbed @opencode/plugin/tui and a fake hook.
// Run: node --test plugin.test.mjs   (AR_MOD = built mod folder)
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const MOD = path.resolve(process.env.AR_MOD);
const W = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), "ar-plugin-"));
fs.mkdirSync(`${W}/app/mods/agent-revive`, { recursive: true });
const LOG = `${W}/calls.log`;
// Fake recorder: logs its args; exit code from $W/code (default 0).
fs.writeFileSync(`${W}/app/mods/agent-revive/hook.sh`,
  `printf '%s|%s|%s|%s\\n' "$1" "$2" "$3" "$(pwd -P)" >> '${LOG}'; exit $(cat '${W}/code' 2>/dev/null || echo 0)\n`);
const src = fs.readFileSync(`${MOD}/opencode-plugin/tui.js`, "utf8");
assert.ok(src.includes('import { Plugin } from "@opencode/plugin/tui"'));
fs.writeFileSync(`${W}/tui.mjs`, src.replace('import { Plugin } from "@opencode/plugin/tui"', "const Plugin = { define: (d) => d }"));

process.env.HERDR_APP_HOME = `${W}/app`;
const DIR = fs.realpathSync(W);
const calls = () => (fs.existsSync(LOG) ? fs.readFileSync(LOG, "utf8").trim().split("\n").filter(Boolean) : []);
const reset = (code = 0) => { fs.rmSync(LOG, { force: true }); fs.writeFileSync(`${W}/code`, String(code)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function ctx(route, sessions) {
  return { ui: { router: { current: () => route() } },
    data: { session: { root: (id) => sessions[id]?.root ?? id, get: (id) => sessions[id]?.info } } };
}
const OID = "ses_e0a3537adffeffckxdwjL8XCzj";
const sessions = { [OID]: { info: { id: OID, location: { directory: DIR } } },
  ses_child00000000000000000001: { root: OID, info: { id: "ses_child00000000000000000001", parentID: OID } } };

const load = async () => (await import(`${W}/tui.mjs?${Math.random()}`)).default;

test("shape uses Plugin.define with id + setup", async () => {
  const p = await load();
  assert.equal(p.id, "herdr.agent-revive"); assert.equal(typeof p.setup, "function");
});

test("records root session once after the recorder succeeds", async () => {
  reset(0); process.env.HC_TERMINAL_ID = "t1";
  mock.timers.enable({ apis: ["setInterval"] });
  const p = await load();
  const stop = p.setup(ctx(() => ({ type: "session", sessionID: "ses_child00000000000000000001" }), sessions));
  await sleep(300);
  assert.deepEqual(calls(), [`opencode|${OID}|${DIR}|${DIR}`]);
  for (let i = 0; i < 3; i++) { mock.timers.tick(2000); await sleep(150); }
  assert.equal(calls().length, 1, "not re-reported after success");
  stop(); mock.timers.reset();
});

test("failure is retried (bounded); skip (3) is not retried", async () => {
  reset(1); process.env.HC_TERMINAL_ID = "t1";
  mock.timers.enable({ apis: ["setInterval"] });
  let p = await load();
  let stop = p.setup(ctx(() => ({ type: "session", sessionID: OID }), sessions));
  await sleep(200);
  for (let i = 0; i < 8; i++) { mock.timers.tick(2000); await sleep(150); }
  assert.equal(calls().length, 5);
  stop(); mock.timers.reset();
  reset(3);
  mock.timers.enable({ apis: ["setInterval"] });
  p = await load();
  stop = p.setup(ctx(() => ({ type: "session", sessionID: OID }), sessions));
  await sleep(200);
  for (let i = 0; i < 3; i++) { mock.timers.tick(2000); await sleep(150); }
  assert.equal(calls().length, 1);
  stop(); mock.timers.reset();
});

test("inactive outside Herdr, with explicit backends, or OPENCODE_DB; ignores home route", async () => {
  reset(0);
  delete process.env.HC_TERMINAL_ID;
  let p = await load();
  assert.equal(p.setup(ctx(() => ({ type: "session", sessionID: OID }), sessions)), undefined);
  process.env.HC_TERMINAL_ID = "t1";
  for (const a of ["--standalone", "--server", "--server=http://x"]) {
    process.argv.push(a);
    assert.equal((await load()).setup(ctx(() => ({ type: "session", sessionID: OID }), sessions)), undefined);
    process.argv.pop();
  }
  process.env.OPENCODE_DB = "x";
  assert.equal((await load()).setup(ctx(() => ({ type: "session", sessionID: OID }), sessions)), undefined);
  delete process.env.OPENCODE_DB;
  const stop = (await load()).setup(ctx(() => ({ type: "home" }), sessions));
  await sleep(200);
  stop();
  const stop2 = (await load()).setup(ctx(() => { throw new Error("boom"); }, sessions));
  await sleep(100); stop2();
  assert.equal(calls().length, 0);
});

test("cleanup", () => fs.rmSync(W, { recursive: true, force: true }));
