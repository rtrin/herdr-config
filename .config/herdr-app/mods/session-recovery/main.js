import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { terminals, spaces, panes, focused, theme, props, checking, appHome,
  readTextFile, writeTextFile, shared, setShared, openOverlay, closeOverlay, run } from "herdr";
import { snapshot, merge, decode, resumeAction, liveSession } from "./model.js";

const STATE = "session-recovery.saved";

export default class SessionRecovery extends View {
  init(_props, cx) {
    this.tracker = props()?.tracker === true;
    this.saved = { version: 1, entries: [], lastViewed: null };
    this.path = `${appHome()}/data/session-recovery.json`;
    if (checking()) return;
    cx.spawn(async cx => {
      try {
        this.raw = await readTextFile(this.path);
        this.saved = decode(this.raw);
        this.ready = true;
      } catch (e) { this.error = String(e); }
      cx.notify();
    });
  }

  track(cx) {
    if (!this.ready || checking()) return;
    const current = snapshot(terminals(), spaces(), panes(), focused());
    const fingerprint = JSON.stringify(current);
    if (fingerprint === this.fingerprint) return;
    this.fingerprint = fingerprint;
    this.pending = current;
    if (this.writing) return;
    this.writing = true;
    cx.spawn(async cx => {
      try {
        while (this.pending) {
          const current = this.pending;
          this.pending = null;
          // Read before each atomic compare-and-write; never overwrite another writer.
          const raw = await readTextFile(this.path);
          const next = merge(decode(raw), current, Date.now());
          const text = JSON.stringify(next, null, 2) + "\n";
          if (text !== raw) await writeTextFile(this.path, text, raw);
          this.saved = next;
          setShared(STATE, next);
          this.error = null;
        }
      } catch (e) { this.error = `Recovery checkpoint failed: ${String(e)}`; }
      finally { this.writing = false; cx.notify(); }
    });
  }

  open(entry) {
    // Focus a still-running instance only when its native records identify this ID.
    const live = liveSession(entry, terminals());
    if (live) {
      closeOverlay(props().overlay);
      run("agent.focus", { terminal: live.address });
      return;
    }
    const [command, args] = resumeAction(entry, spaces());
    closeOverlay(props().overlay);
    run(command, args);
  }

  render(cx) {
    const t = theme();
    if (this.tracker) {
      this.track(cx);
      return div().id("recover-sessions").px(14).py(7).text_size(12)
        .text_color(this.error ? t.blocked : t.muted).cursor_pointer()
        .hover(s => s.bg(t.hover).text_color(t.foreground))
        .on_click(() => openOverlay({ mod: "session-recovery", kind: "dialog", width: 760, height: 480 }))
        .child(this.error ? "Session recovery — save failed" : "Recover sessions");
    }
    const saved = shared(STATE) ?? this.saved;
    const entries = [...saved.entries].sort((a, b) =>
      Number(b.key === saved.lastViewed) - Number(a.key === saved.lastViewed) || b.savedAt - a.savedAt);
    return v_flex().id("session-recovery").size_full().p(18).gap(10)
      .bg(t.popover).text_color(t.foreground).text_size(13)
      .child(div().font_semibold().text_size(16).child("Recover OpenCode sessions"))
      .child(div().text_color(t.muted).child("Saved conversation IDs — retained after shutdown. Open focuses a live pane or resumes in a new tab."))
      .when(Boolean(this.error), el => el.child(div().text_color(t.blocked).child(this.error)))
      .child(v_flex().id("recovery-list").flex_1().min_h(0).gap(8).overflow_y_scrollbar()
        .when(!entries.length, el => el.child(div().text_color(t.dim).child(this.ready ? "No OpenCode sessions recorded yet. The sidebar recorder captures native session reports while Herdr is open." : "Loading saved sessions…")))
        .children(entries.map(entry => v_flex().id(`recovery-${entry.key}`).p(10).gap(4).rounded(7)
          .border_1().border_color(t.border)
          .child(h_flex().gap(10).items_center()
            .child(div().flex_1().truncate().font_semibold().child(`${entry.key === saved.lastViewed ? "Last viewed · " : ""}${entry.title}`))
            .child(div().id(`resume-${entry.key}`).px(10).py(4).rounded(5).bg(t.selected).cursor_pointer()
              .hover(s => s.bg(t.hover)).on_click(() => this.open(entry)).child("Open")))
          .child(div().text_color(t.muted).child(`${entry.spaceName} · tab ${entry.tabIndex}: ${entry.tabName} · ${entry.terminal}`))
          .child(div().text_color(t.dim).text_size(11).child(entry.folder))
          .child(div().text_color(t.dim).text_size(11).child(entry.sessionID)))))
      .child(div().text_size(11).text_color(t.dim).child("No prompts are submitted automatically. Session history must still exist in OpenCode. Esc closes."));
  }
}
