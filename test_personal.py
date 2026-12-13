import os
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import starter


class Personal(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        starter.save(root / "config.json", {
            "home": str(root), "path": os.environ["PATH"], "git": shutil.which("git"),
        })
        context = patch.object(starter, "HERE", root)
        context.start()
        self.addCleanup(context.stop)
        self.app = starter.Installation(root)
        self.app.repo.mkdir()
        git = self.app.git
        git("init", "-b", "custom")
        git("-c", "user.name=Test", "-c", "user.email=test@example.invalid",
            "commit", "--allow-empty", "-m", "Integration")
        (self.app.repo / "view").write_text("personal UI\n")
        git("add", "view")
        (root / "personal.tree").write_text(git("write-tree"))
        (root / "personal.patch").write_text(git("diff", "--cached") + "\n")

    def test_fresh_and_repeat(self):
        self.app.git("reset", "--hard", "HEAD")
        self.app.install_personal()
        tip = self.app.git("rev-parse", "HEAD")
        self.app.install_personal()
        self.assertEqual(self.app.git("rev-parse", "HEAD"), tip)
        self.assertEqual(self.app.git("show", "HEAD:view"), "personal UI")

    def test_interrupted_after_staging(self):
        self.app.install_personal()
        self.assertEqual(self.app.git("show", "HEAD:view"), "personal UI")

    def test_unrelated_staged_changes_are_preserved(self):
        (self.app.repo / "other").write_text("keep")
        self.app.git("add", "other")
        with self.assertRaises(ValueError):
            self.app.install_personal()
        self.assertEqual(self.app.git("show", ":other"), "keep")

    def test_capture_custom_updater_on_updated_integration(self):
        from capture import capture

        git = self.app.git
        git("reset", "--hard", "HEAD")
        root = self.app.root
        pin = git("rev-parse", "HEAD")
        (root / "frontend").mkdir()
        (root / "frontend/fork.ts").write_text("original\n")
        (self.app.repo / "view").write_text("integration\n")
        git("add", "view")
        (root / "integration.patch").write_text(git("diff", "--cached") + "\n")
        module = self.app.repo / "apps/web/src/fork.ts"
        module.parent.mkdir(parents=True)
        module.write_text("original\n")
        def commit(message):
            git("add", ".")
            git("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-m", message)

        commit("Integrate the local frontend workflow")
        module.write_text("custom recovery\n")
        commit("Change dialog")
        (root / "frontend/new.ts").write_text("new integration\n")
        capture(self.app.repo, root, pin)
        self.assertEqual(git("status", "--porcelain"), "")
        git("reset", "--hard", "HEAD^")
        (module.parent / "new.ts").write_text("new integration\n")
        commit("New integration")
        self.app.install_personal()
        self.assertEqual(module.read_text(), "custom recovery\n")
