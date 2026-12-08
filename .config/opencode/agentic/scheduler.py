#!/usr/bin/env python3
"""Proposal-only scheduler. Never starts agents, grants approvals or spends tokens."""
import argparse
import datetime
import json
from pathlib import Path
import sys

import runner


def tick(now=None):
    now = now or datetime.datetime.now(datetime.timezone.utc)
    schedules = json.loads((Path(__file__).parent / "schedules.json").read_text())["schedules"]
    results = []
    for schedule in schedules:
        if not schedule.get("enabled"):
            continue
        hours = schedule.get("every_hours", 24)
        if not isinstance(hours, int) or not 1 <= hours <= 168:
            raise ValueError("every_hours must be 1..168")
        bucket = int(now.timestamp()) // (hours * 3600)
        result = runner.create({"repo": schedule["repo"], "title": schedule["title"],
                                "task": schedule["task"], "readonly": True, "lane": "normal"},
                               key=f"schedule:{schedule['id']}:{bucket}")
        results.append(result)
    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["tick", "propose"])
    parser.add_argument("--event-id", help="Stable external event ID (issue/CI run), used for deduplication")
    parser.add_argument("--repo")
    parser.add_argument("--title")
    parser.add_argument("--task")
    args = parser.parse_args()
    try:
        if args.command == "tick":
            value = tick()
        else:
            if not all([args.event_id, args.repo, args.title, args.task]):
                raise ValueError("propose requires event-id, repo, title and task")
            value = runner.create({"repo": args.repo, "title": args.title, "task": args.task,
                                   "readonly": True, "lane": "normal"}, key="external:" + args.event_id)
        print(json.dumps({"ok": True, "data": value}))
    except Exception as error:
        print(json.dumps({"ok": False, "error": str(error)}))
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
