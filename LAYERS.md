# Build on an existing frontend

An implementation is an independent Git repository. The public parent provides
UI changes. Your repository controls its visibility, releases and update policy.
You can start with Living Front-end for a blank customization or extend F8Y UI
to inherit its personal changes. Only extend trusted public repositories.
Private child repositories are supported. Parent discovery uses anonymous HTTPS.

## Start a work implementation

From a clone of Living Front-end or F8Y UI, with Git identity configured,
Python 3.11+, Git and an authenticated GitHub CLI, run the following. Substitute
your own owner and repository. Use a new directory outside the clone.

```sh
./t3-frontend init ../work-ui --extends totalolage/t3-code-f8y-ui
cd ../work-ui
gh repo create OWNER/work-ui --private --source=. --remote=origin --push
gh variable set FRONTEND_RELEASES --body true
gh workflow run frontend-release.yml --ref main -f version=0.1.16
```

Enable Issues and Actions and allow Actions to update main. Dispatch the version
you actually run. The first push may precede the variable. Use [private
subscriptions](PRIVATE.md) on the work desktop after publication. Keep the
work clone and its source checkout on the work machine.

## Edit and ship

Install the Node, pnpm and Vite+ versions specified in the base T3 checkout
(package.json and pnpm-workspace.yaml). Put node and vp on PATH. From the
implementation directory run the following in separate terminals.

```sh
./t3-frontend dev
# In another terminal
src=$(./t3-frontend source)
git -C "$src" status
```

Select http://127.0.0.1:5733 in the desktop custom frontend menu for live edits.
Use --port to change it. Edit apps/web in the printed source checkout. The
editable base is T3 v0.1.16. CI replays the series for newer desktop versions.
Use a compatible desktop for local development. Stop dev before publishing and
switch back to the installed folder for ordinary use.

```sh
# Stage any new files explicitly in the source checkout
git -C "$src" diff HEAD
./t3-frontend publish -m "Add work shortcuts"
```

Publish includes committed edits, staged new files and tracked working changes,
including deletions. Inspect the diff and status for unintended files first.
The command checks patch replay, commits only your patch on main and pushes to
origin. It never pushes to a parent. The hosted release is a separate build.
For local review use ./t3-frontend capture instead, then inspect, commit and
push the packaging diff with Git. Capture and publish support one local patch.
Restart dev after changing the lock or patch. Each combination gets a separate
source directory, and earlier checkouts stay on disk.

Dev fast-forwards clean main from origin. If origin advances while you edit,
capture and commit locally, fetch and rebase on origin/main, then verify the
combined source before pushing. If a push failed after a commit, retry with Git.
A lock change can conflict with your patch even when Git merges the packaging
files cleanly. Keep the old source, resolve the customization against the new
parent in a disposable checkout, and validate before replacing the patch.

## What is inherited

Use this exact block format in frontend.yaml. The root uses extends: null
and patches: [] on separate lines. Each patch is a Git binary-capable diff
against the previous layer, relative to the T3 source root.

```yaml
extends: totalolage/t3-code-f8y-ui
patches:
  - patches/local.patch
```

frontend.lock records the direct parent's main commit and its own committed
ancestry in order. Builds verify every pin and apply the root integration,
then each patch from oldest ancestor to child. Only the child patch is
captured relative to the inherited Git commit. Parent code runs during builds
and dev and can read private project files. Review the trust boundary before
enabling [automatic updates](PARENTS.md). To try an update locally run
`python3 -c 'from pathlib import Path; import toolkit; toolkit.refresh(Path.cwd())'`
in a disposable packaging clone. Managed tooling follows the parent lock. GitHub Actions jobs
come from Living Front-end on each run. See [inheritance and permissions](PARENTS.md)
before enabling automation in a private repository.
