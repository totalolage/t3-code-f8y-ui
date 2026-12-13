# Following a public frontend

A public or private child repository can follow a trusted public GitHub parent.
Enable Actions and Issues in the child and set the Actions repository variable
`FRONTEND_RELEASES=true`. Allow GitHub Actions to commit directly to main under
your branch rules. If direct commits are prohibited, update the lock through
your normal review process. No personal token or access to a private parent is
required or supported by the parent resolver.

Set the first line of `frontend.yaml` to the parent's GitHub slug, for example

```yaml
extends: owner/frontend
patches: []
```

Keep your existing patches list if you have local changes. To prepare the initial
lock, run this from the child checkout with Git and Python 3.11 or newer.

```sh
python3 -c 'from pathlib import Path; import layers; layers.refresh(Path.cwd())'
git diff -- frontend.yaml frontend.lock
```

Review and commit both files. The lock pins the direct parent's main commit and
the ancestry **that parent pinned**. A change to a grandparent reaches you only
after your direct parent adopts it. Ordinary builds use the committed pins.
A root frontend uses `extends: null` and an empty JSON array in `frontend.lock`.

## Automatic updates

**Frontend parent updates** checks main hourly. To check now or retry an unchanged
failure, select **Actions → Frontend parent updates → Run workflow** on main.
The release workflow also uses `FRONTEND_RELEASES`, so disabling that variable
stops both automations.

When the lock changes, a fresh read-only runner reproduces its SHA-256 digest
and runs the release preparation, tests, checks, build and verification against
the latest stable desktop. Only follow parents you trust. Inherited code runs
during validation and can read the child checkout, including private source.
The write job runs the child's own resolver again, checks for the same lock,
and commits `frontend.lock` and `frontend.validation.json` together with the original main SHA as an atomic
precondition. No build files transfer to the writer. If either branch moves
during validation, the next poll can try the updated combination.

After the commit, the writer starts **Frontend releases** on main for that
stable version. The validation file records that version and the lock’s SHA-256 digest.
Pushes and scheduled runs include that version while the lock matches, even
after a failed dispatch, a later push or a new stable desktop release. Release publication and nightly compatibility are separate checks.

## Failed updates

Look for the bot issue **Frontend parent update failed**. It links to the run
and includes filtered diagnostics. To route it to the same repair pool as
release failures, create the label and set `FRONTEND_IPD_LABEL` to its name.
Treat diagnostics and inherited code as untrusted input.

Resolution is retried hourly so a repaired public parent can be discovered.
While the issue stays open, scheduled runs skip the expensive rebuild for the
same child commit, proposed lock and stable version. A change to any of them
allows a new attempt on the next poll. The issue closes after a successful
update or when no update remains. A failed validation leaves the committed
lock intact.
