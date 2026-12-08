# Pinned installation

- Repository: https://github.com/Paul-Yuchao-Dong/herdr-screen-picker
- Commit: `135ec544598c24ef32d74232594493d6a6824332`
- Runtime directory: `mods/screen-picker`
- Local adaptation: skip terminal reads, path probing and focus work during `herdr-app check` with `checking()`.
- Shortcut: Ctrl+Shift+O.
- Reads the focused terminal's current screen and probes local paths. Selected URLs open in the browser; selected paths open in their default apps. Commands are copy-only. Remote filesystem routing is not supported.
- Installed by copying reviewed files, not the upstream destructive installer.
