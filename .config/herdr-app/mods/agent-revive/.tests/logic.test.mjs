// Unit tests for agent-revive logic.js. Run: node --test logic.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
const L = await import(process.env.AR_MOD + "/logic.js");

const HOME = "/Users/u";
const CID = "0b7c1f2e-3a4b-4c5d-8e9f-0123456789ab";
const OID = "ses_e0a3537adffeffckxdwjL8XCzj";
const CWD = "/Users/u/dev/my proj";
const claudeT = `${HOME}/.claude/projects/${CWD.replace(/[^A-Za-z0-9]/g, "-")}/${CID}.jsonl`;

const rec = (o = {}) => ({ v: 1, state: "active", agent: "claude", id: CID, terminal: "t1", cwd: CWD,
  top_pid: "100", top_start: "Thu Nov 19 10:00:00 2026", boot: "1000", transcript: claudeT, ...o });
const facts = (o = {}) => ({ address: "t1", state: "live", parent: null, template: null, keep: true,
  labels: { "herdr.space": "s", "herdr.tab": "t" }, pid: 200, argv: ["/bin/zsh", "-l"],
  foreground: { pid: 200, name: "zsh", argv: ["-zsh"], cwd: "/" }, status: null, ...o });

test("quoting and command text", () => {
  assert.equal(L.quote("a'b"), `'a'\\''b'`);
  assert.throws(() => L.quote("a\nb"));
  assert.throws(() => L.quote("a\u0007"));
  assert.equal(L.commandText(rec()), `cd -- '/Users/u/dev/my proj' && 'claude' '--resume' '${CID}'`);
  assert.equal(L.commandText(rec({ agent: "codex" })), `cd -- '/Users/u/dev/my proj' && 'codex' 'resume' '${CID}'`);
  assert.equal(L.commandText(rec({ agent: "opencode", id: OID }), HOME), `cd -- '/Users/u/dev/my proj' && '/Users/u/.opencode/bin/opencode' '-s' '${OID}'`);
  const evil = L.commandText(rec({ cwd: "/tmp/x'; rm -rf ~; echo '$(id)`x`" }));
  assert.equal(evil, `cd -- '/tmp/x'\\''; rm -rf ~; echo '\\''$(id)\`x\`' && 'claude' '--resume' '${CID}'`);
  assert.ok(!L.commandText(rec()).includes("--no-daemon"));
  assert.ok(!/dangerously|bypass|--yolo|--auto/.test(L.commandText(rec())));
});

test("session id validation", () => {
  assert.ok(L.validId("claude", CID));
  assert.ok(!L.validId("claude", CID.toUpperCase()));
  assert.ok(!L.validId("claude", "-" + CID.slice(1)));
  assert.ok(!L.validId("claude", CID + "\n"));
  assert.ok(L.validId("codex", CID.toUpperCase()));
  assert.ok(!L.validId("codex", "thr_123"));
  assert.ok(L.validId("opencode", OID));
  assert.ok(!L.validId("opencode", "ses_x;rm"));
  assert.ok(!L.validId("opencode", "--help"));
  assert.ok(!L.validId("agy", "x"));
  assert.throws(() => L.resumeArgv("opencode", "-s"));
});

test("cwd validation", () => {
  assert.ok(L.validCwd("/a/b"));
  for (const c of ["a/b", "-rf", "/a/../b", "/a/./b", "/a\nb", "", null]) assert.ok(!L.validCwd(c), String(c));
});

test("interactive shell detection", () => {
  assert.ok(L.isInteractiveShellArgv(["/bin/zsh", "-l"]));
  assert.ok(L.isInteractiveShellArgv(["-zsh"]));
  assert.ok(L.isInteractiveShellArgv(["bash", "--login", "-i"]));
  assert.ok(!L.isInteractiveShellArgv(["zsh", "-c", "claude"]));
  assert.ok(!L.isInteractiveShellArgv(["bash", "script.sh"]));
  assert.ok(!L.isInteractiveShellArgv(["fish"]));
  assert.ok(!L.isInteractiveShellArgv(["claude"]));
});

test("shellReady rejects unsafe terminals", () => {
  assert.ok(L.shellReady(facts()).ok);
  const bad = [
    { state: "finished" }, { address: "vps/t1" }, { parent: "t0" }, { template: "x" }, { keep: false },
    { labels: {} }, { argv: ["/bin/zsh", "-c", "x"] },
    { foreground: { pid: 300, name: "claude", argv: ["claude"] } },
    { foreground: { pid: 300, name: "zsh", argv: ["zsh"] } }, // nested shell
    { foreground: { pid: 200, name: "fish", argv: ["fish"] } },
    { foreground: null }, { status: { state: "working" } }, { pid: null },
  ];
  for (const b of bad) assert.ok(!L.shellReady(facts(b)).ok, JSON.stringify(b));
});

test("parseRecord", () => {
  assert.ok(L.parseRecord(JSON.stringify(rec())));
  assert.equal(L.parseRecord("{"), null);
  assert.equal(L.parseRecord(JSON.stringify(rec({ v: 2 }))), null);
  assert.equal(L.parseRecord(JSON.stringify(rec({ id: "x" }))), null);
  assert.equal(L.parseRecord(JSON.stringify(rec({ agent: "agy" }))), null);
  assert.equal(L.parseRecord(JSON.stringify(rec({ cwd: "rel" }))), null);
  assert.equal(L.parseRecord(JSON.stringify(rec({ top_pid: "1;2" }))), null);
  assert.equal(L.parseRecord(JSON.stringify(rec({ state: "weird" }))), null);
});

test("decide: recovery evidence", () => {
  const p = { curStart: "Fri Nov 20 09:00:00 2026", oldStart: "", boot: "2000" };
  assert.equal(L.decide(rec(), facts(), p, 0).act, "resume"); // reboot
  assert.equal(L.decide(rec(), facts(), { ...p, boot: "1000" }, 0).act, "resume"); // old shell gone
  // PID changed but recorded shell still alive with same start: not a recovery.
  assert.equal(L.decide(rec(), facts(), { ...p, boot: "1000", oldStart: rec().top_start }, 0).act, "unsupported");
  // Same pid + start + boot: user quit the agent.
  assert.equal(L.decide(rec(), facts({ pid: 100 }), { curStart: rec().top_start, oldStart: rec().top_start, boot: "1000" }, 0).act, "forget");
  // PID reused after reboot (same pid, other start/boot): recovery.
  assert.equal(L.decide(rec(), facts({ pid: 100 }), { ...p, oldStart: p.curStart }, 0).act, "resume");
  // Non-active states never resume.
  for (const s of ["claimed", "failed", "resumed"]) assert.equal(L.decide(rec({ state: s }), facts(), p, 0).act, "unsupported");
  // Resumed grace.
  const same = { curStart: rec().top_start, oldStart: rec().top_start, boot: "1000" };
  assert.equal(L.decide(rec({ state: "resumed", sent_ms: 0 }), facts({ pid: 100 }), same, 1000).act, "wait");
  assert.equal(L.decide(rec({ state: "resumed", sent_ms: 0 }), facts({ pid: 100 }), same, L.RESUMED_GRACE_MS + 1).act, "forget");
  assert.equal(L.decide(rec(), facts(), { ...p, curStart: "" }, 0).act, "wait");
});

test("transcript checks", () => {
  assert.ok(L.transcriptOk(rec(), HOME));
  assert.ok(!L.transcriptOk(rec({ transcript: `${HOME}/.claude/projects/other/${CID}.jsonl` }), HOME));
  assert.ok(!L.transcriptOk(rec({ transcript: `/tmp/${CID}.jsonl` }), HOME));
  const cx = rec({ agent: "codex", codex_home: `${HOME}/.codex`, transcript: `${HOME}/.codex/sessions/2026/11/19/rollout-2026-11-19T10-00-00-${CID}.jsonl` });
  assert.ok(L.transcriptOk(cx, HOME));
  assert.ok(!L.transcriptOk({ ...cx, codex_home: "/other" }, HOME));
  assert.ok(!L.transcriptOk({ ...cx, transcript: `${HOME}/.codex/sessions/../x-${CID}.jsonl` }, HOME));
});

test("opencode API parsing", () => {
  const ok = JSON.stringify({ data: { id: OID, location: { directory: CWD } } });
  assert.ok(L.opencodeSessionOk(ok, OID, CWD).ok);
  assert.ok(!L.opencodeSessionOk(ok, OID, "/other").ok);
  assert.ok(!L.opencodeSessionOk(JSON.stringify({ data: { id: OID, parentID: "ses_p", location: { directory: CWD } } }), OID, CWD).ok);
  assert.ok(!L.opencodeSessionOk(JSON.stringify({ _tag: "SessionNotFoundError" }), OID, CWD).ok);
  assert.ok(!L.opencodeSessionOk("garbage", OID, CWD).ok);
  assert.ok(L.opencodeServiceOk("{}"));
  assert.ok(!L.opencodeServiceOk('{"disabled":true}'));
  assert.ok(!L.opencodeServiceOk('{"port":1}'));
  assert.ok(!L.opencodeServiceOk("nope"));
  assert.equal(L.parseBoot("{ sec = 1795105044, usec = 68244 } Thu"), "1795105044");
});

// ---- scan() with a fake world ----
function world(o = {}) {
  const files = new Map(Object.entries(o.files ?? { t1: JSON.stringify(rec()) }));
  const w = {
    files, sends: [], writes: [],
    facts: o.facts ?? { t1: facts() },
    starts: o.starts ?? { 200: "Fri Nov 20 09:00:00 2026" },
    bootV: o.boot ?? "2000", children: o.children ?? 0,
    sendOk: o.sendOk ?? true, casFailOnce: o.casFailOnce ?? false,
    listed: o.listed ?? ((a) => (a in (o.facts ?? { t1: 1 }))),
  };
  w.deps = {
    config: { mode: o.mode ?? "live" }, home: HOME, now: () => 5000, log: () => {},
    listAddresses: async () => [...files.keys()],
    listed: (a) => w.listed(a),
    readRecord: async (a) => files.get(a) ?? null,
    cas: async (a, text, exp) => {
      if (w.casFailOnce) { w.casFailOnce = false; return false; }
      if ((files.get(a) ?? null) !== exp) return false;
      files.set(a, text); w.writes.push([a, JSON.parse(text).state]); return true;
    },
    unlinkIfSame: async (a, text) => { if (files.get(a) === text) files.delete(a); },
    hcGet: async (a) => (w.facts[a] ? { facts: typeof w.facts[a] === "function" ? w.facts[a]() : w.facts[a] } : { notFound: true }),
    startOf: async (pid) => w.starts[pid] ?? "",
    boot: async () => w.bootV,
    childCount: async () => w.children,
    dirExists: async () => o.dir ?? true,
    fileExists: async () => o.file ?? true,
    opencodeCheck: async () => o.oc ?? { ok: true },
    runningSession: async () => o.running ?? { ok: true, terminal: null },
    send: async (a, t) => { w.sends.push([a, t]); return w.sendOk ? { ok: true } : { ok: false, error: "boom" }; },
  };
  w.mem = { idle: new Map(), missing: new Map(), said: new Set() };
  w.run = async (n = 2) => { let r; for (let i = 0; i < n; i++) r = await L.scan(w.deps, w.mem); return r; };
  return w;
}

test("scan resumes once after two idle scans, CAS claimed then resumed", async () => {
  const w = world();
  const r1 = await L.scan(w.deps, w.mem);
  assert.equal(w.sends.length, 0);
  const r2 = await L.scan(w.deps, w.mem);
  assert.deepEqual(r2.resumed, ["claude"]);
  assert.equal(w.sends.length, 1);
  assert.equal(w.sends[0][1], `cd -- '/Users/u/dev/my proj' && 'claude' '--resume' '${CID}'`);
  assert.deepEqual(w.writes.map((x) => x[1]), ["claimed", "resumed"]);
  await w.run(3);
  assert.equal(w.sends.length, 1, "never sends twice");
});

test("two mod copies sharing the record send once", async () => {
  const a = world(); const b = world();
  b.deps = { ...b.deps, readRecord: a.deps.readRecord, cas: a.deps.cas, listAddresses: a.deps.listAddresses };
  b.deps.send = a.deps.send;
  await a.run(1); await b.run(1);
  await Promise.all([L.scan(a.deps, a.mem), L.scan(b.deps, b.mem)]);
  assert.equal(a.sends.length, 1);
});

test("dry-run sends and writes nothing", async () => {
  const w = world({ mode: "dry-run" });
  const r = await w.run(2);
  assert.equal(w.sends.length, 0); assert.equal(w.writes.length, 0);
  assert.equal(r.dry.length, 1);
});

test("send failure keeps the record (active, then failed after max attempts)", async () => {
  const w = world({ sendOk: false });
  await w.run(2);
  assert.equal(JSON.parse(w.files.get("t1")).state, "active");
  assert.equal(JSON.parse(w.files.get("t1")).attempts, 1);
  await w.run(4);
  const r = JSON.parse(w.files.get("t1"));
  assert.equal(r.state, "failed"); assert.equal(r.attempts, 3);
  assert.equal(w.sends.length, 3);
  assert.ok(w.files.has("t1"));
});

test("fail-closed gates", async () => {
  const cases = {
    children: world({ children: 1 }), noDir: world({ dir: false }), noTranscript: world({ file: false }),
    noBoot: world({ boot: "" }), busyFg: world({ facts: { t1: facts({ foreground: { pid: 9, name: "vim", argv: ["vim"] } }) } }),
    ocMissing: world({ files: { t1: JSON.stringify(rec({ agent: "opencode", id: OID, backend: "service", transcript: undefined })) }, oc: { ok: false, why: "x" } }),
    ocBackend: world({ files: { t1: JSON.stringify(rec({ agent: "opencode", id: OID, backend: "standalone" })) } }),
    sameAlive: world({ starts: { 200: "Fri Nov 20 09:00:00 2026", 100: rec().top_start }, boot: "1000" }),
    badRecord: world({ files: { t1: '{"v":1,"agent":"claude","id":"$(rm -rf ~)"}' } }),
    casLost: world({ casFailOnce: true }),
  };
  for (const [k, w] of Object.entries(cases)) {
    await w.run(3);
    if (k === "casLost") { assert.equal(w.sends.length, 1, k); continue; } // lost first claim, retried next scan safely
    assert.equal(w.sends.length, 0, k);
    assert.ok(w.files.has("t1"), k);
  }
});

test("record changed between checks and claim: no send", async () => {
  const w = world();
  await w.run(1);
  const orig = w.deps.hcGet;
  let n = 0;
  w.deps.hcGet = async (a) => { if (++n === 2) w.files.set("t1", JSON.stringify(rec({ id: "11111111-2222-4333-8444-555555555555" }))); return orig(a); };
  await L.scan(w.deps, w.mem);
  assert.equal(w.sends.length, 0);
});

test("re-read before send: program started in between", async () => {
  const w = world();
  await w.run(1);
  let n = 0;
  w.facts.t1 = () => (++n >= 2 ? facts({ foreground: { pid: 400, name: "claude", argv: ["claude"] } }) : facts());
  await L.scan(w.deps, w.mem);
  assert.equal(w.sends.length, 0);
});

test("user quit agent in same shell: tombstone, never resumed; gone terminal unlinked", async () => {
  const w = world({ facts: { t1: facts({ pid: 100, foreground: { pid: 100, name: "zsh", argv: ["zsh"] } }) },
    starts: { 100: rec().top_start }, boot: "1000" });
  await w.run(2);
  assert.equal(JSON.parse(w.files.get("t1")).state, "closed");
  assert.equal(w.sends.length, 0);
  delete w.facts.t1; w.listed = () => false;
  await w.run(2);
  assert.ok(!w.files.has("t1"));
});

test("hc not_found while app list still shows terminal: keep record", async () => {
  const w = world({ facts: {} });
  w.listed = () => true;
  await w.run(4);
  assert.ok(w.files.has("t1")); assert.equal(JSON.parse(w.files.get("t1")).state, "active");
  w.listed = () => null; // empty list: unknown
  await w.run(4);
  assert.equal(JSON.parse(w.files.get("t1")).state, "active");
});

test("unsafe addresses ignored", async () => {
  const w = world({ files: { "../x": JSON.stringify(rec()), "vps/t1": JSON.stringify(rec()) } });
  await w.run(3);
  assert.equal(w.sends.length, 0);
});

test("pending loss preserves an OpenCode record until its replacement shell is ready", async () => {
  for (const reason of ["holder_lost", "signaled", "stopped_by_restart", "host_shutdown", "spawn_pending", null, "unknown"]) {
    const original = JSON.stringify(rec({ agent: "opencode", id: OID, backend: "service", transcript: undefined }));
    const w = world({ files: { t1: original }, facts: { t1: facts({ state: "finished", reason, exit_code: null, foreground: null }) } });
    await w.run(3);
    assert.equal(w.files.get("t1"), original, String(reason));
    assert.equal(w.writes.length, 0, String(reason));
    assert.equal(w.sends.length, 0, String(reason));
    w.facts.t1 = facts();
    await w.run(1);
    assert.equal(w.sends.length, 0, "wait for two new ready-shell scans");
    await w.run(1);
    assert.equal(w.sends.length, 1, String(reason));
    assert.equal(w.sends[0][1], `cd -- '/Users/u/dev/my proj' && '/Users/u/.opencode/bin/opencode' '-s' '${OID}'`);
  }
});

test("only positively final termination tombstones a non-live terminal", async () => {
  for (const outcome of [{ reason: "killed", exit_code: null }, { reason: "server_stop", exit_code: null }, { reason: "exited", exit_code: 0 }, { reason: "exited", exit_code: 1 }]) {
    const w = world({ facts: { t1: facts({ state: "finished", foreground: null, ...outcome }) } });
    await w.run(2);
    assert.equal(JSON.parse(w.files.get("t1")).state, "closed", outcome.reason);
    assert.equal(w.sends.length, 0);
  }
  for (const outcome of [{ reason: "exited", exit_code: null }, { reason: "unknown", exit_code: 0 }, { reason: "host_shutdown", exit_code: 0 }]) {
    assert.equal(L.finalTermination(facts({ state: "finished", ...outcome })), false);
  }
});

test("OpenCode path is absolute and V2 verification never accepts V1", () => {
  assert.equal(L.opencodeExecutable(HOME), "/Users/u/.opencode/bin/opencode");
  assert.throws(() => L.opencodeExecutable(undefined));
  assert.throws(() => L.opencodeExecutable("/Users/u\ncommand"));
  assert.ok(L.opencodeVersionOk("opencode v2.3.0\n"));
  assert.ok(!L.opencodeVersionOk("1.18.31"));
  assert.ok(!L.opencodeVersionOk("opencode v1.18.31"));
  assert.ok(!L.opencodeVersionOk("opencode v3.0.0"));
});

test("already running OpenCode conversation is not resumed in a second pane", async () => {
  const record = rec({ agent: "opencode", id: OID, backend: "service" });
  const w = world({ files: { t1: JSON.stringify(record) }, running: { ok: true, terminal: "t9" } });
  await w.run(3);
  assert.equal(w.sends.length, 0);
  const saved = JSON.parse(w.files.get("t1"));
  assert.equal(saved.state, "closed");
  assert.equal(saved.id, OID, "identity retained for recovery metadata inspection");
  assert.equal(saved.superseded_by, "t9");
});

test("duplicate detection is read-only in dry run and fails closed on unknown peers", async () => {
  for (const running of [{ ok: true, terminal: "t9" }, { ok: false, why: "unreadable peer" }]) {
    const w = world({ mode: "dry-run", files: { t1: JSON.stringify(rec({ agent: "opencode", id: OID, backend: "service" })) }, running });
    await w.run(3);
    assert.equal(w.sends.length, 0);
    assert.equal(w.writes.length, 0);
  }
});

test("OpenCode starting elsewhere during verification cancels recovery", async () => {
  const w = world({ files: { t1: JSON.stringify(rec({ agent: "opencode", id: OID, backend: "service" })) } });
  let probes = 0;
  w.deps.runningSession = async () => ({ ok: true, terminal: ++probes > 1 ? "t9" : null });
  await w.run(2);
  assert.equal(w.sends.length, 0);
  assert.equal(JSON.parse(w.files.get("t1")).state, "active");
});
