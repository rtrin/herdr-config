// agent-revive OpenCode TUI plugin (OpenCode V2 TUI plugin API).
// Tells the Herdr agent-revive mod which root session this terminal shows, so
// `opencode -s <id>` can be typed here after herdr-core recovers the terminal.
// Install: copy to ~/.config/opencode/plugins/agent-revive/tui.js
// Recording is done by ~/.config/herdr-app/mods/agent-revive/hook.sh; an id
// counts as reported only after that recorder exits 0.
import { Plugin } from "@opencode/plugin/tui"
import { spawn } from "node:child_process"

const APP = process.env.HERDR_APP_HOME || `${process.env.HOME}/.config/herdr-app`
const HOOK = `${APP}/mods/agent-revive/hook.sh`
const BACKEND_FLAG = (a) => a === "--standalone" || a === "--server" || a.startsWith("--server=")

export default Plugin.define({
  id: "herdr.agent-revive",
  setup(context) {
    // Only in a Herdr terminal, only against the default local service.
    if (!process.env.HC_TERMINAL_ID) return
    if (process.argv.some(BACKEND_FLAG) || process.env.OPENCODE_DB) return
    let reported = ""
    let inflight = false
    const skipped = new Set()
    const failures = new Map()
    const tick = () => {
      if (inflight) return
      try {
        const route = context.ui.router.current()
        if (!route || route.type !== "session" || !route.sessionID) return
        const id = context.data.session.root(route.sessionID)
        if (!id || id === reported || skipped.has(id) || (failures.get(id) ?? 0) >= 5) return
        const info = context.data.session.get(id)
        if (!info || info.parentID) return
        const dir = info.location?.directory
        if (typeof dir !== "string" || !dir.startsWith("/")) return
        inflight = true
        const child = spawn("/bin/sh", [HOOK, "opencode", id, dir], { stdio: "ignore", cwd: dir })
        child.on("error", () => {
          inflight = false
          failures.set(id, (failures.get(id) ?? 0) + 1)
        })
        child.on("exit", (code) => {
          inflight = false
          if (code === 0) reported = id
          else if (code === 3) skipped.add(id)
          else failures.set(id, (failures.get(id) ?? 0) + 1)
        })
      } catch {
        inflight = false // never disturb the TUI
      }
    }
    const timer = setInterval(tick, 2000)
    tick()
    return () => clearInterval(timer)
  },
})
