import { test } from "node:test";
import assert from "node:assert/strict";
const { makeDeps } = await import(process.env.AR_MOD + "/deps.js");
const SID = "ses_e0a3537adffeffckxdwjL8XCzj";
const HOME = "/Users/u";
const CWD = "/Users/u/dev/my proj";

function fixture({ version = "opencode v2.3.0", peers = [], peerRecords = {},
  start = "Fri Dec 4 11:22:29 2026", boot = "1796404819" } = {}) {
  const calls = [];
  const host = {
    home: () => HOME, terminals: () => peers,
    readTextFile: async path => peerRecords[path.split("/").pop().replace(/\.json$/, "")] ?? null,
    exec: async (cmd, args, options) => {
      if (cmd === "/usr/bin/env") return { code: 0, stdout: start, stderr: "" };
      if (cmd === "/usr/sbin/sysctl") return { code: 0, stdout: `{ sec = ${boot}, usec = 0 }`, stderr: "" };
      calls.push({ cmd, args, options });
      assert.equal(cmd, HOME + "/.opencode/bin/opencode", "must not resolve GUI PATH's Homebrew V1");
      const stdout = args[0] === "--version" ? version : args[0] === "service" ? "{}" :
        JSON.stringify({ id: SID, location: { directory: CWD } });
      return { code: 0, stdout, stderr: "" };
    },
    hc: async ([, address]) => ({ code: 0, stdout: JSON.stringify(peers.find(p => p.address === address)), stderr: "" }),
  };
  return { calls, deps: makeDeps(host, "/records", { mode: "dry-run" }) };
}

test("service checks and session lookup both use pinned V2, independent of PATH", async () => {
  const f = fixture();
  assert.deepEqual(await f.deps.opencodeCheck(SID, CWD), { ok: true });
  assert.deepEqual(f.calls.map(c => c.args), [["--version"], ["service", "get"], ["api", "get", `/api/session/${SID}`]]);
  assert.ok(f.calls.every(c => c.options.cwd === CWD));
});

test("wrong version fails closed before service lookup", async () => {
  const f = fixture({ version: "1.18.31" });
  assert.equal((await f.deps.opencodeCheck(SID, CWD)).ok, false);
  assert.equal(f.calls.length, 1);
});

test("live peer reports detect the exact session, not a title or a stale shell report", async () => {
  const peer = { address: "t9", state: "live", reported: true, status: { app: "opencode" }, records: { [SID]: { app: "opencode" } } };
  const f = fixture({ peers: [peer] });
  assert.deepEqual(await f.deps.runningSession({ terminal: "t1", id: SID }), { ok: true, terminal: "t9" });
  assert.deepEqual(await f.deps.runningSession({ terminal: "t9", id: SID }), { ok: true, terminal: null });
  assert.deepEqual(await f.deps.runningSession({ terminal: "t1", id: SID + "other" }), { ok: true, terminal: null });
  peer.reported = false;
  assert.deepEqual(await f.deps.runningSession({ terminal: "t1", id: SID }), { ok: true, terminal: null });
});

test("unverifiable active peers prevent recovery", async () => {
  const peer = { address: "t9", state: "live", reported: true, status: { app: "opencode" } };
  const f = fixture({ peers: [peer] });
  assert.equal((await f.deps.runningSession({ terminal: "t1", id: SID })).ok, false);
});

const idlePeer = () => ({ address: "t9", state: "live", reported: true, pid: 200,
  status: { app: "opencode", state: "idle" }, foreground: { cwd: CWD } });
const idleRecord = (changes = {}) => JSON.stringify({ v: 1, state: "active", agent: "opencode", id: SID,
  terminal: "t9", cwd: CWD, top_pid: "200", top_start: "Fri Dec 4 11:22:29 2026",
  boot: "1796404819", backend: "service", ...changes });

test("idle peer without OSC IDs is verified through process-bound recorder metadata", async () => {
  const f = fixture({ peers: [idlePeer()], peerRecords: { t9: idleRecord() } });
  assert.deepEqual(await f.deps.runningSession({ terminal: "t1", id: SID }), { ok: true, terminal: "t9" });
  assert.deepEqual(await f.deps.runningSession({ terminal: "t1", id: SID + "different" }), { ok: true, terminal: null });
});

test("idle peer fallback rejects stale PID, start, boot, cwd and closed records", async () => {
  for (const changes of [{ top_pid: "199" }, { top_start: "yesterday" }, { boot: "1000" },
    { cwd: "/other" }, { state: "closed" }, { terminal: "t8" }]) {
    const f = fixture({ peers: [idlePeer()], peerRecords: { t9: idleRecord(changes) } });
    assert.equal((await f.deps.runningSession({ terminal: "t1", id: SID })).ok, false, JSON.stringify(changes));
  }
});
