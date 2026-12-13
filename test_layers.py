import os
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import author
import layers
import starter as st
from author import git


def commit(repo):
    git(repo, "add", ".")
    git(repo, "commit", "-qm", "fixture")
    return git(repo, "rev-parse", "HEAD")


class Layers(unittest.TestCase):
    def setUp(self):
        self.home = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(
            patch.dict(
                os.environ,
                HOME=str(self.home),
                GIT_CONFIG_GLOBAL=os.devnull,
                GIT_AUTHOR_NAME="Fixture",
                GIT_AUTHOR_EMAIL="f@example.invalid",
                GIT_COMMITTER_NAME="Test",
                GIT_COMMITTER_EMAIL="f@example.invalid",
            )
        )
        self.stock = self.home / "stock"
        self.root = self.home / "root"
        self.personal = self.home / "personal"
        self.work = self.home / "work"
        self.remote = self.home / "work.git"
        for repo in [self.stock, self.root]:
            repo.mkdir()
            git(repo, "init", "-b", "main")
        (self.stock / "stock").write_text("stock\n")
        pin = commit(self.stock)
        git(self.stock, "tag", "v" + st.FIRST)
        self.enterContext(patch.multiple(st, UPSTREAM=self.stock.as_uri(), PIN=pin))
        (self.root / "frontend").mkdir()
        (self.root / "frontend/fork.ts").write_text("integration")
        (self.root / "frontend.yaml").write_text("extends: null\npatches: []\n")
        (self.root / "frontend.lock").write_text("[]")
        self.addition(self.root / "integration.patch", "stock", "integration")
        commit(self.root)

        def local(repo, ref, dest):
            source = {"fixture/root": self.root, "fixture/personal": self.personal}[
                repo
            ]
            git(self.home, "clone", "-q", "--no-checkout", str(source), str(dest))
            git(dest, "checkout", "-q", "--detach", ref)
            return git(dest, "rev-parse", "HEAD")

        self.enterContext(patch.object(layers, "fetch", local))
        author.init(self.personal, "fixture/root")
        self.addition(self.personal / "patches/local.patch", "personal", "one")
        commit(self.personal)
        author.init(self.work, "fixture/personal")
        git(self.home, "clone", "--bare", str(self.work), str(self.remote))
        git(self.work, "remote", "add", "origin", str(self.remote))

    def addition(self, patchfile, name, value):
        (self.stock / name).write_text(value + "\n")
        git(self.stock, "add", name)
        patchfile.write_bytes(
            subprocess.check_output(
                ["git", "diff", "--cached", "--binary"], cwd=self.stock
            )
        )
        git(self.stock, "reset", "--hard", "HEAD")

    def test_isolated_capture_push_and_parent_refresh(self):
        app = author.materialize(self.work)
        self.assertEqual((app.repo / "personal").read_text(), "one\n")
        (app.repo / "extension").write_text("work\n")
        with self.assertRaisesRegex(ValueError, "Stage new"):
            author.capture(self.work, app.root)
        git(app.repo, "add", "extension")
        author.publish(self.work, app.root, "Add work layer")
        self.assertEqual(
            git(self.remote, "rev-parse", "main"), git(self.work, "rev-parse", "HEAD")
        )
        data = (self.work / "patches/local.patch").read_text()
        self.assertIn("extension", data)
        self.assertNotIn("personal", data)
        self.addition(self.personal / "patches/local.patch", "personal", "two")
        commit(self.personal)
        old = author.materialize(self.work)
        self.assertEqual((old.repo / "personal").read_text(), "one\n")
        self.assertTrue(layers.refresh(self.work))
        with self.assertRaisesRegex(ValueError, "Layer changed"):
            author.capture(self.work, old.root)
        new = author.materialize(self.work)
        self.assertEqual((new.repo / "personal").read_text(), "two\n")
        self.assertEqual((new.repo / "extension").read_text(), "work\n")
        self.assertEqual(new.git("rev-list", "--count", st.PIN + "..HEAD"), "3")
        self.assertFalse(layers.refresh(self.work))

    def test_conflict_keeps_previous_checkout(self):
        app = author.materialize(self.work)
        (app.repo / "personal").write_text("override\n")
        author.publish(self.work, app.root, "Override text")
        self.addition(self.personal / "patches/local.patch", "personal", "two")
        commit(self.personal)
        layers.refresh(self.work)
        with self.assertRaisesRegex(ValueError, "Layer conflict"):
            author.materialize(self.work)
        self.assertEqual((app.repo / "personal").read_text(), "override\n")

    def test_inconsistent_lineage_and_unsafe_paths(self):
        pins = layers.lock(self.work)
        st.save(self.work / "frontend.lock", pins + pins)
        with self.assertRaisesRegex(ValueError, "Cyclic"):
            author.materialize(self.work)
        st.save(self.work / "frontend.lock", pins[:1])
        with self.assertRaisesRegex(ValueError, "Transitive"):
            author.materialize(self.work)
        (self.work / "frontend.yaml").write_text(
            "extends: fixture/root\npatches:\n  - ../escape.patch\n"
        )
        with self.assertRaises(ValueError):
            layers.manifest(self.work)
