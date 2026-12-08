import { View, div } from "gpui-kit";
import { v_flex, h_flex, TextareaState, Textarea } from "gpui-base";
import { theme, props, spaces, panes, focused, exec, checking, openOverlay, closeOverlay,
  run, nextCommand, shared, setShared, layout, knownAgents, home, readTextFile, writeTextFile } from "herdr";
import { compose, orchestrator, parseWorktrees, snippets } from "./prompts.js";

const CONTROLLER_CONFIG = () => `${home()}/.config/opencode/agentic/config.json`;

function context() {
  const space = spaces().find(s => s.id === focused()?.space);
  const tabs = new Set((space?.tabs ?? []).map(t => t.id));
  const folder = focused()?.cwd || panes().find(p => tabs.has(p.tab) && p.cwd)?.cwd || space?.folder;
  return { space, folder, on: space?.machine ?? null };
}
function narrow(node = layout()) {
  if (node?.id === "sidebar") return (node.size?.px ?? 268) < 160;
  return (node?.children ?? []).some(child => narrow(child));
}
const button = (id, text, action, primary = false, disabled = false) => {
  const t = theme();
  return div().id(id).px(12).py(7).rounded(6).border_1().border_color(t.border)
    .bg(primary && !disabled ? t.solid : t.raised).text_color(disabled ? t.dim : primary ? t.solid_foreground : t.foreground)
    .cursor_pointer().hover(s => s.opacity(0.85)).on_click((e, cx) => { if (!disabled) action(e, cx); }).child(text);
};

export default class Workbench extends View {
  init(_props, cx) {
    this.mode = props()?.mode ?? "sidebar";
    this.error = "";
    this.busy = false;
    const savedAutoApproval = shared("workbench.auto-approve");
    this.autoApprove = typeof savedAutoApproval === "boolean" ? savedAutoApproval : false;
    this.autoApproveBusy = false;
    this.autoApproveError = "";
    this.trees = [];
    this.handle = cx.focus_handle();
    if (this.mode !== "sidebar") this.initDraft(cx);
    if (checking()) return;
    if (this.mode === "sidebar") {
      this.loadAutoApproval(cx);
      this.refresh(cx);
      cx.timer.every(15000, cx => this.refresh(cx));
      cx.spawn(async cx => {
        for (;;) {
          const command = await nextCommand();
          if (["goal", "orchestrator", ...Object.keys(snippets)].includes(command)) this.openDraft(command);
          if (command === "template") this.template(cx);
          if (command === "upgrade-diff") this.upgradeDiff(cx);
           if (command === "worktrees") this.worktree("open");
           if (command === "tasks") this.openTasks();
          cx.notify();
        }
      });
    }
  }

  loadAutoApproval(cx) {
    if (checking()) return;
    cx.spawn(async cx => {
      try {
        const raw = await readTextFile(CONTROLLER_CONFIG());
        const config = raw ? JSON.parse(raw) : {};
        const saved = shared("workbench.auto-approve");
        this.autoApprove = typeof saved === "boolean" ? saved : config.auto_approve === true;
        setShared("workbench.auto-approve", this.autoApprove);
      } catch (e) {
        const saved = shared("workbench.auto-approve");
        this.autoApprove = typeof saved === "boolean" ? saved : false;
        this.autoApproveError = `Could not read auto-approval setting: ${String(e.message ?? e)}`;
      }
      cx.notify();
    });
  }

  setAutoApproval(enabled, cx) {
    if (this.autoApproveBusy) return;
    const previous = this.autoApprove;
    this.autoApprove = enabled;
    this.autoApproveBusy = true;
    this.autoApproveError = "";
    setShared("workbench.auto-approve", enabled);
    if (checking()) {
      this.autoApproveBusy = false;
      cx.notify();
      return;
    }
    cx.spawn(async cx => {
      try {
        const path = CONTROLLER_CONFIG();
        const raw = await readTextFile(path);
        const config = raw ? JSON.parse(raw) : {};
        config.auto_approve = enabled;
        await writeTextFile(path, JSON.stringify(config, null, 2) + "\n", raw);
      } catch (e) {
        this.autoApprove = previous;
        setShared("workbench.auto-approve", previous);
        this.autoApproveError = `Could not save auto-approval setting: ${String(e.message ?? e)}`;
      } finally {
        this.autoApproveBusy = false;
        cx.notify();
      }
    });
  }

  initDraft(cx) {
    const saved = shared(`workbench.draft.${this.mode}`) ?? {};
    this.feature = TextareaState.new({ value: saved.feature ?? "", placeholder: "Describe the feature and its constraints…", rows: 3 });
    this.workflow = TextareaState.new({ value: saved.workflow ?? "", placeholder: "Paste the complete implementation workflow…", rows: 4 });
    this.output = TextareaState.new({ value: saved.output ?? compose(this.mode, saved.feature ?? "", saved.workflow ?? ""), rows: 10 });
    for (const input of [this.feature, this.workflow]) input.on("change", (_e, cx) => {
      this.rebuild(); cx.notify();
    });
    this.output.on("change", (_e, cx) => { this.saveDraft(); this.copied = false; cx.notify(); });
    if (!checking()) cx.timer.after(100, () => (snippets[this.mode] ? this.output : this.feature).focus());
  }

  rebuild() {
    this.output.set_value(compose(this.mode, this.feature.value(), this.workflow.value()));
    this.saveDraft(); this.copied = false;
  }

  saveDraft() {
    setShared(`workbench.draft.${this.mode}`, { feature: this.feature.value(), workflow: this.workflow.value(), output: this.output.value() });
  }

  openDraft(mode) {
    openOverlay({ mod: "workbench", props: { mode }, kind: "dialog", width: 800, height: 720 });
  }

  openTasks() {
    openOverlay({ mod: "agentic-tasks", kind: "dialog", width: 920, height: 760 });
  }

  worktree(action) {
    const c = context();
    if (!c.space) return;
    openOverlay({ mod: "worktree", props: { space: c.space.id, action }, kind: "dialog", width: 640, height: 480 });
  }

  refresh(cx) {
    if (this.loading) return;
    const c = context();
    const key = JSON.stringify([c.folder, c.on]);
    if (key !== this.key) this.trees = [];
    this.key = key;
    if (!c.folder) { this.trees = []; this.treeMessage = "Select a repository space"; return; }
    this.loading = true;
    cx.spawn(async cx => {
      try {
        const result = await exec("git", ["-c", "core.quotePath=false", "worktree", "list", "--porcelain"], { cwd: c.folder, on: c.on });
        if (this.key !== key) return;
        this.trees = result.code === 0 ? parseWorktrees(result.stdout) : [];
        this.treeMessage = result.code === 0 ? "No checkouts" : result.stderr.includes("not a git repository") ? "Not a Git repository" : "Git unavailable — browse for details";
      } catch (e) { if (this.key === key) { this.trees = []; this.treeMessage = String(e); } }
      finally { this.loading = false; cx.notify(); }
    });
  }

  async app(command, args) {
    const result = await exec("herdr-app", ["do", command, JSON.stringify(args)]);
    if (result.code !== 0) throw new Error(result.stderr || result.stdout || `${command} failed`);
    const value = JSON.parse(result.stdout);
    if (value.error) throw new Error(value.error);
    return value;
  }

  template(cx) {
    if (this.busy) return;
    const c = context();
    if (!c.space || !c.folder) { this.error = "Select a space first."; cx.notify(); return; }
    this.busy = true; this.error = ""; cx.notify();
    cx.spawn(async cx => {
      let tab;
      try {
        // Preflight on the target machine; never submit a task or rearrange an existing tab.
        const agents = await knownAgents({ on: c.on });
        const agent = agents.find(a => a.installed && (a.key === "opencode" || a.run?.[0]?.endsWith("opencode")));
        if (!agent) throw new Error("Herdr could not find OpenCode on this machine. No tab was created.");
        tab = await this.app("tab.new", { space: c.space.id, folder: c.folder, name: "Agent · diff · shell", argv: agent.run, focus: false });
        const root = panes().find(p => p.tab === tab.tab);
        if (!root) throw new Error("The new tab is not ready; it was kept. Select it to finish the layout.");
        const sizingKey = `shell-${Date.now()}`;
        const right = await this.app("pane.split", { pane: root.pane, direction: "right", mod: "workbench-changes", props: { sizingKey } });
        const shell = await this.app("pane.split", { pane: right.pane, direction: "down" });
        await this.app("pane.rename", { pane: root.pane, name: "Agent" });
        await this.app("pane.rename", { pane: right.pane, name: "Changes / diff" });
        await this.app("pane.rename", { pane: shell.pane, name: "Dev server / shell" });
        setShared(`workbench.shell-size.${sizingKey}`, { shell: shell.pane });
        await this.app("tab.select", { id: tab.tab });
        await this.app("pane.focus", { pane: root.pane });
      } catch (e) { this.error = `${String(e.message ?? e)}${tab ? " Any created panes were kept; no cleanup was forced." : ""}`; }
      finally { this.busy = false; cx.notify(); }
    });
  }

  openTree(tree, cx) {
    const c = context();
    const all = panes();
    const existing = spaces().find(s => {
      if ((s.machine ?? null) !== c.on) return false;
      const at = all.find(p => s.tabs.some(t => t.id === p.tab) && p.cwd)?.cwd || s.folder;
      if (!at || !(at === tree.path || at.startsWith(tree.path + "/"))) return false;
      return !this.trees.some(t => t.path !== tree.path && t.path.length > tree.path.length && (at === t.path || at.startsWith(t.path + "/")));
    });
    if (existing) run("space.select", { id: existing.id });
    else run("space.new", { folder: tree.path, machine: c.on ?? "" });
    this.refresh(cx);
  }

  upgradeDiff(cx) {
    const c = context(), tab = c.space?.tabs.find(t => t.id === focused()?.tab);
    if (this.busy || tab?.name !== "Agent · diff · shell") return;
    const current = panes().filter(p => p.tab === tab.id);
    const old = current.find(p => p.mod === "changes" && !p.terminal);
    const shell = current.find(p => p.name === "Dev server / shell" && p.terminal);
    if (!old || !shell) return;
    this.busy = true;
    cx.spawn(async cx => {
      try {
        // Construct the replacement first. Only the obsolete read-only mod is closed.
        const diff = await this.app("pane.split", { pane: shell.pane, direction: "down", mod: "workbench-changes" });
        await this.app("pane.swap", { pane: diff.pane, target: shell.pane });
        await this.app("pane.close", { pane: old.pane });
        await this.app("pane.rename", { pane: diff.pane, name: "Changes / diff" });
      } catch (e) { this.error = `Diff upgrade failed; existing terminals kept: ${String(e)}`; }
      finally { this.busy = false; cx.notify(); }
    });
  }

  row(id, icon, label, hint, action) {
    const t = theme();
    return h_flex().id(id).h(28).px(8).gap(8).items_center().rounded(6).cursor_pointer()
      .hover(s => s.bg(t.hover)).on_click(action)
      .child(div().w(16).text_color(t.muted).child(icon))
      .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(label))
      .child(div().text_size(9).text_color(t.dim).child(hint));
  }

  heading(label, tail, action) {
    const t = theme();
    return h_flex().h(25).px(8).items_center().text_size(11).text_color(t.dim)
      .child(div().flex_1().child(label))
      .child(div().id(`heading-${label}`).px(4).cursor_pointer().hover(s => s.text_color(t.foreground)).on_click(action).child(tail));
  }

  autoApproval(cx) {
    const t = theme(), on = this.autoApprove, disabled = this.autoApproveBusy;
    return h_flex().id("global-auto-approval").min_h(42).px(8).gap(8).items_center().rounded(6)
      .bg(on ? t.blocked : t.raised).cursor_pointer().hover(s => s.opacity(0.9))
      .on_click((_e, cx) => this.setAutoApproval(!this.autoApprove, cx))
      .child(div().w(16).text_color(on ? t.solid_foreground : t.muted).child("!"))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().truncate().text_color(on ? t.solid_foreground : t.foreground).child("Auto-approve all actions"))
        .child(div().text_size(10).truncate().text_color(on ? t.solid_foreground : t.dim)
          .child(disabled ? "SAVING…" : on ? "ON · review and permission prompts bypassed" : "OFF · review required")))
      .child(div().id("global-auto-approval-toggle").w(36).h(20).rounded(10).p(2).flex()
        .when(on, el => el.justify_end()).bg(on ? t.solid_foreground : t.hover)
        .child(div().w(16).h(16).rounded(8).bg(on ? t.blocked : t.muted)));
  }

  sidebar(cx) {
    const t = theme();
    if (narrow()) return div().id("workbench-rail").p(8).text_color(t.muted).cursor_pointer().on_click(() => this.openDraft("goal")).child("◇");
    const c = context();
    if (!checking() && this.key !== JSON.stringify([c.folder, c.on])) cx.timer.after(0, cx => this.refresh(cx));
    return v_flex().id("workbench-sidebar").size_full().px(8).text_size(12).overflow_y_scrollbar()
      .child(this.autoApproval(cx))
      .when(Boolean(this.autoApproveError), el => el.child(div().px(8).py(4).text_size(10).text_color(t.blocked).child(this.autoApproveError)))
      .child(this.heading("Agentic coding", "↗", () => this.openTasks()))
      .child(this.row("agentic-tasks", "▶", "Agentic tasks", "REVIEW & RUN", () => this.openTasks()))
      .child(this.row("goal-builder", "◇", "Build a /goal prompt", "DRAFT", () => this.openDraft("goal")))
      .child(this.row("lead-orchestrator", "≡", "Implementation workflow", "RISK-BASED", () => this.openDraft("orchestrator")))
      .children(Object.entries(snippets).map(([key, item]) => this.row(`skill-${key}`, "·", item.title, "", () => this.openDraft(key))))
      .child(this.heading("Space templates", "+", (_e, cx) => this.template(cx)))
      .child(this.row("workmux-template", "⊞", this.busy ? "Creating layout…" : "Agent · diff · shell", "NEW TAB", (_e, cx) => this.template(cx)))
      .when(Boolean(this.error), el => el.child(div().px(8).py(4).text_size(10).text_color(t.blocked).child(this.error)))
      .child(this.heading("Worktrees", "+", () => this.worktree("new")))
      .when(!this.trees.length, el => el.child(div().px(8).py(4).text_size(11).text_color(t.dim).truncate().child(this.loading ? "Reading checkouts…" : this.treeMessage ?? "Select a repository space")))
      .children(this.trees.slice(0, 2).map((tree, i) => this.row(`tree-${i}`, "⑂", tree.branch, tree.path === c.folder ? "HERE" : "OPEN", (_e, cx) => this.openTree(tree, cx))))
      .child(this.row("all-worktrees", "…", "Browse all worktrees", String(this.trees.length), () => this.worktree("open")));
  }

  draft() {
    const t = theme();
    const goal = this.mode === "goal", snippet = snippets[this.mode];
    const label = text => div().text_size(11).text_color(t.muted).child(text);
    const field = (state, height) => Textarea.new(state).w_full().h(height).p(10).rounded(7).border_1().border_color(t.input).bg(t.background).text_size(12).text_color(t.foreground);
    return v_flex().id("workflow-draft").track_focus(this.handle).size_full().p(20).gap(10).bg(t.popover).text_color(t.foreground)
      .child(h_flex().items_center().child(div().flex_1().text_size(17).font_semibold().child(snippet?.title ?? (goal ? "Build a /goal prompt" : "Lead implementation workflow")))
        .child(button("draft-close", "Close", () => closeOverlay(props().overlay))))
      .child(div().text_size(12).text_color(t.muted).child("Edit, copy, then paste into your agent. Nothing is submitted or executed here."))
      .child(v_flex().id("draft-fields").flex_1().min_h(0).gap(8).overflow_y_scrollbar()
        .when(!snippet, el => el.child(label("FEATURE REQUEST")).child(field(this.feature, 80)))
        .when(goal, el => el.child(h_flex().items_center().child(div().flex_1().child(label("IMPLEMENTATION WORKFLOW")))
          .child(button("use-lead-workflow", "Use lead workflow", (_e, cx) => { this.workflow.set_value(orchestrator); this.rebuild(); cx.notify(); })))
          .child(field(this.workflow, 110)))
        .child(label("COPYABLE PROMPT · editable · locally saved draft"))
        .child(field(this.output, snippet ? 380 : goal ? 210 : 310)))
      .child(div().text_size(11).text_color(t.dim).child(goal ? "4000 characters applies to the generated /goal. Reference the installed workflow skill to avoid duplicated instructions." : "Copyable drafts do not start tasks. Use Agentic tasks for explicit approval, tracked execution and evidence."))
      .child(h_flex().items_center().gap(10)
        .child(div().flex_1().text_size(11).text_color(t.dim).child(`${this.output.value().length} characters · copy only`))
        .child(button("copy-workflow", this.copied ? "Copied ✓" : "Copy prompt", (_e, cx) => {
          cx.write_to_clipboard(this.output.value()); this.copied = true; cx.notify();
        }, true)));
  }

  render(cx) { return this.mode === "sidebar" ? this.sidebar(cx) : this.draft(); }
}
