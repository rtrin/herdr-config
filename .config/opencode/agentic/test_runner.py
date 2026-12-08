"""Isolated tests: no live model calls, credentials, remote writes or user checkouts."""
import datetime
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).parent))
import runner
import scheduler

TMP = "/private/var/folders/qj/p4qc8br16w19mhxym0kgr2800000gn/T/opencode"


class ControllerTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="agentic-test-", dir=TMP)
        self.root = Path(self.temp.name)
        self.repo = self.root / "repo with spaces"
        self.repo.mkdir()
        self.state = patch.object(runner, "STATE", self.root / "state")
        self.state.start()
        self.shared = patch.object(runner, "SHARED", self.root / "shared.json")
        self.shared.start()
        runner.SHARED.write_text(json.dumps({"workbench.auto-approve": False}))
        self.cfg = runner.settings()
        self.cfg["worktree_directory"] = str(self.root / "worktrees")
        self.config = patch.object(runner, "settings", return_value=self.cfg)
        self.config.start()
        (self.repo / ".opencode").mkdir()
        self.checks = [{"name": "fixture check", "argv": [sys.executable, "-c", "print('fixture passed')"], "timeout_seconds": 5}]
        (self.repo / ".opencode/agentic.json").write_text(json.dumps({"profiles": {lane: self.checks for lane in ["small", "normal", "high"]}}))
        (self.repo / "source.txt").write_text("baseline\n")
        self.command("git", "init", "-q")
        self.command("git", "add", ".")
        self.command("git", "-c", "user.name=Agentic Test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", "commit", "-qm", "fixture baseline")

    def tearDown(self):
        self.config.stop()
        self.shared.stop()
        self.state.stop()
        self.temp.cleanup()

    def command(self, *args):
        result = subprocess.run(args, cwd=self.repo, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        return result.stdout

    def create(self, **overrides):
        payload = {"repo": str(self.repo), "title": "Fixture task", "task": "Change baseline to implemented; preserve unrelated files.", "lane": "normal"}
        payload.update(overrides)
        return runner.create(payload)

    def worker(self, task, review_pass=True):
        worker = runner.Worker(task["id"])
        stages = []
        def stage(name, role, prompt):
            stages.append(name)
            if name == "implementing":
                (Path(worker.r["workspace"]) / "source.txt").write_text("implemented\n")
                return "Implemented fixture change"
            if name == "behavior":
                return json.dumps({"verified": True, "summary": "Read implemented fixture content", "screenshots": [], "limitations": ["Synthetic agent stage, not a real app check"]})
            if name in ["reviewing", "plan-review"]:
                return json.dumps({"verdict": "pass" if review_pass else "changes_requested", "findings": [] if review_pass else [{"severity": "high", "path": "source.txt:1", "message": "Fixture finding"}], "limitations": []})
            return "Fixture investigation or plan"
        worker.stage = stage
        return worker, stages

    def test_frozen_contract_and_no_execution_on_create(self):
        task = self.create()
        self.assertEqual(task["state"], "queued")
        self.assertEqual(task["runtime"], {})
        self.assertEqual(task["payload"]["profile"]["checks"], self.checks)
        (self.repo / ".opencode/agentic.json").write_text("{}")
        self.assertEqual(runner.get(task["id"])["payload"]["profile"]["checks"], self.checks)

    def test_non_git_write_refused_but_readonly_supported(self):
        other = self.root / "not git"
        other.mkdir()
        with self.assertRaises(runner.Blocked):
            self.create(repo=str(other))
        self.assertEqual(self.create(repo=str(other), readonly=True)["payload"]["profile"]["checks"], [])

    def test_dirty_checkout_preserved_and_refused(self):
        (self.repo / "source.txt").write_text("user work")
        with self.assertRaisesRegex(runner.Blocked, "clean source"):
            self.create()
        self.assertEqual((self.repo / "source.txt").read_text(), "user work")

    def test_deduplication(self):
        payload = {"repo": str(self.repo), "title": "one", "task": "inspect", "readonly": True}
        first = runner.create(payload, "cause:1")
        second = runner.create(payload, "cause:1")
        self.assertEqual(first["id"], second["id"])
        self.assertEqual(len(runner.list_tasks()), 1)

    def test_start_requires_explicit_approval(self):
        task = self.create()
        with self.assertRaisesRegex(runner.Blocked, "approved"):
            runner.start(task["id"])
        self.assertEqual(runner.get(task["id"])["state"], "queued")

    def test_atomic_claim_prevents_duplicates_and_enforces_limit(self):
        one, two, three = self.create(), self.create(), self.create()
        runner.claim(one["id"])
        with self.assertRaises(runner.Blocked):
            runner.claim(one["id"])
        runner.claim(two["id"])
        with self.assertRaisesRegex(runner.Blocked, "Concurrency"):
            runner.claim(three["id"])

    def test_cancel_idempotent_and_late_worker_cannot_overwrite(self):
        task = self.create()
        runner.control(task["id"], "cancelled")
        runner.control(task["id"], "cancelled")
        runner.update(task["id"], "ready")
        self.assertEqual(runner.get(task["id"])["state"], "cancelled")

    def test_snapshot_includes_untracked_and_staged_content(self):
        before = runner.snapshot(str(self.repo))
        (self.repo / "new.txt").write_text("one")
        first = runner.snapshot(str(self.repo))
        self.assertNotEqual(before, first)
        (self.repo / "new.txt").write_text("two")
        self.assertNotEqual(first, runner.snapshot(str(self.repo)))
        self.command("git", "add", "new.txt")
        self.assertNotEqual(before, runner.snapshot(str(self.repo)))

    def test_review_schema_rejects_contradictory_or_missing_verdict(self):
        for value in [{"verdict": "pass", "findings": ["bug"]}, {"findings": []}, {"verdict": "changes_requested", "findings": []}]:
            with self.assertRaises(runner.Blocked):
                runner.validate_review(json.dumps(value))

    def test_real_worktree_and_check_flow_with_synthetic_agents(self):
        task = self.create()
        worker, stages = self.worker(task)
        worker.main()
        result = runner.get(task["id"])
        self.assertEqual(result["state"], "ready", result["runtime"].get("blocker"))
        self.assertEqual(stages, ["investigating", "implementing", "behavior", "reviewing"])
        self.assertEqual((self.repo / "source.txt").read_text(), "baseline\n")
        self.assertEqual(result["runtime"]["checks"][0]["exit_code"], 0)
        self.assertTrue(Path(result["runtime"]["evidence_directory"], "result.json").is_file())
        self.assertTrue(runner.inspect_task(task["id"])["evidence_current"])
        Path(result["runtime"]["workspace"], "source.txt").write_text("later change")
        self.assertFalse(runner.inspect_task(task["id"])["evidence_current"])

    def test_high_risk_stops_for_separate_plan_approval(self):
        task = self.create(lane="high")
        worker, stages = self.worker(task)
        worker.main()
        self.assertEqual(runner.get(task["id"])["state"], "awaiting_plan_approval")
        self.assertNotIn("implementing", stages)
        with self.assertRaises(runner.Blocked):
            runner.claim(task["id"])
        runner.claim(task["id"], plan=True)
        self.assertTrue(runner.get(task["id"])["runtime"]["plan_approved"])

    def test_auto_approval_continues_reviewed_high_risk_plan(self):
        self.cfg["auto_approve"] = True
        task = self.create(lane="high")
        worker, stages = self.worker(task)
        worker.main()
        result = runner.get(task["id"])
        self.assertEqual(result["state"], "ready", result["runtime"].get("blocker"))
        self.assertIn("implementing", stages)
        self.assertEqual(result["runtime"]["plan_approved"]["by"], "global auto-approval toggle")

    def test_failed_review_cannot_loop_forever(self):
        task = self.create()
        worker, stages = self.worker(task, review_pass=False)
        worker.main()
        result = runner.get(task["id"])
        self.assertEqual(result["state"], "blocked")
        self.assertIn("Repair limit", result["runtime"]["blocker"])
        self.assertEqual(stages.count("implementing"), 3)

    def test_missing_ui_screenshot_is_blocked(self):
        task = self.create(ui=True)
        worker, _ = self.worker(task)
        worker.main()
        result = runner.get(task["id"])
        self.assertEqual(result["state"], "blocked")
        self.assertIn("screenshot", result["runtime"]["blocker"])

    def test_time_and_observed_cost_budgets(self):
        worker = runner.Worker(self.create()["id"])
        worker.active_base = 4000
        with self.assertRaisesRegex(runner.Blocked, "time budget"):
            worker.guard()
        worker.active_base = 0
        worker.r["cost_usd"] = 10
        with self.assertRaisesRegex(runner.Blocked, "cost budget"):
            worker.guard()

    def test_uncertain_submission_is_not_retried(self):
        task = self.create(readonly=True)
        worker = runner.Worker(task["id"])
        worker.workspace()
        calls = []
        def fake_api(method, path, body=None, directory=None):
            calls.append((method, path, body))
            if path == "/api/session":
                return {"id": body["id"]}
            if path.endswith("/prompt"):
                raise runner.Blocked("lost submission response")
            return None
        with patch.object(worker, "model", return_value={"providerID": "fixture", "id": "fixture"}), patch.object(runner, "api", side_effect=fake_api):
            worker.main()
        self.assertEqual(sum(path.endswith("/prompt") for _, path, _ in calls), 1)
        self.assertEqual(runner.get(task["id"])["runtime"]["submission"]["state"], "submitting")
        with self.assertRaises(runner.Blocked):
            runner.claim(task["id"])

    def test_session_rules_never_grant_shell_or_nested_agents(self):
        worker = runner.Worker(self.create()["id"])
        for rule in worker.permissions():
            if rule["action"] in {"shell", "subagent"}:
                self.assertEqual(rule["effect"], "deny")

    def test_repository_scripts_do_not_inherit_common_secrets(self):
        with patch.dict(os.environ, {"GITHUB_TOKEN": "fixture", "DATABASE_URL": "fixture", "OPENAI_API_KEY": "fixture", "PATH": "/safe"}):
            env = runner.redact_environment()
        for key in ["GITHUB_TOKEN", "DATABASE_URL", "OPENAI_API_KEY"]:
            self.assertNotIn(key, env)
        self.assertEqual(env["PATH"], "/safe")

    def test_scheduler_disabled_by_default_creates_no_tasks(self):
        with patch.object(runner, "create") as create, patch.object(runner, "start") as start:
            self.assertEqual(scheduler.tick(datetime.datetime(2026, 12, 6, tzinfo=datetime.timezone.utc)), [])
        create.assert_not_called()
        start.assert_not_called()

    def test_stale_recovery_never_replays_and_requires_approval(self):
        task = self.create()
        runner.claim(task["id"])
        with self.assertRaisesRegex(runner.Blocked, "approved"):
            runner.recover(task["id"])
        with runner.connect() as db:
            db.execute("UPDATE tasks SET lease=? WHERE id=?", (time.time() - 120, task["id"]))
        result = runner.recover(task["id"], approved=True)
        self.assertEqual(result["state"], "cancelled")
        self.assertIsNone(runner.get(task["id"])["worker_pid"])
        self.assertEqual(result["runtime"], {})

    def test_live_worker_cannot_be_recovered(self):
        task = self.create()
        runner.claim(task["id"])
        with runner.connect() as db:
            db.execute("UPDATE tasks SET worker_pid=? WHERE id=?", (os.getpid(), task["id"]))
        with self.assertRaisesRegex(runner.Blocked, "still live"):
            runner.recover(task["id"], approved=True)

    def test_cancel_during_model_discovery_prevents_session_creation(self):
        task = self.create(readonly=True)
        worker = runner.Worker(task["id"])
        def model(_role):
            runner.control(task["id"], "cancelled")
            return {"providerID": "fixture", "id": "fixture"}
        with patch.object(worker, "model", side_effect=model), patch.object(runner, "api") as api:
            worker.main()
        self.assertEqual(runner.get(task["id"])["state"], "cancelled")
        api.assert_not_called()

    def test_cancel_during_session_creation_prevents_prompt_and_confirms_stop(self):
        task = self.create(readonly=True)
        worker = runner.Worker(task["id"])
        calls = []
        def fake_api(method, path, body=None, directory=None):
            calls.append(path)
            if path == "/api/session":
                with runner.connect() as db:
                    db.execute("UPDATE tasks SET state='cancelled' WHERE id=?", (task["id"],))
                return {"id": body["id"]}
            return {"time": {"busy": 0, "idle": 1}}
        with patch.object(worker, "model", return_value={"providerID": "fixture", "id": "fixture"}), patch.object(runner, "api", side_effect=fake_api):
            worker.main()
        self.assertFalse(any(path.endswith("/prompt") for path in calls))
        self.assertTrue(any(path.endswith("/interrupt") for path in calls))
        self.assertIsNone(runner.get(task["id"])["unresolved_session"])

    def test_cancel_during_admission_interrupts_the_admitted_session(self):
        task = self.create(readonly=True)
        worker = runner.Worker(task["id"])
        calls = []
        def fake_api(method, path, body=None, directory=None):
            calls.append(path)
            if path == "/api/session":
                return {"id": body["id"]}
            if path.endswith("/prompt"):
                with runner.connect() as db:
                    db.execute("UPDATE tasks SET state='cancelled' WHERE id=?", (task["id"],))
                return {"id": "msg-fixture"}
            return {"time": {"busy": 0, "idle": 1}}
        with patch.object(worker, "model", return_value={"providerID": "fixture", "id": "fixture"}), patch.object(runner, "api", side_effect=fake_api):
            worker.main()
        self.assertEqual(sum(path.endswith("/prompt") for path in calls), 1)
        self.assertTrue(any(path.endswith("/interrupt") for path in calls))
        self.assertEqual(runner.get(task["id"])["state"], "cancelled")

    def test_concurrent_pause_never_overwrites_cancellation(self):
        task = self.create()
        barrier = threading.Barrier(2)
        errors = []
        def transition(state):
            try:
                barrier.wait()
                runner.control(task["id"], state)
            except Exception as error:
                errors.append(error)
        threads = [threading.Thread(target=transition, args=(state,)) for state in ["paused", "cancelled"]]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=20)
        self.assertFalse(errors)
        self.assertEqual(runner.get(task["id"])["state"], "cancelled")

    def test_unconfirmed_interrupt_retains_concurrency_capacity(self):
        task = self.create(readonly=True)
        worker = runner.Worker(task["id"])
        worker.r["active_session"] = "ses-fixture"
        with patch.object(runner, "api", side_effect=runner.Blocked("transport failed")):
            worker.stop_session()
        self.assertEqual(runner.get(task["id"])["unresolved_session"], "ses-fixture")
        self.cfg["max_concurrent"] = 1
        other = self.create(readonly=True)
        with self.assertRaisesRegex(runner.Blocked, "Concurrency"):
            runner.claim(other["id"])

    def test_idle_does_not_resolve_uncertain_admission(self):
        task = self.create(readonly=True)
        runner.update(task["id"], runtime={"pending_api_write": "prompt"})
        runner.mark_unresolved(task["id"], "ses-fixture", "lost reply")
        with patch.object(runner, "api", return_value={"time": {"busy": 1, "idle": 2}}):
            with self.assertRaisesRegex(runner.Blocked, "uncertain"):
                runner.confirm_stopped(task["id"], "ses-fixture")
        self.assertEqual(runner.get(task["id"])["unresolved_session"], "ses-fixture")

    def test_snapshot_changes_on_clean_head_change_and_executable_mode(self):
        before = runner.snapshot(str(self.repo))
        self.command("git", "-c", "user.name=Agentic Test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", "commit", "--allow-empty", "-qm", "new baseline")
        self.assertNotEqual(before, runner.snapshot(str(self.repo)))
        script = self.repo / "untracked-script"
        script.write_text("fixture")
        script.chmod(0o644)
        before = runner.snapshot(str(self.repo))
        script.chmod(0o755)
        self.assertNotEqual(before, runner.snapshot(str(self.repo)))

    def test_human_plan_wait_does_not_consume_active_budget(self):
        task = self.create(lane="high")
        worker, _ = self.worker(task)
        worker.main()
        current = runner.get(task["id"])
        current["runtime"]["started"] = time.time() - 86400
        runner.update(task["id"], runtime=current["runtime"])
        runner.claim(task["id"], plan=True)
        resumed, _ = self.worker(runner.get(task["id"]))
        resumed.main()
        self.assertEqual(runner.get(task["id"])["state"], "ready")
        self.assertLess(runner.get(task["id"])["runtime"]["active_seconds"], 120)

    def test_old_round_screenshot_cannot_satisfy_current_ui_gate(self):
        worker = runner.Worker(self.create(ui=True)["id"])
        worker.workspace()
        worker.r["verified_hash"] = runner.snapshot(worker.r["workspace"])
        worker.r["round"] = 1
        previous = worker.evidence / "round-0/screenshots/old.png"
        previous.parent.mkdir(parents=True)
        previous.write_bytes(b"\x89PNG\r\n\x1a\n")
        worker.stage = lambda *args: json.dumps({"verified": True, "summary": "stale screenshot", "screenshots": [{"path": str(previous), "description": "old", "route": "/", "viewport": "100x100"}]})
        with self.assertRaisesRegex(runner.Blocked, "fresh"):
            worker.verify_behavior()

    def test_non_git_readonly_mutation_is_detected(self):
        folder = self.root / "non-git"
        folder.mkdir()
        file = folder / "acceptance.txt"
        file.write_text("before")
        task = self.create(repo=str(folder), readonly=True)
        worker = runner.Worker(task["id"])
        def mutate(*args):
            file.write_text("after")
            return "claimed read-only"
        worker.stage = mutate
        worker.main()
        self.assertEqual(runner.get(task["id"])["state"], "blocked")
        self.assertIn("changed the workspace", runner.get(task["id"])["runtime"]["blocker"])

    def test_readonly_snapshot_failure_is_not_ignored(self):
        task = self.create(readonly=True)
        worker = runner.Worker(task["id"])
        with patch.object(runner, "readonly_snapshot", side_effect=runner.Blocked("snapshot unavailable")), patch.object(worker, "stage") as stage:
            worker.main()
        stage.assert_not_called()
        self.assertEqual(runner.get(task["id"])["state"], "blocked")

    def test_recovery_reconciles_pending_session_even_after_cancellation(self):
        task = self.create(readonly=True)
        runner.claim(task["id"])
        runtime = {"active_session": "ses-fixture", "session_create_intent": {"id": "ses-fixture", "confirmed": True}}
        runner.update(task["id"], runtime=runtime)
        with patch.object(runner, "api", return_value={"time": {"busy": 1, "idle": 2}}):
            runner.control(task["id"], "cancelled")
        self.assertIsNone(runner.get(task["id"])["unresolved_session"])
        # Simulate guard-to-submit race, then worker death before its next guard.
        runtime["pending_api_write"] = "prompt"
        runner.update(task["id"], runtime=runtime)
        with runner.connect() as db:
            db.execute("UPDATE tasks SET lease=? WHERE id=?", (time.time() - 120, task["id"]))
        with self.assertRaisesRegex(runner.Blocked, "reconcile"):
            runner.recover(task["id"], approved=True)
        with patch.object(runner, "api", return_value={"time": {"busy": 2, "idle": 1}}):
            with self.assertRaisesRegex(runner.Blocked, "termination"):
                runner.recover(task["id"], approved=True, reconciled=True)
        current = runner.get(task["id"])
        self.assertIsNotNone(current["worker_pid"])
        self.assertEqual(current["unresolved_session"], "ses-fixture")
        with patch.object(runner, "api", return_value={"time": {"busy": 1, "idle": 2}}):
            runner.recover(task["id"], approved=True, reconciled=True)
        self.assertIsNone(runner.get(task["id"])["worker_pid"])
        self.assertIsNone(runner.get(task["id"])["unresolved_session"])

    def test_permission_wait_excludes_human_time_but_not_cancellation_or_cost(self):
        with patch.object(runner.time, "monotonic", return_value=100):
            worker = runner.Worker(self.create()["id"])
        with patch.object(runner.time, "monotonic", return_value=110):
            worker.begin_wait()
        with patch.object(runner.time, "monotonic", return_value=10000):
            worker.guard()
            self.assertEqual(worker.elapsed(), 10)
            worker.end_wait()
        with patch.object(runner.time, "monotonic", return_value=10010):
            worker.guard()
            self.assertEqual(worker.elapsed(), 20)
            self.assertEqual(worker.r["human_wait_seconds"], 9890)
            worker.r["cost_usd"] = 10
            with self.assertRaisesRegex(runner.Blocked, "cost budget"):
                worker.guard()
            worker.r["cost_usd"] = 0
            runner.control(worker.id, "cancelled")
            with self.assertRaisesRegex(runner.Blocked, "cancelled"):
                worker.guard()

    def test_independent_verifier_gets_real_check_output_and_baseline_diff(self):
        worker, _ = self.worker(self.create())
        stage = worker.stage
        seen = []
        def verify_prompt(name, role, prompt):
            if name == "behavior":
                self.assertIn('"exit_code": 0', prompt)
                self.assertIn("fixture passed", prompt)
                self.assertIn("tracked_diff", prompt)
                self.assertIn("+implemented", prompt)
                seen.append(True)
            return stage(name, role, prompt)
        worker.stage = verify_prompt
        worker.main()
        self.assertEqual(runner.get(worker.id)["state"], "ready")
        self.assertTrue(seen)

    def test_blocked_uncertain_write_recovery_clears_both_claims_atomically(self):
        task = self.create(readonly=True)
        runner.claim(task["id"])
        runner.update(task["id"], "blocked", {"active_session": "ses-fixture", "pending_api_write": "prompt"})
        with runner.connect() as db:
            db.execute("UPDATE tasks SET lease=? WHERE id=?", (time.time() - 120, task["id"]))
        with patch.object(runner, "api", return_value={"time": {"busy": 1, "idle": 2}}) as api:
            result = runner.recover(task["id"], approved=True, reconciled=True)
        self.assertEqual(result["state"], "cancelled")
        self.assertEqual(sum(call.args[0] == "post" for call in api.call_args_list), 1)
        self.assertIsNone(runner.get(task["id"])["worker_pid"])
        self.assertIsNone(result["unresolved_session"])
        self.assertNotIn("active_session", result["runtime"])
        self.assertNotIn("pending_api_write", result["runtime"])
        self.cfg["max_concurrent"] = 1
        other = self.create(readonly=True)
        runner.claim(other["id"])

    def test_legacy_stranded_unresolved_claim_without_pid_is_recoverable(self):
        task = self.create(readonly=True)
        runner.update(task["id"], "blocked", {"active_session": "ses-fixture", "pending_api_write": "prompt"})
        runner.mark_unresolved(task["id"], "ses-fixture", "legacy stranded claim")
        with patch.object(runner, "api", return_value={"time": {"busy": 1, "idle": 2}}):
            runner.recover(task["id"], approved=True, reconciled=True)
        self.assertIsNone(runner.get(task["id"])["worker_pid"])
        self.assertIsNone(runner.get(task["id"])["unresolved_session"])


if __name__ == "__main__":
    unittest.main()
