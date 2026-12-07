// Only use explicit native session IDs. Never infer identity from a title or cwd.
export function snapshot(terminals, spaces, panes, focused) {
  const entries = [];
  for (const terminal of terminals) {
    if (terminal.state !== "live") continue;
    const pane = panes.find(p => p.terminal === terminal.address);
    if (!pane) continue;
    const space = spaces.find(s => s.tabs.some(t => t.id === pane.tab));
    if (!space) continue;
    const tab = space.tabs.find(t => t.id === pane.tab);
    for (const [sessionID, record] of Object.entries(terminal.records ?? {})) {
      if (record.app !== "opencode" || !/^ses_[A-Za-z0-9_-]+$/.test(sessionID)) continue;
      entries.push({
        key: `${terminal.address}:${sessionID}`, sessionID, terminal: terminal.address,
        pane: pane.pane, space: space.id, spaceName: space.name,
        tab: tab.id, tabName: tab.name, tabIndex: tab.index,
        machine: space.machine ?? null,
        folder: pane.cwd || space.folder || terminal.cwd,
        title: record.title || terminal.title || "OpenCode conversation"
      });
    }
  }
  const visible = entries.filter(e => e.terminal === focused?.terminal);
  return { entries, viewed: visible.length === 1 ? visible[0].key : null };
}

export function merge(saved, current, now) {
  const entries = new Map(saved.entries.map(e => [e.key, e]));
  for (const entry of current.entries) {
    const old = entries.get(entry.key);
    const unchanged = old && Object.entries(entry).every(([k, v]) => old[k] === v);
    entries.set(entry.key, unchanged ? old : { ...entry, savedAt: now });
  }
  return { version: 1, entries: [...entries.values()],
    lastViewed: current.viewed ?? saved.lastViewed ?? null };
}

export function decode(raw) {
  if (raw === null) return { version: 1, entries: [], lastViewed: null };
  const data = JSON.parse(raw);
  if (data.version !== 1 || !Array.isArray(data.entries)) throw new Error("Unrecognized recovery file; left untouched.");
  return data;
}

export function resumeAction(entry, spaces) {
  if (!/^ses_[A-Za-z0-9_-]+$/.test(entry.sessionID) || !entry.folder) throw new Error("Invalid saved session or folder.");
  const args = { folder: entry.folder, argv: ["opencode", "--session", entry.sessionID] };
  // New tab: never type a command into an existing agent or shell.
  if (spaces.some(s => s.id === entry.space && (s.machine ?? null) === entry.machine)) {
    return ["tab.new", { ...args, space: entry.space }];
  }
  return ["space.new", { ...args, name: entry.spaceName, machine: entry.machine ?? "" }];
}

export function liveSession(entry, terminals) {
  const matches = terminals.filter(t => t.state === "live" &&
    t.records?.[entry.sessionID]?.app === "opencode" &&
    (t.address.includes("/") ? t.address.split("/")[0] : null) === entry.machine);
  return matches.find(t => t.address === entry.terminal) ?? matches[0];
}
