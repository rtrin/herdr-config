Source: https://github.com/SimonBystromTableCheck/herdr-mods @ 96e6cf106447f6bf93801f51e4c1ab4b42740d79, path skills/mods/skills.
Local changes: self-updater removed (update.js and UPDATE.md not installed; SelfUpdate import, start and header pill removed; no versions.json fetch, no Claude update tab).
mod.json "source" renamed to "pinned_source" with commit, so no herdr-mods updater/agent treats it as updatable.
init() returns early under `herdr-app check`.
Split-pane adaptation: Cmd+Alt+Left uses pane.go when the Skills model pane is focused, rather than refocusing itself. Layout-sidebar behavior is preserved.
