import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, panes, focused, exec, theme } from "herdr";

function location() {
  const space = spaces().find(s => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on };
}
const contextKey = () => JSON.stringify(location());

export default class PullRequests extends View {
  init(_props, cx) {
    this.items = [];
    this.loading = false;
    this.refresh(cx);
    cx.timer.every(60000, cx => this.refresh(cx));
  }

  refresh(cx) {
    if (this.loading) return;
    const context = contextKey(), { cwd, on } = location();
    if (context !== this.context) {
      this.context = context;
      this.items = []; this.repo = null; this.error = null; this.updated = null;
    }
    if (!cwd) return;
    this.loading = true;
    cx.spawn(async cx => {
      try {
        const git = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on });
        if (contextKey() !== context) return;
        if (git.code !== 0) {
          this.error = "Open a GitHub repository in this space to see its pull requests.";
          return;
        }
        const options = { cwd: git.stdout.trim(), on };
        const repo = await exec("gh", ["repo", "view", "--json", "nameWithOwner"], options);
        if (repo.code !== 0) throw new Error(repo.stderr.trim() || "Cannot identify this GitHub repository.");
        const result = await exec("gh", ["pr", "list", "--state", "open", "--limit", "100", "--json", "number,title,url,author,headRefName,isDraft,reviewDecision"], options);
        if (result.code !== 0) throw new Error(result.stderr.trim() || "Cannot load pull requests.");
        if (contextKey() !== context) return;
        this.repo = JSON.parse(repo.stdout).nameWithOwner;
        this.items = JSON.parse(result.stdout);
        this.error = null;
        this.updated = new Date().toLocaleTimeString();
      } catch (e) {
        if (contextKey() === context) this.error = `Could not load PRs. Check that gh is installed and authenticated on this machine.\n${String(e)}`;
      } finally {
        this.loading = false;
        cx.notify();
      }
    });
    cx.notify();
  }

  open(url, cx) {
    // PR links come from gh; only allow GitHub-style HTTPS links, never shell text.
    if (!/^https:\/\//.test(url)) return;
    cx.spawn(async cx => {
      try {
        const result = await exec("open", [url]);
        if (result.code !== 0) throw new Error(result.stderr || "Browser could not be opened.");
      } catch (e) { this.error = String(e); cx.notify(); }
    });
  }

  render(cx) {
    if (contextKey() !== this.context) this.refresh(cx);
    const t = theme();
    const status = pr => pr.isDraft ? ["Draft", t.dim] : pr.reviewDecision === "APPROVED" ? ["Approved", t.ansi2] : pr.reviewDecision === "CHANGES_REQUESTED" ? ["Changes requested", t.blocked] : ["Open", t.ansi2];
    return v_flex().id("pr-list").size_full().min_h(0).rounded(10).overflow_hidden()
      .bg(t.background).border_1().border_color(t.border).text_color(t.foreground).text_size(13)
      .child(h_flex().h(42).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().font_semibold().child("Pull requests"))
        .child(div().px(5).py(1).rounded(4).border_1().border_color(t.border).text_size(10).text_color(t.muted).child(String(this.items.length)))
        .child(div().flex_1())
        .child(div().id("pr-refresh").px(6).py(4).rounded(6).text_size(11).text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => this.refresh(cx)).child(this.loading ? "Loading…" : "Refresh")))
      .when(Boolean(this.repo), el => el.child(div().px(14).py(8).text_size(11).text_color(t.muted).truncate().child(this.repo)))
      .child(v_flex().id("pr-scroll").flex_1().min_h(0).overflow_y_scrollbar().p(6).gap(4)
        .when(Boolean(this.error), el => el.child(div().p(8).text_size(12).text_color(t.blocked).child(this.error)))
        .when(!this.error && !this.items.length, el => el.child(div().p(8).text_color(t.dim).child(this.loading ? "Loading pull requests…" : this.repo ? "No open pull requests" : "No repository selected")))
        .children(this.items.map(pr => {
          const [label, color] = status(pr);
          return v_flex().id(`pr-${pr.number}`).flex_none().p(8).gap(5).rounded(7).cursor_pointer().hover(s => s.bg(t.hover))
            .on_click((_e, cx) => this.open(pr.url, cx))
            .child(h_flex().gap(7).items_center()
              .child(svg("mods/pr-list/pr.svg").size(14).flex_none().text_color(color))
              .child(div().text_size(11).text_color(t.muted).child(`#${pr.number}`))
              .child(div().text_size(10).text_color(color).child(label)))
            .child(div().font_semibold().child(pr.title))
            .child(div().text_size(11).text_color(t.dim).truncate().child(`${pr.author?.login ?? "unknown"} · ${pr.headRefName}`));
        })))
      .child(div().flex_none().px(14).py(8).border_t(1).border_color(t.border).text_size(10).text_color(t.dim)
        .child(this.updated ? `${this.items.length === 100 ? "First 100 open PRs · " : ""}Updated ${this.updated} · Click a PR to open` : "Refreshes every minute · Click a PR to open"));
  }
}
