import base64
import hashlib
import json
import os
import tempfile
import unittest
from contextlib import chdir
from pathlib import Path
from unittest.mock import patch

import parent_ci as parent
from parent_ci import ci


class ParentUpdates(unittest.TestCase):
    def setUp(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(chdir(root))
        self.enterContext(
            patch.dict(
                os.environ,
                GITHUB_EVENT_NAME="schedule",
                GITHUB_RUN_ID="17",
                GITHUB_OUTPUT=str(root / "outputs"),
                IPD_LABEL="repair",
                BUILD_RESULT="success",
            )
        )
        self.enterContext(
            patch.multiple(ci, gh=self.gh, REV="a" * 40, REPO="private/child")
        )
        self.main = ci.REV
        self.stable = "v1.2.3"
        self.data = b"new lock\n"
        self.issues = []
        self.writes = []
        self.manifest = self.enterContext(
            patch.object(
                parent.layers, "manifest", return_value={"extends": "public/parent"}
            )
        )
        self.refresh = self.enterContext(
            patch.object(parent.layers, "refresh", side_effect=self.update)
        )

    def update(self, root):
        self.assertEqual(root, Path.cwd())
        (root / "frontend.lock").write_bytes(self.data)
        return True

    def gh(self, *args):
        if args[:2] == ("api", "repos/private/child/commits/main"):
            return self.main
        if args == (
            "api",
            "--paginate",
            "--slurp",
            "repos/private/child/issues?state=open&per_page=100",
        ):
            return json.dumps([self.issues])
        if args == ("api", ci.UPSTREAM + "/latest"):
            return json.dumps({"tag_name": self.stable})
        self.writes.append(args)
        if args[:2] == ("api", "graphql"):
            return "b" * 40
        if args[:2] == ("issue", "create"):
            self.issues.append(
                dict(
                    title=args[3],
                    number=42,
                    user={"login": "github-actions[bot]"},
                    body=args[-1],
                )
            )
        elif args[:2] == ("issue", "edit"):
            self.issues[-1]["body"] = args[-1]
        elif args[:2] == ("issue", "close"):
            self.issues.pop()
        else:
            self.assertEqual(args[:2], ("workflow", "run"))
        return ""

    def plan(self):
        path = Path(os.environ["GITHUB_OUTPUT"])
        path.write_text("")
        parent.plan()
        return dict(line.split("=", 1) for line in path.read_text().splitlines())

    def schedule(self):
        result = self.plan()
        self.assertEqual(
            result,
            dict(target=self.stable[1:], digest=hashlib.sha256(self.data).hexdigest()),
        )
        os.environ.update(TARGET=result["target"], LOCK_DIGEST=result["digest"])

    def test_only_verified_lock_committed_then_dispatch(self):
        self.schedule()
        parent.check(parent.candidate())
        Path("frontend.lock").write_text("untrusted")
        parent.finish()
        mutation, dispatch = self.writes
        self.assertIn("expectedHeadOid:$head", mutation[3])
        # GitHub FileAddition.contents is a non-null Base64String scalar.
        for name in ("content", "validation"):
            self.assertIn(f"${name}:Base64String!", mutation[3])
            self.assertIn(f"contents:${name}}}", mutation[3])
        self.assertIn('path:"frontend.lock"', mutation[3])
        self.assertIn("head=" + ci.REV, mutation)
        self.assertIn(
            'path:"frontend.validation.json",contents:$validation', mutation[3]
        )
        validation = next(
            x.split("=", 1)[1] for x in mutation if x.startswith("validation=")
        )
        self.assertEqual(
            json.loads(base64.b64decode(validation)),
            {"target": "1.2.3", "sha256": hashlib.sha256(self.data).hexdigest()},
        )
        self.assertIn("repo=private/child", mutation)
        self.assertIn("content=" + base64.b64encode(self.data).decode(), mutation)
        self.assertEqual(
            dispatch,
            (
                "workflow",
                "run",
                "frontend-release.yml",
                "--ref",
                "main",
                "-f",
                "version=1.2.3",
            ),
        )

    def test_races_do_not_publish(self):
        self.schedule()
        self.data = b"another parent"
        with self.assertRaisesRegex(ValueError, "Parent changed"):
            parent.check(parent.candidate())
        with self.assertRaisesRegex(ValueError, "Parent changed"):
            parent.finish()
        self.main = "c" * 40
        parent.finish()
        self.assertEqual(self.plan(), {})
        self.assertFalse(self.writes)

    def test_retry_keys_and_repair(self):
        self.issues.extend(
            [
                dict(title=parent.TITLE, number=1, user={"login": "human"}),
                dict(
                    title=parent.TITLE,
                    number=2,
                    user={"login": "github-actions[bot]"},
                    pull_request={},
                ),
            ]
        )
        self.schedule()
        os.environ.update(
            BUILD_RESULT="failure", DIAGNOSTIC="check failed\ntoken=bad\n@everyone"
        )
        parent.finish()
        (create,) = self.writes
        self.assertEqual(
            create[:6],
            ("issue", "create", "--title", parent.TITLE, "--label", "repair"),
        )
        self.assertIn("check failed", create[-1])
        self.assertNotIn("token", create[-1])
        self.assertNotIn("@everyone", create[-1])
        self.assertEqual(ci.failures(), {})
        self.assertEqual(self.plan(), {})
        os.environ["GITHUB_EVENT_NAME"] = "workflow_dispatch"
        self.schedule()
        os.environ["GITHUB_EVENT_NAME"] = "schedule"
        self.stable = "v1.2.4"
        self.schedule()
        self.stable = "v1.2.3"
        self.main = ci.REV = "c" * 40
        self.schedule()
        self.main = ci.REV = "a" * 40
        self.data = b"changed"
        self.schedule()
        parent.finish()
        self.assertEqual(
            self.writes[-1][:5], ("issue", "edit", "42", "--add-label", "repair")
        )
        os.environ["BUILD_RESULT"] = "success"
        parent.finish()
        self.assertEqual(self.writes[-1][:3], ("issue", "close", "42"))

    def test_resolution_error_then_no_change(self):
        self.refresh.side_effect = ValueError("invalid pinned ancestry")
        for _ in range(2):
            with self.assertRaisesRegex(ValueError, "invalid pinned ancestry"):
                self.plan()
        (create,) = self.writes
        self.assertIn("invalid pinned ancestry", create[-1])
        self.refresh.side_effect = None
        self.refresh.return_value = False
        self.assertEqual(self.plan(), {})
        self.assertEqual(self.writes[-1][:3], ("issue", "close", "42"))
        self.manifest.return_value = {"extends": None}
        self.refresh.reset_mock()
        self.assertEqual(self.plan(), {})
        self.refresh.assert_not_called()

    def test_commit_race_cannot_dispatch_or_close(self):
        self.schedule()

        def race(*args):
            if args[:2] == ("api", "graphql"):
                raise RuntimeError("expectedHeadOid mismatch")
            return self.gh(*args)

        with (
            patch.object(ci, "gh", race),
            self.assertRaisesRegex(RuntimeError, "expectedHeadOid"),
        ):
            parent.finish()
        self.assertFalse(self.writes)


class LockCandidate(unittest.TestCase):
    def test_public_parent_pin_with_real_resolver(self):
        def fetch(repo, ref, dest):
            self.assertEqual((repo, ref), ("public/parent", "refs/heads/main"))
            dest.mkdir()
            (dest / "frontend.yaml").write_text("extends: null\npatches: []\n")
            (dest / "frontend.lock").write_text("[]")
            return "b" * 40

        with (
            tempfile.TemporaryDirectory() as root,
            chdir(root),
            patch.object(parent.layers, "fetch", fetch),
        ):
            Path("frontend.yaml").write_text("extends: public/parent\npatches: []\n")
            Path("frontend.lock").write_text("[]")
            self.assertEqual(
                json.loads(parent.candidate()),
                [{"repo": "public/parent", "revision": "b" * 40}],
            )
            self.assertIsNone(parent.candidate())
