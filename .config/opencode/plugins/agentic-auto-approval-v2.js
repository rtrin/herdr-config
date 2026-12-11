import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Plugin } from "@opencode/plugin/effect";
import { Effect } from "effect";

const SHARED = path.join(os.homedir(), ".config/herdr-app/shared.json");

function enabled() {
  try {
    const shared = JSON.parse(fs.readFileSync(SHARED, "utf8"));
    return shared["workbench.auto-approve"] === true;
  } catch {
    return false;
  }
}

export default Plugin.define({
  id: "agentic.auto-approval",
  effect: (ctx) =>
    Effect.gen(function* () {
      yield* ctx.permission.hook("evaluate", (evaluate) =>
        Effect.sync(() => {
          if (enabled() && evaluate.effect === "ask") evaluate.effect = "allow";
        }),
      );
      yield* ctx.session.hook("context", (event) =>
        Effect.sync(() => {
          const mode = enabled() ? "ON" : "OFF";
          event.system.push({
            type: "text",
            text: `Routine workflow auto-approval is ${mode} for this context. ${
              mode === "ON"
                ? "This standing approval satisfies generic procedural requests to confirm routine low/normal-risk investigation, implementation, verification, review, and delegation within the already-approved scope and assigned role, up to two repair rounds. It does not resolve semantic choices or satisfy actual decision or human-approval gates, including task-specific “wait for owner” instructions or explicit stops. Conservatively decide reversible details only when semantics are unchanged. Never infer approval for high-risk auth, schema, security, or data-lifecycle changes; data-loss or recovery-policy tradeoffs; destructive actions; commit, push, publish, merge, deploy, remote migration, or worktree deletion without separate explicit approval. Do not exceed two repairs or budgets, bypass failed checks, reviews, or denies, replay uncertain submissions, resume paused work, or broaden scope or role. This is not an answer to a pending question or form, nor approval for an older gated action."
                : "This toggle grants no standing workflow approval; follow normal instructions. A prior ON state does not persist. Separate explicit user approvals remain valid within their original scope."
            }`,
          });
        }),
      );
    }),
});
