import { View, div } from "gpui-kit";
import { run, props, focused, terminals, commands, theme, closeOverlay, checking } from "herdr";

// Kept as data so the same mapping drives the menu and its key handler.
export const PREFIX = {
  d: ["Detach (close window; terminals keep running)", "window.close"],
  w: ["Workspace picker", "mod.open", { name: "picker" }],
  "|": ["Split right", "pane.split", { direction: "right" }],
  "-": ["Split down", "pane.split", { direction: "down" }],
  z: ["Zoom pane", "pane.zoom"],
  c: ["New tab", "tab.new"],
  "?": ["Help", "app.help"]
};
export const DIRECTIONS = {
  h: "left", j: "down", k: "up", l: "right",
  left: "left", down: "down", up: "up", right: "right",
  pageup: "page_up", pagedown: "page_down",
  home: "line_start", end: "line_end", g: "home", G: "end"
};

export default class KeyModes extends View {
  init(_props, cx) {
    this.mode = props()?.mode ?? "prefix";
    // Capture the terminal before this dialog takes keyboard focus.
    this.terminal = props()?.terminal ?? focused()?.terminal;
    this.pane = focused()?.pane;
    this.handle = cx.focus_handle();
    this.canResize = commands().some(c => c.name === "pane.resize");
    if (checking()) return;
    this.handle.focus();
    if (this.mode === "copy") this.beginCopy();
  }

  beginCopy() {
    if (!this.terminal) { this.message = "Focus a terminal before entering copy mode."; return; }
    run("terminal.select", { terminal: this.terminal, at: "cursor" });
  }

  exit() { closeOverlay(props().overlay); }

  close() {
    if (this.mode === "copy" && this.terminal && !this.copied && !checking()) {
      run("terminal.clear_selection", { terminal: this.terminal });
    }
  }

  key(e, cx) {
    cx.stop_propagation();
    const chord = e.keystroke;
    const key = e.key_char ?? e.key;
    if (e.key === "escape" || chord === "ctrl-space" || key === "q") return this.exit();
    if (this.mode === "prefix") {
      if (key === "[") {
        this.mode = "copy";
        this.beginCopy();
      } else if (key === ",") {
        this.mode = "resize";
      } else if (key === "r") {
        this.message = "JSON settings, keys, layouts and mods reload automatically on save.";
      } else if (PREFIX[key]) {
        const [, command, args] = PREFIX[key];
        this.exit();
        run(command, args);
      } else {
        this.message = `No prefix binding for ${e.keystroke}. Esc cancels.`;
      }
    } else if (this.mode === "copy" && this.terminal) {
      if (key === "y" || e.key === "enter" || chord === "cmd-c") {
        this.copied = true;
        this.exit();
        // Copy's native command targets keyboard focus, unlike selection commands.
        run("pane.focus", { terminal: this.terminal });
        run("terminal.copy");
      } else if (e.key === "space" || key === " ") {
        const at = terminals().find(t => t.address === this.terminal)?.selection?.end;
        if (at) run("terminal.select", { terminal: this.terminal, at });
      } else {
        const direction = chord === "ctrl-u" ? "page_up" : chord === "ctrl-d" ? "page_down" : DIRECTIONS[key];
        if (direction) run("terminal.adjust_selection", { terminal: this.terminal, direction });
      }
    } else if (this.mode === "resize" && this.canResize) {
      const direction = DIRECTIONS[key];
      if (["left", "right", "up", "down"].includes(direction)) {
        run("pane.resize", { pane: this.pane, direction, px: e.modifiers.shift ? 80 : 40 });
      }
    }
    cx.notify();
  }

  render() {
    const t = theme();
    let title = "Prefix — Ctrl+Space", help;
    if (this.mode === "copy") {
      title = "Copy mode";
      help = "Arrows / hjkl extend selection · Space resets anchor\nPgUp/PgDn scroll · g/G top/bottom · Home/End line\ny / Enter copies · Esc / q cancels";
    } else if (this.mode === "resize") {
      title = "Resize mode";
      help = this.canResize
        ? "Arrows / hjkl move pane borders · Shift = larger steps\nEsc / q exits"
        : "This installed version has no pane.resize command.\nDrag a split divider to resize. Newer upstream versions\nexpose pane.resize; this mode will enable after upgrading.";
    } else {
      help = "d detach · w workspaces · | split right · - split down\nz zoom · c new tab · , resize · [ copy · ? help\nr explains live reload · Esc cancels";
    }
    return div().id("key-modes").track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .p(18).bg(t.popover).text_color(t.foreground).text_size(13)
      .child(div().font_semibold().mb(10).child(title))
      .child(div().text_color(t.muted).child(help))
      .when(Boolean(this.message), el => el.child(div().mt(10).text_color(t.accent).child(this.message)));
  }
}
