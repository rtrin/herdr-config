// agent-revive decision logic. Pure: every side effect goes through `deps`,
// so it is unit-tested outside Herdr (tests live outside this folder).
//
// Derived from harshcurious/herdr-agent-revive@d4b991dc264ba6416871f014da895196bf279943,
// hardened: strong recovery evidence (pid + process start time + boot time),
// interactive-shell checks with an immediate re-read before sending, per-agent
// session validation, compare-and-swap state changes that never drop a record
// on a failed send, and a dry-run default.

export const VERSION = 1;
export const SCAN_MS = 3000;
export const IDLE_SCANS = 2;
export const MISSING_SCANS = 2;
export const RESUMED_GRACE_MS = 120000;
export const MAX_ATTEMPTS = 3;

// POSIX-family interactive shells only (fish, nu, pwsh are not supported).
export const SHELLS = new Set(["zsh", "bash", "sh", "dash", "ksh"]);
const SHELL_FLAGS = new Set(["-l", "--login", "-i"]);

export const SAFE_ADDRESS = /^[A-Za-z0-9_-]{1,32}$/;
const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
export const ID_RULES = {
  claude: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
  codex: UUID,
  opencode: /^ses_[0-9A-Za-z]{20,40}$/,
};
export const AGENTS = Object.keys(ID_RULES);
const CONTROL = /[\u0000-\u001f\u007f]/;

export const base = (s) => String(s ?? "").split("/").pop();

export function validId(agent, id) {
  const rule = ID_RULES[agent];
  return !!rule && typeof id === "string" && rule.test(id);
}

export function validCwd(cwd) {
  return typeof cwd === "string" && cwd.startsWith("/") && cwd.length < 4096 &&
    !CONTROL.test(cwd) && !cwd.split("/").some((p) => p === "." || p === "..");
}

// Single-quote for POSIX shells. Control characters are refused, never quoted:
// a newline inside pasted text would submit early.
export function quote(s) {
  const t = String(s);
  if (CONTROL.test(t)) throw new Error("control character in argument");
  return `'${t.replace(/'/g, `'\\''`)}'`;
}

// The GUI login PATH can select an unrelated Homebrew V1 installation.
// Verification and resume must use this same, explicit V2 installation.
export function opencodeExecutable(home) {
  if (!validCwd(home)) throw new Error("invalid home for OpenCode executable");
  return `${home}/.opencode/bin/opencode`;
}

export function opencodeVersionOk(stdout) {
  return /^opencode v2\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(String(stdout).trim());
}

// The exact argv for each agent. No permission/bypass flags, no prompt.
export function resumeArgv(agent, id, home) {
  if (!validId(agent, id)) throw new Error(`invalid ${agent} session id`);
  switch (agent) {
    case "claude": return ["claude", "--resume", id];
    case "codex": return ["codex", "resume", id];
    case "opencode": return [opencodeExecutable(home), "-s", id];
  }
  throw new Error(`unsupported agent ${agent}`);
}

export function commandText(rec, home) {
  if (!validCwd(rec.cwd)) throw new Error("invalid cwd");
  const argv = resumeArgv(rec.agent, rec.id, home);
  for (const a of argv.slice(2)) if (a.startsWith("-")) throw new Error("argument starts with -");
  return `cd -- ${quote(rec.cwd)} && ${argv.map(quote).join(" ")}`;
}

export function isInteractiveShellArgv(argv) {
  if (!Array.isArray(argv) || argv.length < 1) return false;
  const name = base(argv[0]).replace(/^-/, "");
  if (!SHELLS.has(name)) return false;
  return argv.slice(1).every((a) => SHELL_FLAGS.has(a));
}

// Is this a local, Herdr-owned, kept terminal whose own interactive shell is
// the foreground program (no agent, no nested shell, no script)?
export function shellReady(f) {
  if (!f || typeof f !== "object") return { ok: false, why: "no facts" };
  if (f.state !== "live") return { ok: false, why: "not live" };
  if (typeof f.address !== "string" || !SAFE_ADDRESS.test(f.address)) return { ok: false, why: "not a local address" };
  if (f.parent != null) return { ok: false, why: "child terminal" };
  if (f.template != null) return { ok: false, why: "template terminal" };
  if (f.keep !== true) return { ok: false, why: "not kept (no core recovery)" };
  const labels = f.labels || {};
  if (!labels["herdr.space"] || !labels["herdr.tab"]) return { ok: false, why: "not owned by Herdr app" };
  if (!Number.isInteger(f.pid) || f.pid <= 1) return { ok: false, why: "no pid" };
  if (!isInteractiveShellArgv(f.argv)) return { ok: false, why: "terminal program is not an interactive POSIX shell" };
  const fg = f.foreground;
  if (!fg || fg.pid !== f.pid) return { ok: false, why: "something else in foreground" };
  if (!SHELLS.has(base(fg.name).replace(/^-/, ""))) return { ok: false, why: "foreground not a shell" };
  if (!isInteractiveShellArgv(fg.argv)) return { ok: false, why: "foreground shell not interactive" };
  const st = f.status && typeof f.status === "object" ? f.status.state : f.status;
  if (st != null && st !== "idle") return { ok: false, why: `status ${st}` };
  return { ok: true };
}

// A kept terminal may be "finished" while core is preparing its replacement
// shell. Only explicit final outcomes establish that it will not recover.
export function finalTermination(f) {
  return f?.state === "finished" && (
    f.reason === "killed" || f.reason === "server_stop" ||
    (f.reason === "exited" && Number.isInteger(f.exit_code))
  );
}

export function parseRecord(text) {
  let r;
  try { r = JSON.parse(text); } catch { return null; }
  if (!r || typeof r !== "object" || r.v !== VERSION) return null;
  if (r.state === "closed") return r;
  if (!AGENTS.includes(r.agent)) return null;
  if (!validId(r.agent, r.id) || !validCwd(r.cwd)) return null;
  if (!/^[0-9]+$/.test(String(r.top_pid ?? "")) || typeof r.top_start !== "string" || !r.top_start) return null;
  if (!/^[0-9]+$/.test(String(r.boot ?? ""))) return null;
  if (!["active", "claimed", "resumed", "failed"].includes(r.state)) return null;
  return r;
}

export const normStart = (s) => String(s ?? "").trim().replace(/\s+/g, " ");

export function transcriptOk(rec, home) {
  const p = rec.transcript;
  if (typeof p !== "string" || !validCwd(p)) return false;
  if (rec.agent === "claude") {
    // Claude keeps transcripts under projects/<cwd with non-alphanumerics as "-">.
    const project = rec.cwd.replace(/[^A-Za-z0-9]/g, "-");
    return p === `${home}/.claude/projects/${project}/${rec.id}.jsonl`;
  }
  if (rec.agent === "codex") {
    if (rec.codex_home !== `${home}/.codex`) return false;
    const b = base(p);
    return p.startsWith(`${home}/.codex/sessions/`) && b.startsWith("rollout-") &&
      b.endsWith(`-${rec.id}.jsonl`);
  }
  return false;
}

// Classify a record against fresh facts + probes. Returns one of:
// wait | forget | unsupported | resume (with reason).
export function decide(rec, f, p, now) {
  const sameIdentity = String(f.pid) === String(rec.top_pid) &&
    normStart(p.curStart) === normStart(rec.top_start) && String(p.boot) === String(rec.boot);
  if (sameIdentity) {
    if (rec.state === "resumed" && now - (rec.sent_ms || 0) < RESUMED_GRACE_MS) return { act: "wait", why: "resume grace" };
    if (rec.state === "claimed") return { act: "wait", why: "claimed" };
    return { act: "forget", why: "agent exited in the same shell" };
  }
  const bootChanged = String(p.boot) !== String(rec.boot);
  const oldGone = normStart(p.oldStart) !== normStart(rec.top_start);
  if (!p.curStart) return { act: "wait", why: "no start time for current shell" };
  if (!(bootChanged || oldGone)) return { act: "unsupported", why: "recorded shell still alive; not a recovery" };
  if (rec.state !== "active") return { act: "unsupported", why: `record state ${rec.state}` };
  return { act: "resume", why: bootChanged ? "reboot" : "shell replaced by core" };
}

export const tombstone = (addr, now) => JSON.stringify({ v: VERSION, state: "closed", terminal: addr, closed_ms: now });

// One scan. deps: see main.js; mem: { idle, missing, said } Maps/Sets kept per copy.
export async function scan(deps, mem) {
  const out = { resumed: [], dry: [], notes: [] };
  const live = deps.config.mode === "live";
  const note = (addr, msg) => {
    const k = `${addr}:${msg}`;
    if (!mem.said.has(k)) { mem.said.add(k); out.notes.push(`${addr}: ${msg}`); deps.log(`agent-revive ${addr}: ${msg}`); }
  };
  const forget = async (addr, text) => {
    if (live) await deps.cas(addr, tombstone(addr, deps.now()), text);
  };

  for (const addr of await deps.listAddresses()) {
    if (!SAFE_ADDRESS.test(addr)) continue;
    const text = await deps.readRecord(addr);
    if (text == null) continue;
    const rec = parseRecord(text);
    const g = await deps.hcGet(addr);
    if (g.notFound) {
      // Gone only if core says so AND the app's own non-empty list agrees.
      if (deps.listed(addr) !== false) continue;
      const n = (mem.missing.get(addr) ?? 0) + 1;
      mem.missing.set(addr, n);
      if (n >= MISSING_SCANS && live) {
        if (rec?.state === "closed") await deps.unlinkIfSame(addr, text);
        else await forget(addr, text);
      }
      continue;
    }
    mem.missing.delete(addr);
    if (!rec) { note(addr, "unreadable or unsupported record; left alone"); continue; }
    if (rec.state === "closed") continue;
    if (!g.facts) continue;
    const f = g.facts;
    if (f.state !== "live") {
      mem.idle.set(addr, 0);
      if (finalTermination(f)) await forget(addr, text);
      continue;
    }

    const ready = shellReady(f);
    if (!ready.ok) { mem.idle.set(addr, 0); continue; }
    const n = (mem.idle.get(addr) ?? 0) + 1;
    mem.idle.set(addr, n);
    if (n < IDLE_SCANS) continue;

    const probes = {
      curStart: await deps.startOf(f.pid),
      oldStart: await deps.startOf(Number(rec.top_pid)),
      boot: await deps.boot(),
    };
    if (!probes.boot) continue;
    const d = decide(rec, f, probes, deps.now());
    if (d.act === "wait") continue;
    if (d.act === "forget") { await forget(addr, text); continue; }
    if (d.act === "unsupported") { note(addr, d.why); continue; }

    // Candidate resume: everything below must hold, else fail closed.
    if (rec.agent === "opencode") {
      const peer = await deps.runningSession(rec);
      if (!peer.ok) { note(addr, peer.why); continue; }
      if (peer.terminal) {
        // A person may have already reopened this conversation in another pane.
        // Retire only the obsolete recovery claim, preserving its identity for
        // inspection. The conversation and both terminals remain untouched.
        if (live) await deps.cas(addr, JSON.stringify({ ...rec, state: "closed",
          closed_ms: deps.now(), superseded_by: peer.terminal }), text);
        note(addr, `session already running in ${peer.terminal}; duplicate recovery skipped`);
        continue;
      }
    }
    let cmd;
    try { cmd = commandText(rec, deps.home); } catch (e) { note(addr, `refused: ${e.message}`); continue; }
    if ((await deps.childCount(f.pid)) !== 0) { note(addr, "shell has child/background processes"); continue; }
    if (!(await deps.dirExists(rec.cwd))) { note(addr, "folder missing"); continue; }
    const v = await verifySession(rec, deps);
    if (!v.ok) { note(addr, `session not verified: ${v.why}`); continue; }

    if (!live) { if (!mem.said.has(`dry:${addr}:${rec.id}`)) { mem.said.add(`dry:${addr}:${rec.id}`); out.dry.push({ addr, agent: rec.agent, cmd }); } continue; }

    // Immediate re-read right before claiming and sending.
    const g2 = await deps.hcGet(addr);
    const f2 = g2.facts;
    if (!f2 || !shellReady(f2).ok || f2.pid !== f.pid) { mem.idle.set(addr, 0); continue; }
    if (normStart(await deps.startOf(f2.pid)) !== normStart(probes.curStart)) continue;
    if ((await deps.childCount(f2.pid)) !== 0) continue;
    if ((await deps.readRecord(addr)) !== text) continue;
    if (rec.agent === "opencode") {
      const peer = await deps.runningSession(rec);
      if (!peer.ok || peer.terminal) { mem.idle.set(addr, 0); continue; }
    }

    const claimed = JSON.stringify({ ...rec, state: "claimed", claimed_ms: deps.now(), claim_pid: f.pid });
    if (!(await deps.cas(addr, claimed, text))) continue;
    const r = await deps.send(addr, cmd);
    if (r.ok) {
      await deps.cas(addr, JSON.stringify({ ...rec, state: "resumed", top_pid: String(f.pid),
        top_start: normStart(probes.curStart), boot: String(probes.boot), sent_ms: deps.now(),
        attempts: (rec.attempts || 0) + 1 }), claimed);
      out.resumed.push(rec.agent);
    } else {
      const attempts = (rec.attempts || 0) + 1;
      await deps.cas(addr, JSON.stringify({ ...rec, state: attempts >= MAX_ATTEMPTS ? "failed" : "active",
        attempts, last_error: String(r.error ?? "send failed").slice(0, 200) }), claimed);
      note(addr, `send failed (attempt ${attempts})`);
    }
  }
  return out;
}

export async function verifySession(rec, deps) {
  if (rec.agent === "claude" || rec.agent === "codex") {
    if (!transcriptOk(rec, deps.home)) return { ok: false, why: "transcript path outside the agent's default store" };
    if (!(await deps.fileExists(rec.transcript))) return { ok: false, why: "transcript missing" };
    return { ok: true };
  }
  if (rec.agent === "opencode") {
    if (rec.backend !== "service") return { ok: false, why: "unsupported OpenCode backend" };
    try { return await deps.opencodeCheck(rec.id, rec.cwd); }
    catch (e) { return { ok: false, why: `check failed: ${e?.message ?? e}` }; }
  }
  return { ok: false, why: "unsupported agent" };
}

// Parse `opencode api get /api/session/<id>` output for the intended session.
export function opencodeSessionOk(stdout, id, cwd) {
  let d;
  try { d = JSON.parse(stdout); } catch { return { ok: false, why: "bad API output" }; }
  const s = d && typeof d === "object" && "data" in d ? d.data : d;
  if (!s || s.id !== id) return { ok: false, why: "session not found on local service" };
  if (s.parentID) return { ok: false, why: "child session" };
  if (s.location?.directory !== cwd) return { ok: false, why: "session folder differs" };
  return { ok: true };
}

// `opencode service get` must not say the shared service is disabled.
export function opencodeServiceOk(stdout) {
  let d;
  try { d = JSON.parse(stdout || "{}"); } catch { return false; }
  // Fail closed on any service configuration we have not verified (only the
  // default, empty configuration is supported).
  return !!d && typeof d === "object" && !Array.isArray(d) && Object.keys(d).length === 0;
}

export const parseBoot = (s) => (String(s).match(/sec\s*=\s*(\d+)/) || [])[1] || "";
