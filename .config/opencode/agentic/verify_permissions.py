#!/usr/bin/env python3
"""Read-only verification of live agent rule order; never executes checked actions."""
import csv
import fnmatch
import json
from pathlib import Path

import runner


def rules(value):
    if isinstance(value, list):
        return value
    lines = value.splitlines()
    columns = [s.split(":")[0] for s in lines[0].split("{", 1)[1].split("}", 1)[0].split(",")]
    return [dict(zip(columns, row)) for row in csv.reader(lines[1:])]


def effect(agent, action, resource):
    matches = [rule for rule in rules(agent["permissions"]) if fnmatch.fnmatchcase(action, rule["action"]) and fnmatch.fnmatchcase(resource, rule["resource"])]
    return matches[-1]["effect"] if matches else "ask"


def main():
    agents = {a["id"]: a for a in runner.api("get", "/api/agent")}
    checks = []
    for role in ["build", "implementer", "quick-implementer"]:
        for action, resource in [("shell", "git push origin main"), ("shell", "docker system prune -a"), ("shell", "vercel --prod"), ("supabase_apply_migration", "*"), ("read", "production.env")]:
            checks.append((role, action, resource, "ask"))
    for role in ["plan", "planner", "code-reviewer", "code-explorer"]:
        for action, resource in [("edit", "src/file.ts"), ("github_create_pull_request", "*"), ("supabase_apply_migration", "*"), ("serena_create_text_file", "*"), ("shell", "python3 -c print(1)")]:
            checks.append((role, action, resource, "deny"))
    checks.append(("commit-pusher", "shell", "git push origin main", "ask"))
    checks.append(("commit-pusher", "shell", "docker system prune -a", "deny"))
    results = []
    for role, action, resource, expected in checks:
        actual = effect(agents[role], action, resource)
        if actual != expected:
            raise AssertionError(f"{role}: {action}:{resource}: {actual}, expected {expected}")
        results.append({"role": role, "action": action, "resource": resource, "effect": actual})
    config = json.loads((Path.home() / ".config/opencode/opencode.jsonc").read_text())
    assert not any(p["action"] == "*" and p["effect"] == "allow" for p in config["permissions"])
    assert any(p["resource"] == "shell:git reset --hard *" and p["effect"] == "deny" for p in config["policies"])
    print(json.dumps({"ok": True, "checks": len(results), "note": "Live registry rule-order analysis; no checked operations executed", "results": results}, indent=2))


if __name__ == "__main__":
    main()
