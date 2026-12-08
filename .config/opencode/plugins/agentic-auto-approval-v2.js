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
    }),
});
