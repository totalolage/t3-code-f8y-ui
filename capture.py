"""Capture committed UI changes against the current packaged integration."""

import os
import subprocess
import sys
import tempfile
from pathlib import Path

from starter import HERE, PIN, require


def capture(src, project=HERE, pin=PIN):
    with tempfile.TemporaryDirectory() as tmp:
        env = dict(os.environ, GIT_INDEX_FILE=str(Path(tmp) / "index"))

        def git(*args):
            return subprocess.check_output(["git", *args], cwd=src, env=env)

        tip = git("rev-parse", "HEAD").decode().strip()
        git("merge-base", "--is-ancestor", pin, tip)
        history = git("rev-list", "--reverse", "--first-parent", pin + ".." + tip)
        base = history.decode().splitlines()[0]
        require(
            git("rev-parse", base + "^").decode().strip() == pin
            and git("show", "-s", "--format=%s", base).strip()
            == b"Integrate the local frontend workflow",
            "Expected the original pinned integration",
        )
        patch = git(
            "diff",
            "--no-ext-diff",
            "--no-renames",
            "--binary",
            "--full-index",
            base,
            tip,
        )
        require(patch, "No committed customizations")
        # Reconstruct setup() in a separate index without changing the editable checkout.
        git("read-tree", pin)
        git("apply", "--cached", project / "integration.patch")
        for path in (project / "frontend").glob("*.ts"):
            blob = git("hash-object", "-w", path).decode().strip()
            git(
                "update-index",
                "--add",
                "--cacheinfo",
                f"100644,{blob},apps/web/src/{path.name}",
            )
        candidate = Path(tmp) / "personal.patch"
        candidate.write_bytes(patch)
        git("apply", "--cached", candidate)
        tree = git("write-tree")
        (project / "personal.patch").write_bytes(patch)
        (project / "personal.tree").write_bytes(tree)


if __name__ == "__main__":
    capture(Path(sys.argv[1]).resolve())
