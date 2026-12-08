import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextareaState, Textarea } from "gpui-base";
import { checking, closeOverlay, exec, focused, home, layout, nextCommand, notify, openOverlay, props, run, spaces, theme } from "herdr";
import { WORKFLOWS, launchArgs, workflow } from "./catalog.js";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

export default class Workflows extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.dialog = Boolean(p.workflow);
    this.overlay = p.overlay;
    this.error = "";
    this.launching = false;
    if (this.dialog) {
      this.item = workflow(p.workflow);
      this.spaceID = p.space;
      this.folder = InputState.new({ value: p.folder ?? "", placeholder: "/absolute/path/to/repository" });
      this.task = TextareaState.new({ value: "", placeholder: this.item.placeholder, rows: 4 });
      this.handle = cx.focus_handle();
      if (!checking()) this.task.focus();
      return;
    }
    if (checking()) return;
    cx.spawn(async cx => {
      for (;;) {
        const command = await nextCommand();
        cx.notify(); // Stop an old copy's loop after hot reload.
        if (WORKFLOWS.some(item => item.id === command)) this.open(command);
      }
    });
  }

  open(id) {
    if (checking()) return;
    const space = spaces().find(item => item.active);
    if (!space || space.machine != null) {
      notify({ title: "Workflows", body: "Select a local space first; these skills are installed on this Mac.", level: "error" });
      return;
    }
    const source = focused();
    openOverlay({
      mod: "workflows", kind: "dialog", width: 580,
      props: { workflow: id, space: space.id, folder: source?.cwd || space.folder || home() },
    });
  }

  start(cx) {
    if (checking() || this.launching) return;
    let args;
    try {
      args = launchArgs(this.item.id, this.task.value(), this.folder.value(), spaces().find(item => item.id === this.spaceID));
    } catch (error) {
      this.error = error.message;
      cx.notify();
      return;
    }
    this.launching = true;
    this.error = "";
    cx.notify();
    cx.spawn(async cx => {
      try {
        const repo = await exec("git", ["rev-parse", "--show-toplevel"], { cwd: args.folder, timeout: 10000 });
        if (!this.isLive(cx)) return;
        if (repo.code !== 0) throw new Error("The folder must be an existing Git checkout or worktree.");
        // Herdr's GUI PATH on this Mac resolves bare opencode to Homebrew V1.
        const executable = `${home()}/.opencode/bin/opencode`;
        const version = await exec(executable, ["--version"], { timeout: 10000 });
        if (!this.isLive(cx)) return;
        if (version.code !== 0 || !/^(?:opencode\s+v?)?2\./.test(version.stdout.trim())) {
          throw new Error(`OpenCode V2 is required at ${executable}.`);
        }
        const space = spaces().find(item => item.id === this.spaceID);
        if (!space || space.machine != null) throw new Error("The original local space is no longer available. Reopen this workflow.");
        // Never send to an existing terminal or change the global agent launcher.
        // Herdr's task field becomes positional input; V2 treats that as a directory.
        run("tab.new", { ...args, argv: [executable, ...args.argv.slice(1)] });
        closeOverlay(this.overlay);
      } catch (error) {
        this.error = String(error.message ?? error);
      } finally {
        this.launching = false;
        this.isLive(cx);
      }
    });
  }

  isLive(cx) {
    if (this.closed) return false;
    // A replaced script generation must not launch after an awaited check.
    try { cx.notify(); return true; } catch { return false; }
  }

  close() {
    this.closed = true;
    this.folder?.release();
    this.task?.release();
  }

  render(cx) {
    const t = theme();
    if (!this.dialog) {
      const narrow = (find(layout(), "sidebar")?.size?.px ?? 268) < 160;
      return v_flex().size_full().min_h(0).px(narrow ? 4 : 12).py(8).gap(3).text_color(t.foreground)
        .child(div().px(7).pb(4).text_size(11.5).text_color(t.dim).child(narrow ? "▶" : "Workflows"))
        .children(WORKFLOWS.map(item =>
          h_flex().id(`workflow-${item.id}`).h(32).flex_none().px(7).gap(8).items_center().rounded(6).cursor_pointer()
            .hover(style => style.bg(t.hover)).on_click(() => this.open(item.id))
            .child(div().text_size(12).text_color(t.accent).child(item.id === "review" ? "◇" : "+"))
            .when(!narrow, el => el.child(div().flex_1().text_size(12.5).child(item.title)))
        ));
    }
    const label = text => div().pt(14).pb(6).text_size(11.5).text_color(t.dim).child(text);
    const button = (id, text, primary, action) => h_flex().id(id).h(32).px(12).items_center().rounded(7)
      .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
      .text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5).cursor_pointer()
      .hover(style => style.opacity(0.88)).on_click(action).child(text);
    return v_flex().id("workflow-dialog").track_focus(this.handle).w_full().p(20).bg(t.popover).text_color(t.foreground)
      .on_key_down((event, cx) => {
        if (event.key === "escape") { closeOverlay(this.overlay); cx.stop_propagation(); }
      })
      .child(div().text_size(16).font_semibold().child(this.item.title))
      .child(div().pt(5).text_size(12).text_color(t.muted).child(`@${this.item.skill}`))
      .child(label("Repository / worktree on this Mac"))
      .child(Input.new(this.folder).h(36).px(10).rounded(7).border_1().border_color(t.input).bg(t.background).text_size(12.5).text_color(t.foreground))
      .child(label(this.item.id === "review" ? "PR URL and optional review focus" : "Ticket / implementation requirements"))
      .child(Textarea.new(this.task).h(114).p(10).rounded(7).border_1().border_color(t.input).bg(t.background).text_size(12.5).text_color(t.foreground))
      .child(div().pt(10).text_size(11.5).text_color(t.muted).child(this.item.hint))
      .child(div().pt(7).text_size(11.5).text_color(t.dim).child("Starts a new OpenCode tab in this space. Existing agents are never sent input."))
      .when(Boolean(this.error), el => el.child(div().pt(10).text_size(12).text_color(t.blocked).child(this.error)))
      .child(h_flex().pt(18).gap(8).justify_end()
        .child(button("workflow-cancel", "Cancel", false, () => closeOverlay(this.overlay)))
        .child(button("workflow-start", this.launching ? "Checking…" : "Start new tab", true, (_event, cx) => this.start(cx))));
  }
}
