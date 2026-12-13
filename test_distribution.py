import os
import shutil
import tarfile
import tempfile
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch

import ci_release as ci
import distribution as transport
import starter as st


class Distribution(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        home = Path(tmp.name)
        self.root = home / "install"
        self.host = str(uuid.uuid4())
        (home / "userdata").mkdir()
        (home / "userdata/environment-id").write_text(self.host)
        self.runtime = home / "userdata/server-runtime.json"
        self.version("1.0.0")
        self.repo = "owner/project"
        st.main(self.root, "subscribe", home, self.repo)
        self.install = st.Installation(self.root)
        self.out = home / "output"
        self.out.mkdir()
        self.enterContext(
            patch.multiple(ci, OUT=self.out, REPO=self.repo, REV="a" * 40)
        )
        self.dist = home / "dist"
        (self.dist / "assets").mkdir(parents=True)
        (self.dist / "index.html").write_text(
            '<head><script src="/assets/app.js"></script></head>'
        )
        self.package("1.0.0")
        self.fetch = self.enterContext(
            patch.object(transport, "fetch", side_effect=self.response)
        )

    def version(self, target):
        st.save(self.runtime, dict(pid=os.getpid(), serverVersion=target))

    def package(self, target):
        self.target = target
        (self.dist / "assets/app.js").write_text(f'"frontend-version:{target}"')
        ci.package(self.dist, target, "b" * 40)

    def response(self, url, limit, path):
        if url.startswith("https://api.github.com/"):
            st.save(path, [dict(tag_name=ci.tag(self.target), draft=False)])
        else:
            assert (
                url
                == f"https://github.com/{self.repo}/releases/download/{ci.tag(self.target)}/{path.name}"
            )
            shutil.copyfile(self.out / path.name, path)

    def run_steps(self, action, target):
        req = dict(
            action=action,
            target=target,
            host=self.host,
            id=str(uuid.uuid4()),
            generation=self.install.live_marker()["generation"],
        )
        for phase in st.STEPS if action == "prepare" else [action]:
            result = self.install.step(phase, req, os.getpid())
        return result

    def test_fresh_prepare_repairs_cache_and_replaces_pin(self):
        target = self.target
        self.run_steps("prepare", target)
        entry = next(self.root.glob("release-*/apps/web/dist/assets/app.js"))
        entry.write_text("corrupt")
        self.run_steps("prepare", target)
        self.assertIn("frontend-version:", entry.read_text())
        ci.REV = "c" * 40
        self.package(target)
        receipt = self.run_steps("prepare", target)
        self.assertEqual(receipt["commit"], ci.REV)
        self.fetch.side_effect = AssertionError("offline")
        self.install.local("publish")
        marker = self.install.live_marker()
        self.assertEqual(
            st.read(self.root / (marker["generation"] + ".json"))["commit"], ci.REV
        )

    def test_prepare_offline_activate_confirm_and_repeat(self):
        self.install.local("publish")
        old = self.run_steps("healthy", "1.0.0")
        self.package("1.0.1")
        receipt = self.run_steps("prepare", "1.0.1")
        self.assertEqual(self.install.live_marker(), old)
        self.assertEqual(receipt["digest"], st.digest(self.dist))
        self.version("1.0.1")
        self.fetch.side_effect = AssertionError("Activation must work offline")
        self.install.local("publish")
        new = self.run_steps("healthy", "1.0.1")
        self.assertNotEqual(new, old)
        self.assertFalse((self.root / "baseline.json").exists())
        self.fetch.side_effect = self.response
        self.install.local("publish")
        self.assertEqual(self.install.live_marker(), new)

    def test_wrong_owner_bad_checksum_missing_release_preserve_live(self):
        self.install.local("publish")
        old = self.install.live_marker()
        with self.assertRaisesRegex(ValueError, "No published"):
            self.run_steps("prepare", "1.0.1")
        self.package("1.0.1")
        (self.out / "frontend.tar.gz").write_bytes(b"corrupt")
        with self.assertRaisesRegex(ValueError, "checksum"):
            self.run_steps("prepare", "1.0.1")
        manifest = self.out / "frontend.json"
        st.save(manifest, st.read(manifest) | dict(repo="other/project"))
        with self.assertRaisesRegex(ValueError, "manifest"):
            self.run_steps("prepare", "1.0.1")
        self.assertEqual(old, self.install.live_marker())

    def test_unsafe_archive(self):
        path = self.out / "bad.tar.gz"
        for i, name in enumerate(["../x", "/tmp/x", "frontend.json", "link"]):
            with tarfile.open(path, "w:gz") as tar:
                info = tarfile.TarInfo(name)
                if name == "link":
                    info.type = tarfile.SYMTYPE
                    info.linkname = "elsewhere"
                tar.addfile(info)
            with self.assertRaises(ValueError):
                transport.unpack(path, self.out / str(i))
