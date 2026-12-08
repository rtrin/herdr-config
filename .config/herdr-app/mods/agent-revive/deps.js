// agent-revive host wiring: builds scan() deps from Herdr's API. Takes the
// host functions as arguments so tests can run it against an isolated core.
import { normStart, parseBoot, opencodeSessionOk, opencodeServiceOk,
  opencodeExecutable, opencodeVersionOk, parseRecord, SAFE_ADDRESS } from "./logic.js";

export function makeDeps(host, dir, config) {
  const { exec, hc, readTextFile, writeTextFile, fs, terminals, home } = host;
  const path = (a) => `${dir}/${a}.json`;
  const run = async (cmd, args, opts) => {
    try { return await exec(cmd, args, { timeout: 15000, ...(opts || {}) }); }
    catch (e) { return { code: -1, stdout: "", stderr: String(e) }; }
  };
  const list = terminals();
  const homeDir = home();
  const opencode = opencodeExecutable(homeDir);
  return {
    config,
    home: homeDir,
    now: () => Date.now(),
    log: (m) => console.log(m),
    listAddresses: async () => {
      try { return (await fs.readdir(dir)).filter((n) => n.endsWith(".json")).map((n) => n.slice(0, -5)); }
      catch { return []; }
    },
    listed: (a) => (list.length ? list.some((t) => t.address === a) : null),
    readRecord: async (a) => { try { return await readTextFile(path(a)); } catch { return null; } },
    cas: async (a, text, expected) => {
      try { await writeTextFile(path(a), text, expected); return true; } catch { return false; }
    },
    unlinkIfSame: async (a, text) => {
      try { if ((await readTextFile(path(a))) === text) await fs.unlink(path(a)); } catch { /* gone */ }
    },
    hcGet: async (a) => {
      const r = await hc(["get", a, "--json"]);
      let d = null;
      try { d = JSON.parse(r.stdout || r.stderr); } catch { /* not JSON */ }
      if (r.code !== 0) return { notFound: r.code === 3 && d?.error?.kind === "not_found" };
      return { facts: d && !d.error ? d : null };
    },
    startOf: async (pid) => {
      if (!Number.isInteger(pid) || pid <= 1) return "";
      const r = await run("/usr/bin/env", ["LC_ALL=C", "/bin/ps", "-o", "lstart=", "-p", String(pid)]);
      return r.code === 0 ? normStart(r.stdout) : "";
    },
    boot: async () => {
      const r = await run("/usr/sbin/sysctl", ["-n", "kern.boottime"]);
      return r.code === 0 ? parseBoot(r.stdout) : "";
    },
    childCount: async (pid) => {
      const r = await run("/bin/ps", ["-A", "-o", "ppid="]);
      if (r.code !== 0) return -1;
      return r.stdout.split("\n").filter((l) => l.trim() === String(pid)).length;
    },
    dirExists: async (p) => (await run("/bin/test", ["-d", p])).code === 0,
    fileExists: async (p) => (await run("/bin/test", ["-f", p])).code === 0,
    runningSession: async (rec) => {
      for (const t of terminals()) {
        if (t.address === rec.terminal || !SAFE_ADDRESS.test(t.address)) continue;
        const r = await hc(["get", t.address, "--json"]);
        if (r.code === 3) continue;
        let f;
        try { f = JSON.parse(r.stdout); } catch { /* fail closed below */ }
        if (r.code !== 0 || !f || f.address !== t.address) {
          return { ok: false, why: "could not verify other terminals before recovery" };
        }
        if (f.state !== "live" || f.reported !== true || f.status?.app !== "opencode") continue;
        if (f.records && typeof f.records === "object" && Object.keys(f.records).length) {
          if (f.records[rec.id]?.app === "opencode") return { ok: true, terminal: t.address };
          continue;
        }
        // Idle V2 windows may omit OSC session IDs. Use only a recorder entry
        // bound to this live shell's PID, start time, boot and current folder;
        // a pre-reboot or stale entry must never stand in for live identity.
        let saved = null;
        try { saved = parseRecord(await readTextFile(path(t.address))); } catch { /* fail closed */ }
        if (!saved || saved.agent !== "opencode" || saved.state !== "active" ||
            saved.terminal !== t.address || String(saved.top_pid) !== String(f.pid) ||
            saved.cwd !== f.foreground?.cwd) {
          return { ok: false, why: "active OpenCode session identity unavailable" };
        }
        const start = await run("/usr/bin/env", ["LC_ALL=C", "/bin/ps", "-o", "lstart=", "-p", String(f.pid)]);
        const boot = await run("/usr/sbin/sysctl", ["-n", "kern.boottime"]);
        if (start.code !== 0 || boot.code !== 0 || normStart(start.stdout) !== normStart(saved.top_start) ||
            parseBoot(boot.stdout) !== String(saved.boot)) {
          return { ok: false, why: "active OpenCode recorder identity is stale" };
        }
        if (saved.id === rec.id) return { ok: true, terminal: t.address };
      }
      return { ok: true, terminal: null };
    },
    opencodeCheck: async (id, cwd) => {
      const version = await run(opencode, ["--version"], { cwd });
      if (version.code !== 0 || !opencodeVersionOk(version.stdout)) {
        return { ok: false, why: "explicit OpenCode V2 executable missing or unsupported" };
      }
      const s = await run(opencode, ["service", "get"], { cwd });
      if (s.code !== 0 || !opencodeServiceOk(s.stdout)) return { ok: false, why: "OpenCode service config unsupported or unreadable" };
      const r = await run(opencode, ["api", "get", `/api/session/${id}`], { cwd });
      if (r.code !== 0) return { ok: false, why: "session not found on local service" };
      return opencodeSessionOk(r.stdout, id, cwd);
    },
    send: async (a, text) => {
      const r = await hc(["send", a, text]);
      return r.code === 0 ? { ok: true } : { ok: false, error: r.stderr || r.stdout };
    },
  };
}
