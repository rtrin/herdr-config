# herdr-config

Backup of Herdr (`herdr-app` and `herdr`) configuration files.

## Included
- `.config/herdr-app/` — settings, keybindings (`keys.json`), layouts, themes, mods, and state (`shared.json`, `view.json`, `window.json`, `installed.json`, `data/`)
- `.config/herdr/` — CLI/server config (`config.toml`, `plugins.json`, `plugins/config/`)

Runtime sockets, logs, telemetry, backups, update caches, and `node_modules` / GitHub plugin checkouts are excluded.

## Restore on another machine
```bash
git clone https://github.com/rtrin/herdr-config.git /tmp/herdr-config
rsync -av /tmp/herdr-config/.config/ ~/.config/
```
