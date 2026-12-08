// agent-revive: after herdr-core replaces a lost agent with a plain shell
// (reboot, core crash), type that agent's exact resume command into the shell.
// Decisions live in ./logic.js. Draws nothing. Dry-run unless
// mods/agent-revive/.state/config.json says {"mode":"live"}.

import { View, div } from "gpui-kit";
import { terminals, hc, exec, checking, notify, appHome, home, readTextFile, writeTextFile } from "herdr";
import * as fs from "fs/promises";
import { scan, SCAN_MS } from "./logic.js";
import { makeDeps } from "./deps.js";

export default class AgentRevive extends View {
  init(_props, cx) {
    this.mem = { idle: new Map(), missing: new Map(), said: new Set() };
    this.busy = false;
    if (checking()) return; // no timer, no exec, no writes during `herdr-app check`
    const state = `${appHome()}/mods/agent-revive/.state`;
    this.dir = `${state}/records`;
    this.configPath = `${state}/config.json`;
    cx.timer.every(SCAN_MS, (cx) => {
      if (this.busy) return;
      this.busy = true;
      cx.spawn(async (_cx) => {
        try { await this.tick(); }
        catch (e) { console.log(`agent-revive: ${e}`); }
        finally { this.busy = false; }
      });
    });
  }

  async config() {
    try {
      const c = JSON.parse((await readTextFile(this.configPath)) ?? "{}");
      return { mode: c?.mode === "live" ? "live" : "dry-run" };
    } catch { return { mode: "dry-run" }; }
  }

  deps(config) {
    return makeDeps({ exec, hc, readTextFile, writeTextFile, fs, terminals, home }, this.dir, config);
  }

  async tick() {
    const config = await this.config();
    const out = await scan(this.deps(config), this.mem);
    if (out.resumed.length) {
      const n = out.resumed.length;
      notify({ title: `Resumed ${n} agent session${n === 1 ? "" : "s"}`,
        body: [...new Set(out.resumed)].join(", "), level: "info" });
    }
    if (out.dry.length) {
      notify({ title: `Agent Revive (dry run): would resume ${out.dry.length}`,
        body: out.dry.map((d) => `${d.addr}: ${d.agent}`).join(", "), level: "info" });
      for (const d of out.dry) console.log(`agent-revive dry-run ${d.addr}: ${d.cmd}`);
    }
  }

  render() {
    return div();
  }
}
