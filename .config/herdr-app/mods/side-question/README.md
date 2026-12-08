# Ask about a passage in a side session

In a local OpenCode pane in Herdr's personal `main-prs` layout:

1. Select the passage. Hold **Shift** while dragging if OpenCode captures the mouse.
2. Press **Cmd+Shift+A** (**A**sk).
3. A right-hand OpenCode pane opens with the source session ID and quoted passage
   in an editable draft. Type after `My question:` and press Enter yourself.

The shortcut copies the selection for you, even if copy-on-select is disabled.
The parent remains in its original pane; it is not forked, interrupted, resumed,
or sent a message. The new conversation starts fresh rather than copying all
of the parent's history. Its agent can retrieve the referenced session if its
available tools permit it; an ID alone does not automatically load history.

## Scope and safety

- macOS, local Herdr terminal panes, default local OpenCode service only.
- Requires an active conversation and a nonempty selected passage, at most 64 KiB.
- Unsupported remote/standalone/custom-database sources fail rather than opening
  a side conversation against the wrong backend.
- Only a local, owner-only Unix socket exposes the exact *currently displayed*
  session ID and directory. No transcript/clipboard data is saved by the bridge.
- Selected text is treated as quoted context, never interpolated into shell code.
- Existing keys, PR controls, layout nodes and OpenCode's disabled internal tabs
  are preserved. Nothing requires restarting Herdr or the OpenCode service.
- If a pane reports that the plugin is not ready, run `/reload` in that pane.
- Draft prefilling uses the installed OpenCode V2 runtime's route-prompt support,
  which is not yet a documented stable plugin API. It was live-tested with this
  installation (OpenCode v2.3.0); revalidate after OpenCode upgrades. `--prompt` is intentionally
  never used because that flag automatically submits.
- Both Herdr-native selection and OpenCode's own rendered selection are supported.
  Only native selections use the clipboard; an unrelated old clipboard is never
  used as a fallback when no selection exists.
- Prefill is one-shot. If you type or paste into the new pane before the handoff
  finishes, it aborts rather than replacing your draft.

## Files

- `keys.json`: `global.cmd-shift-a = side-question.open`.
- `layouts/main-prs.json`: invisible `side-question` floating mod.
- `mods/side-question/main.js`: selection capture and command handler.
- `mods/side-question/open.mjs`: target validation, draft, right-hand launch.
- `~/.config/opencode/plugins/herdr-side-question/`: live TUI metadata bridge.
- `~/.local/state/opencode/herdr-side-question/`: owner-only ephemeral sockets.

Tests (no LLM calls):

```sh
node --test ~/.config/herdr-app/mods/side-question/*.test.mjs
herdr-app check ~/.config/herdr-app/mods/side-question
```

## Disable / rollback

Remove only `global.cmd-shift-a` from `keys.json` and the `side-question` float
from `layouts/main-prs.json`. The remaining files are inert once the mod is no
longer mounted; removing the OpenCode plugin directory unloads its bridge.

Original keys/layout were backed up to:

`~/.config/herdr-app/backups/side-question-20261203-161202/`

Do not blindly restore those files over newer personal changes.
