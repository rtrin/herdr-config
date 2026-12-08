import { View, div } from "gpui-kit";
import { v_flex, h_flex, TextareaState, Textarea } from "gpui-base";
import { theme, props, focused, exec, checking, closeOverlay, spaces, panes, knownAgents, run, nextCommand, shared } from "herdr";

const RUNNER = "/Users/richardtrinh/.config/opencode/agentic/runner.py";
const button = (id, text, action, primary = false, disabled = false) => {
  const t = theme();
  return div().id(id).px(12).py(7).rounded(6).border_1().border_color(t.border)
    .bg(primary && !disabled ? t.solid : t.raised).text_color(disabled ? t.dim : primary ? t.solid_foreground : t.foreground)
    .cursor_pointer().hover(s => s.opacity(0.85)).on_click((e, cx) => { if (!disabled) action(e, cx); }).child(text);
};

// Intent: Richard reviews bounded jobs without losing his active coding panes.
// Domain: task, worktree, acceptance criteria, check, review, blocker, evidence.
// Palette/depth/type: existing Herdr foreground/muted/blocked/solid tokens,
// inset fields and quiet borders; inherit Herdr's type and 4px spacing scale.
// Signature: frozen task contract precedes every Run; status links to evidence.
// No dashboard cards, metrics grid, new palette, or rearranged terminal layout.
export default class AgenticTasks extends View {
  init(_props, cx) {
    const focus = focused();
    const space = spaces().find(s => s.id === focus?.space);
    const tabs = new Set((space?.tabs ?? []).map(t => t.id));
    const folder = focus?.cwd || panes().find(p => tabs.has(p.tab) && p.cwd)?.cwd || space?.folder || "";
    this.remote = Boolean(space?.machine);
    this.folder = TextareaState.new({ value: folder, rows: 1, placeholder: "Absolute local repository/folder" });
    this.title = TextareaState.new({ value: "", rows: 1, placeholder: "Short task title" });
    this.task = TextareaState.new({ value: "", rows: 4, placeholder: "Objective, acceptance criteria and exclusions…" });
    this.lane = "normal";
    this.readonly = false;
    this.ui = false;
    this.items = [];
    this.error = "";
    this.busy = false;
    this.selected = null;
    this.preview = false;
    this.previewTask = null;
    this.selectionVersion = 0;
    this.handle = cx.focus_handle();
    if (!checking()) {
      this.refresh(cx);
      cx.timer.every(5000, cx => this.refresh(cx));
      cx.spawn(async cx => {
        for (;;) {
          const command = await nextCommand();
          if (command === "refresh") this.refresh(cx);
          if (command === "new") this.select(null);
          if (command === "latest") this.act(cx, async () => {
            const version = this.selectionVersion;
            const items = await this.call("list");
            if (items.length) {
              const task = await this.call("show", [items[0].id]);
              if (version === this.selectionVersion) this.select(task);
            }
          });
          cx.notify();
        }
      });
    }
  }

  async call(command, args = []) {
    // argv transport only: task text and paths never become shell source.
    const result = await exec("python3", [RUNNER, command, ...args]);
    let value;
    try { value = JSON.parse(result.stdout); }
    catch { throw new Error(result.stderr || "Task controller returned invalid JSON"); }
    if (result.code !== 0 || !value.ok) throw new Error(value.error || result.stderr || "Controller failed");
    return value.data;
  }

  refresh(cx) {
    if (this.loading) return;
    this.loading = true;
    const selectedID = this.selected?.id, version = this.selectionVersion;
    cx.spawn(async cx => {
      try {
        this.items = await this.call("list");
        if (selectedID && version === this.selectionVersion && this.selected?.id === selectedID) {
          const task = await this.call("show", [selectedID]);
          if (version === this.selectionVersion && this.selected?.id === selectedID) this.selected = task;
        }
      } catch (e) { this.error = String(e.message ?? e); }
      finally { this.loading = false; cx.notify(); }
    });
  }

  select(task, preview = false) {
    this.selectionVersion += 1;
    this.selected = task;
    this.preview = preview;
    this.previewTask = preview ? task?.id : null;
  }

  reviewed(item) { return this.preview && this.previewTask === item.id; }
  autoApprove() { return shared("workbench.auto-approve") === true; }

  applyStatus(task) {
    if (this.selected?.id === task.id) this.selected = task;
  }

  act(cx, action) {
    if (this.busy) return;
    this.busy = true; this.error = ""; cx.notify();
    cx.spawn(async cx => {
      try { await action(); }
      catch (e) { this.error = String(e.message ?? e); }
      finally { this.busy = false; this.refresh(cx); cx.notify(); }
    });
  }

  queue(cx) {
    if (this.remote) { this.error = "This controller supports local workspaces only. Remote task execution is not enabled."; cx.notify(); return; }
    const version = this.selectionVersion;
    this.act(cx, async () => {
      const task = await this.call("create", ["--json", JSON.stringify({ repo: this.folder.value(), title: this.title.value(),
        task: this.task.value(), lane: this.lane, readonly: this.readonly, ui: this.ui })]);
      if (version === this.selectionVersion) {
        if (this.autoApprove()) this.select(await this.call("start", [task.id, "--approved"]));
        else this.select(task, true);
      }
    });
  }

  execute(cx, plan = false) {
    const task = this.selected;
    const automatic = this.autoApprove();
    if (!task || (!automatic && !this.reviewed(task)) || this.busy) return;
    this.act(cx, async () => {
      const approvePlan = plan || (automatic && task.state === "awaiting_plan_approval");
      this.applyStatus(await this.call(approvePlan ? "approve-plan" : "start", [task.id, "--approved"]));
      this.preview = false;
      this.previewTask = null;
    });
  }

  openSession(cx) {
    const task = this.selected;
    const sid = task?.runtime.active_session ?? task?.runtime.sessions?.at(-1)?.id;
    if (!sid) return;
    this.act(cx, async () => {
      const agents = await knownAgents({ on: null });
      const agent = agents.find(a => a.installed && a.key === "opencode");
      if (!agent) throw new Error("Herdr could not find OpenCode; no tab was created.");
      run("tab.new", { name: task.id, folder: task.runtime.workspace ?? task.payload.repo,
        argv: [...agent.run, "--session", sid], focus: true });
    });
  }

  label(text) { return div().text_size(10).text_color(theme().muted).child(text); }
  field(state, height) {
    const t = theme();
    return Textarea.new(state).w_full().h(height).p(8).rounded(6).border_1().border_color(t.input).bg(t.background).text_size(12).text_color(t.foreground);
  }

  draft(cx) {
    const t = theme();
    const choice = (id, text, active, action) => button(id, (active ? "✓ " : "") + text, action, active, this.busy);
    return v_flex().gap(8)
      .child(this.label("LOCAL WORKSPACE · writes require Git, a clean checkout and .opencode/agentic.json"))
      .child(this.field(this.folder, 34))
      .child(this.label("TASK TITLE"))
      .child(this.field(this.title, 34))
      .child(this.label("OBJECTIVE / ACCEPTANCE CRITERIA / EXCLUSIONS"))
      .child(this.field(this.task, 105))
      .child(h_flex().gap(8).children(["small", "normal", "high"].map(lane => choice(`lane-${lane}`, lane, this.lane === lane,
        (_e, cx) => { this.lane = lane; cx.notify(); }))))
      .child(h_flex().gap(8)
        .child(choice("task-readonly", "Read-only report", this.readonly, (_e, cx) => { this.readonly = !this.readonly; cx.notify(); }))
        .child(choice("task-ui", "UI / screenshot required", this.ui, (_e, cx) => { this.ui = !this.ui; cx.notify(); })))
      .child(div().text_size(11).text_color(t.dim).child("Queueing does not run work. Next: review frozen checks, scope and budgets. High-risk implementation waits for separate plan approval."))
      .child(button("task-preview", this.busy ? "Preparing…" : "Review task contract", (_e, cx) => this.queue(cx), true, this.busy || this.remote));
  }

  details(cx) {
    const item = this.selected, t = theme(), p = item.payload, r = item.runtime;
    return v_flex().gap(8)
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().font_semibold().child(p.title))
        .child(button("task-back", "New task", (_e, cx) => { this.select(null); cx.notify(); })))
      .child(this.label(`${item.id} · ${item.state.toUpperCase()} · ${p.readonly ? "read-only" : p.lane + " lane / isolated worktree"}`))
      .child(div().text_size(12).child(p.task))
      .child(this.label("FROZEN WORKSPACE / BUDGET"))
      .child(div().text_size(11).child(`${p.repo}\n${p.max_minutes} active minutes (approval wait excluded) · observed cost limit $${p.max_cost_usd} (provider metering / in-flight limits apply) · ${p.max_repairs} repair rounds · ${p.readonly ? "read-only report" : p.ui ? "PNG evidence required" : "behavior verification required"}`))
      .child(this.label("APPROVED CHECK COMMANDS · repository scripts execute with your user account"))
      .child(div().text_size(11).child(p.readonly ? "None — investigation only; no implementation/test pass claimed." : p.profile.checks.map(c => `${c.name}: ${JSON.stringify(c.argv)}`).join("\n")))
      .when(Boolean(r.blocker), el => el.child(div().text_size(12).text_color(t.blocked).child(r.blocker)))
      .when(Boolean(item.unresolved_session), el => el.child(div().text_size(12).text_color(t.blocked).child(`Session termination is uncertain: ${item.unresolved_session}. Capacity remains reserved; inspect and explicitly recover. Work was not replayed.`)))
      .when(Boolean(r.workspace), el => el.child(this.label("WORKSPACE / EVIDENCE")).child(div().text_size(11).child(`${r.workspace}\n${r.evidence_directory ?? ""}`)))
      .when(Boolean(r.sessions?.length), el => el.child(div().text_size(10).text_color(t.muted).child(r.sessions.map(s => `${s.stage}: ${s.id}`).join("\n"))))
      .when(Boolean(r.sessions?.length), el => el.child(button("task-open-session", "Open session / handle approvals", (_e, cx) => this.openSession(cx), false, this.busy)))
      .when(Boolean(r.checks?.length), el => el.child(div().text_size(11).child(r.checks.map(c => `${c.exit_code === 0 ? "PASS" : "FAIL"} ${c.name} → ${c.log}`).join("\n"))))
      .when(Boolean(r.completion_kind), el => el.child(div().text_size(12).child(r.completion_kind)))
      .when(item.evidence_current === false, el => el.child(div().text_size(12).text_color(t.blocked).child("Workspace changed after verification. Previous evidence is stale; create a new task to reverify.")))
      .when(Boolean(r.verified_hash), el => el.child(this.label(`VERIFIED DIFF SHA256 ${r.verified_hash}`)))
      .when(Boolean(r.plan), el => el.child(this.label("REVIEWED PLAN · read before approval")).child(div().text_size(11).child(r.plan)))
      .when(Boolean(r.report), el => el.child(this.label("INVESTIGATION REPORT")).child(div().text_size(12).child(r.report)))
       .when(item.state === "queued", el => el.child(div().text_size(11).text_color(t.muted).child(this.autoApprove() ? "Global auto-approval is ON. The frozen contract will run without another review." : "Approve this exact contract to start. No commits, pushes, deployments or remote migrations."))
         .child(button("task-run", this.autoApprove() || this.reviewed(item) ? "Approve & run task" : "Review & run", (_e, cx) => {
           if (!this.autoApprove() && !this.reviewed(item)) { this.preview = true; this.previewTask = item.id; cx.notify(); } else this.execute(cx);
         }, true, this.busy)))
      .when(item.state === "awaiting_plan_approval", el => el.child(button("task-approve-plan", this.reviewed(item) ? "Approve reviewed plan & implement" : "Review plan for approval", (_e, cx) => {
        if (!this.reviewed(item)) { this.preview = true; this.previewTask = item.id; cx.notify(); } else this.execute(cx, true);
      }, true, this.busy)))
      .when(!["ready", "cancelled", "failed", "paused"].includes(item.state), el => el.child(h_flex().gap(8)
        .child(button("task-pause", "Pause (no auto-resume)", (_e, cx) => this.act(cx, async () => { this.applyStatus(await this.call("pause", [item.id])); }), false, this.busy))
        .child(button("task-cancel", "Cancel · keep files", (_e, cx) => this.act(cx, async () => { this.applyStatus(await this.call("cancel", [item.id])); }), false, this.busy))))
      .child(button("task-copy-evidence", "Copy task / evidence paths", (_e, cx) => { cx.write_to_clipboard(`${item.id}\n${r.workspace ?? p.repo}\n${r.evidence_directory ?? "Not started"}`); }));
  }

  render(cx) {
    const t = theme();
    return v_flex().id("agentic-task-panel").track_focus(this.handle).size_full().p(20).gap(12).bg(t.popover).text_color(t.foreground)
      .child(h_flex().items_center().gap(10)
        .child(div().flex_1().text_size(18).font_semibold().child("Agentic tasks"))
        .child(this.label("SUPERVISED · UNATTENDED OFF"))
        .child(button("tasks-refresh", "Refresh", (_e, cx) => this.refresh(cx), false, this.loading))
        .child(button("tasks-close", "Close", () => closeOverlay(props().overlay))))
      .when(Boolean(this.error), el => el.child(div().text_size(12).text_color(t.blocked).child(this.error)))
      .when(this.remote, el => el.child(div().text_size(12).text_color(t.blocked).child("Remote space selected. This task runner is local-only; choose a local space.")))
      .child(h_flex().flex_1().min_h(0).gap(20)
        .child(v_flex().w(230).gap(6).overflow_y_scrollbar()
          .child(this.label("DURABLE QUEUE · idle is not a pass"))
          .when(!this.items.length, el => el.child(div().text_size(12).text_color(t.dim).child(this.loading ? "Reading tasks…" : "No tasks yet. Start with a small read-only investigation.")))
          .children(this.items.map(item => div().id(`task-${item.id}`).p(8).rounded(6).bg(this.selected?.id === item.id ? t.raised : t.popover)
             .cursor_pointer().hover(s => s.bg(t.hover)).on_click((_e, cx) => { this.select(item); this.refresh(cx); cx.notify(); })
            .child(v_flex().gap(4).child(div().text_size(12).truncate().child(item.payload.title))
              .child(div().text_size(10).text_color(["blocked", "awaiting_plan_approval"].includes(item.state) ? t.blocked : t.muted).child(item.state.toUpperCase()))))))
        .child(v_flex().flex_1().min_w(0).gap(10).overflow_y_scrollbar().child(this.selected ? this.details(cx) : this.draft(cx))));
  }
}
