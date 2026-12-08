Source: https://github.com/duartecaldascardoso/caldas-stack @ 7e94598972bffa62682d9b8e360f0307950dedbe, path kanban-md/mods/kanban-md (+ icons/), CLI kanban-md/bin/kanban.
Local changes: main.js under `herdr-app check` skips the launcher's tab.new/select and returns before mkdir ~/kanban, git/gh, polling.
bin/kanban: imports rewritten "../mods/kanban-md/X.js" -> "../X.js" (it lives in mods/kanban-md/bin). Not on PATH.
Upstream keys.json (not installed): {"global":{"cmd-shift-k":"mod.open:kanban-md"}}.
