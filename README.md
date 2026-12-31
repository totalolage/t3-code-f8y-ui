# T3 Code F8Y UI

My personal T3 Code frontend, derived from [T3 Code Living Front-end](https://github.com/totalolage/t3-code-living-frontend). It includes the nested Agents tree, compact sidebar, workflow questions and reports in the inbox, All environments view and glass styling. Native transparency requires a compatible desktop host. This repository does not install a modified desktop, theme or local preview service.

This implementation pins Living Front-end in `frontend.lock` and applies `compat.patch` followed by `personal.patch`. The first patch holds the shared workflow decision component. The second patch integrates the F8Y customizations. To add private work features, [initialize a child](LAYERS.md) with `--extends totalolage/t3-code-f8y-ui`.

To change this layer, read [the contribution rules](AGENTS.md) and then "Release a change" in [LAYERS.md](LAYERS.md). `capture` writes the last patch, `personal.patch`.

This is an experimental, independent integration. The pinned root supplies the [editing base](LAYERS.md#move-the-editing-base). This repository contains a web patch and build tooling. Source mode downloads the checkout locally. It never pushes to T3, installs a desktop update itself or edits the desktop database.

## Thread details

**Workflows** lists the run that created the conversation and active runs with a matching owner tag or thread subject in the same environment. Each row says what the run is about and what it is doing, most urgent first. Selecting one opens it beside the chat with its open question, current standing, history and a closed technical log. Enable Workflows in Settings → Labs on that environment. The Workflows page lists recent runs. While you scroll a run's steps there, the details of the chosen step stay in view. T3 sends its newest 500 runs, so the frontend remembers open runs it has seen and reads older ones separately until they end. A run that left that window before this client ever connected cannot be found.

While a thread's live run waits for you without an open question, the conversation ends with a block for it: what the run is about, what it is doing now and its current step. Click a block to unfold the run's steps in place, with the running agent's live transcript, and again to fold it. The block goes away once the run no longer needs you.

A settled thread that owns a live run also moves in the sidebar:

- It returns to the inbox when a run has an open question or reports `"needsPerson": true`. If the inbox already lists that question under the thread's name, the thread stays in Settled. The row spells out the reason.
- It sits in Working while an agent of the run is running, or once the run has reported `working` for two minutes. The row shows the icon the run gave its status and for how long the run has been doing this. With the Working section off, the thread stays in Settled.
- Otherwise it sits in Snoozed, with the run's icon and for how long it has waited. A pause of less than two minutes does not start that time over.

With several runs, one that needs you comes first, then the busy one that began last, then the wait that comes first in the `waitsFor` list below, and among equal ones the one that changed last. Hover the row to read what every run says. A run that another one invoked counts with its own status, but the conversation shows a block only for the run the thread owns directly. Runs that only watch do not count, nor does the run that created the thread. A thread you settle in this app stays in Settled until it is un-settled or something else settles it again. This browser remembers your settles, so it cannot recognise one from another device. All of this is only shown: the thread stays settled on the server, and no command is sent for it.

A child layer can correct what a run means for its thread by replacing `apps/web/src/components/workflows/threadWorkflowFacts.ts`. Its `adjustWorkflowRunFacts` gets the facts of one run (`needsPerson`, `busyFrom`, `reason`, `since`, `waitsFor`, `icon` and `saidSince`) with the run, its newest status and the live run that invoked it if the thread owns that too, and returns the facts to use. By default it changes nothing, and it cannot hide an open question.

The inbox lists every open workflow question below your pinned threads and above the rest, including one tied to a settled thread. A question belongs to the thread that owns its run: the one in its owner tag or subject, or else in that of the nearest run above it. That thread shows the question above its composer, where you can answer it, also while the thread is settled or snoozed. When no thread owns the run, or the owner no longer exists, the question belongs to the session of the run's last agent. Those that belong to a thread share one row with the thread's name. Its line is the newest open question, or else the newest report. When more are waiting, the row shows how many and unfolds to the rest. Opening the row opens the thread at that question or report, and settling or snoozing a report leaves the thread as it is. Without a thread, or when it is archived or not loaded, each has its own row, and several from the same workflow share a heading that collapses. The thread keeps its badge and stays where you left it. Reports that a workflow marks for you with `"inbox": true` sit under the same headings until you snooze or settle them, from the row, its menu, the popup or the run panel. Opening one changes nothing. Snoozed and settled reports are on the Snoozed and Settled shelves, where you can wake or un-settle them; a settled one stays there for seven days. This browser remembers what you did, so another device shows the report as open. Every other report stays in Reports on the Workflows page until you open it. Until older runs end, a failed report or a `note/sheet` report without the field counts as marked. A report that a workflow saved to its own `workflow-reports` folder opens in full.

Jira tool calls no longer show the issue card below them. **Hide previews in conversations** in the Jira section of Settings → Source control brings the cards back on this device.

A thread also shows the reports of the workflows it owns, between its messages. Routine reports are small lines with the first sentence of their text after the title, and several in a row fold behind the newest. One that a later run writes again word for word shows only the first time. A report marked with `"inbox": true` appears in full. So does a note whose slug starts with `your-turn/`, without joining the inbox, until its run writes the same slug with `/over` at the end or ends. The `your-turn/` note has a Review button that opens the first pull request in its text over the thread, at its changed files. A Markdown link to `t3code://threads/<environment>/<thread>?pullRequest=<encoded URL>&panel=full` in a message or report does the same in this window. It opens the tab its pull request address names, so end that address in `/files` for the changed files. Without `panel=full` the pull request opens beside the thread. T3 Code without this frontend drops such a link's address, so write the GitHub address next to it. A report with `"sent": true` is left out, since its workflow also sent it to the thread as a message. They are only shown: nothing is written to the thread and no agent starts. Each sits after the turn it arrived in, including any message that steered it. Reports from before the loaded messages appear once those load. The server lists only its newest runs, so older reports are found through the thread and the pull requests and issues linked to it. Each of those lookups returns at most the 500 newest runs that did something, and the 500 newest skipped ones, so reports from beyond that are missing here too. An older run about anything else, such as a watched conversation, no longer shows.

A workflow can close a report once its matter is over, with a completed step named `note-closed/<slug>`:

```json
{
  "schema": "t3wf/note-closed",
  "v": 1,
  "closes": [{ "run": "<run id>", "step": "note/<slug>" }],
  "reason": "The pull request was opened for review",
  "at": "2026-03-10T10:00:00Z"
}
```

It can name reports of its own run or of any other run on the same server. `reason` is optional. A step without a valid `at` closes nothing. A closed report leaves the inbox and the Snoozed shelf on every device, turns into a small line in its thread, and stays in its run, marked as over with the reason. One you settled yourself stays on the Settled shelf. Only `note/…` steps can be closed, so an open question stays. Closing is final: a new problem needs a new report. The closing run must be among the runs the server lists, or have the item the closed run is about among its issues and pull requests. In the second case the report can stay until you next come back to the window.

A workflow describes itself. It journals a step named `status/<slug>` whenever its situation changes, and the latest one in journal order is current:

```json
{
  "schema": "t3wf/status",
  "v": 1,
  "about": "PR #101",
  "now": "Waiting for a review",
  "state": "waiting",
  "waitsFor": "review",
  "icon": { "kind": "lucide", "name": "eye" },
  "facts": [{ "label": "Checks", "value": "Passed", "ok": true }],
  "watch": { "channel": "wake", "controls": false, "monitorOnly": false },
  "at": "2030-01-01T00:00:00.000Z"
}
```

`state` is `waiting`, `working`, `blocked` or `done`. Set the optional `needsPerson` to `true` while the run waits on the user without an open question, which brings a settled thread that owns the run back to the inbox. The optional `icon` is `{ "kind": "lucide", "name": "eye" }` with any [Lucide](https://lucide.dev/icons) name in lowercase words joined by hyphens, as T3 stores project icons. Without one, or with a name T3's Lucide version does not have, the row shows a neutral workflow icon. With `waiting`, the optional `waitsFor` says what for: `approval`, `review`, `checks`, `qa`, `reply`, `dependency`, `machine` (a busy or offline computer, a quota or a free agent), `pull-request`, `meeting`, `release` or `other`. `at` is when the record was written. If the wait began before that, for example in a run this one replaced, give its start as the optional `since` in the same format, and the app counts the time from there. `facts` and `watch` are optional, and `ok` is `null` when a fact is neutral or unknown. `watch.channel` binds the run to its subscription. A run with `monitorOnly` is listed under Subscriptions instead of Workflows. Set `controls` only if the workflow preserves manual pauses and cancellations of its subscription. Resuming and cancelling the run itself is always offered. A run without a readable record shows its title and T3's overall state, never a step name.

**Subscriptions** is optional and requires an Exangelos build with the read-only local API. Set `exangelos settings set localApiPort=8123`, restart the daemon, then run `exangelos settings local-api`. In Settings → Labs → Subscriptions, paste the loopback URL and token, then save. Only local threads connect. Disconnect removes the saved configuration.

The token can read every session. The client saves it in local storage. Other frontends running at the same origin can read it. Trust the frontend and reserve the port for the daemon. A production desktop custom folder runs at `t3code://app`, already allowed by default. Opening the dev server directly in a browser uses `http://127.0.0.1:5733` by default. To allow it, run the following and restart the daemon. Substitute the actual dev port. This replaces the allow list, so retain any other origins you need.

```sh
exangelos settings set localApiOrigins=t3code://app,http://localhost:5173,http://127.0.0.1:5733
```

A blocked browser preflight also appears as **Offline**. Check the origin and port before replacing a token. Child layers can customize connector names in `apps/web/src/components/chat/threadActivityLabels.ts`.

### Optional desktop controls

Copy [subscription-control.ts](optional/subscription-control.ts) into the local T3 workflows folder. Enable Workflows and Webhooks. The bridge expects a compatible Exangelos executable at `~/.local/bin/exangelos`. Run `exangelos settings set localApiControl=true` and restart the daemon. Keep the desktop origin in the control allow list. In the desktop subscription settings, save the private path for `subscription-control.apply` from `t3 workflow hooks`.

Treat the hook path as a write credential. It is stored in this origin’s local storage and lets its holder submit subscription changes. Keep the server private. Each action checks the target and revision. The control token stays on the server. Cancellation is permanent. If the result is uncertain, check the refreshed state before trying again. Disable controls in settings to forget the path. To revoke access at the daemon, set `localApiControl=off` and restart it.

## Links to a pull request in a thread

`t3code://threads/<environmentId>/<threadId>?pullRequest=<encoded URL>&panel=full` opens the thread with that pull request in its right panel, full size. Leave out `panel=full` for the normal size. The URL's own path picks the tab, so `https://github.com/o/r/pull/12/files` opens Code. The link works even when pull request links are set to open in the browser. The parameters leave the address once handled, so a reload or Back does not open the panel again.

A link opens the panel only when a project in that environment has its remote on the pull request's host. Any other URL opens only the thread and leaves an open panel as it was. While the server has yet to report a project's remote, the link waits up to ten seconds for it. A folder with no remote of its own never counts as a match, even if it holds repositories on that host.

A pull request that fails to load still opens the panel, with the usual error, Retry and a link to its host. Close the panel to return to the thread.

## Extend an existing frontend

See [Layers](LAYERS.md) to start a new implementation, edit it and publish just your changes. [Parent updates](PARENTS.md) explains automatic validation and repair. [Private subscriptions](PRIVATE.md) covers work repositories.

## GitHub Releases mode

For an implementation, enable Actions and Issues on the implementation repository and set its Actions variable `FRONTEND_RELEASES=true`. The workflow runs on pushes to main, hourly and manually on main (bare desktop version). It waits for each version to publish on the pinned Living Front-end revision. [Tooling and Actions inheritance](PARENTS.md) explains the trust and rollout model. Each clean runner reconstructs your **committed** patch series, rebases it onto that tag, checks the source, builds with release-specific tools and verifies the output. Local edits never reach CI until packaged and pushed.

Builds run read-only. Publishing, issue management and validated parent updates use separate write jobs. A successful build creates `frontend-v<VERSION>-<FULL_PACKAGING_SHA>` with `frontend.tar.gz` and `frontend.json`. Failed builds open or update a bot issue per version. Scheduled builds skip failures on the same revision and retry older failures after main advances. A successful retry closes the issue. If available, create the label `frontend-repair` first and set `FRONTEND_IPD_LABEL=frontend-repair`. Install a locally populated copy of `ipd.ts.in` on your T3 dispatcher host with the pinned dispatcher file URL, repository slug and numeric IDs, unique workflow name and absolute registered project root. Use a host with GitHub access. The pool admits Actions-authored issues with this label and requests a reviewed repair PR. Merge separately.

### Install prebuilt files

Use Linux with renameat2, Python 3.11+, a running stock T3 desktop and enabled Labs workflows and webhooks as below. Keep this helper directory in place. No local T3 checkout, Node installation, build or listening preview service is required. Only subscribe to a trusted repository. Checksums detect damage but cannot protect against a malicious publisher with write access to that repository.

```sh
export PROFILE="$HOME/.t3"
export FORK="$HOME/.local/share/t3-frontend"
# In your implementation clone, with a NEW state directory
python3 starter.py "$FORK" subscribe "$PROFILE" totalolage/t3-code-f8y-ui
python3 starter.py "$FORK" workflow "$PROFILE/workflows"
python3 starter.py "$FORK" publish
```

For an existing source installation, replace the first two Python commands with `python3 starter.py "$FORK" releases totalolage/t3-code-f8y-ui`. Use `releases off` to return to source builds. Follow the folder selection and private hook instructions below. The active production update button automatically downloads a matching build before restart. The workflow retains the phase names for compatibility. Rebase, check and build happen in Actions. The desktop validates the manifest, archive checksum, extracted file digest, entry assets and version, then pins that candidate for offline activation on the matching desktop. It searches up to ten pages of releases. Missing or invalid builds stop the update. Stay on the current version or switch to bundled and update there. For a newer UI on the same desktop version, rerun `publish`. Healthy backups and rollback use the same local mechanism. Development previews remain separate.

## Source build prerequisites

- Linux with glibc, a filesystem supporting `renameat2(RENAME_EXCHANGE)`, Git with `range-diff`, Python 3.11 or newer and Node.js with npm. Use the Node and package manager versions pinned in the source checkout.
- Start with a disposable stock desktop profile at the editing base version and its matching `t3` CLI. The desktop must be running, with a primary loopback server and a populated `userdata/server-runtime.json`. Enable **Settings → Labs → Workflows** there. Webhooks must be allowed.
- Use a private, persistent location with room for the monorepo, dependencies and retained builds. Setup saves absolute tool paths and PATH. Keep the project clone in place. Git and dependency installation run code as your user. Trust the checkout, your patches, the release source, tools and workflow directory.

## Install

If you cloned this project under its previous name, keep the directory in place so installed workflows can still find the helper. Update the remote from inside that clone.

```sh
git remote set-url origin https://github.com/totalolage/t3-code-f8y-ui.git
```

Set `PROFILE` to the T3 home used by the running test desktop. Its `userdata` directory must contain `environment-id`. Choose a new directory for `FORK` outside the clone and the profile.

```sh
git clone https://github.com/totalolage/t3-code-f8y-ui.git
cd t3-code-f8y-ui

# Use a persistent tools directory outside the project and the fork.
export TOOLS="$HOME/.local/share/t3-frontend-tools"
npm install --prefix "$TOOLS" vite-plus@1.10.0 pnpm@12.26.0
export PATH="$TOOLS/node_modules/.bin:$PATH"
node --version  # v26.14.0
pnpm --version  # 12.26.0

python3 -m unittest
node --test frontend.test.mjs

export PROFILE="$HOME/.t3-frontend-test"
export FORK="$HOME/.local/share/t3-frontend"
python3 starter.py "$FORK" init "$PROFILE"
python3 starter.py "$FORK" workflow "$PROFILE/workflows"
python3 starter.py "$FORK" publish
```

With a workflow-directory override, pass that directory to `workflow`. If initialization failed during the fetch, retry with `python3 starter.py "$FORK" setup`. The initial publish uses the running server's exact version. The saved bootstrap `vp` runs only `vp i`. The helper then uses the worktree’s `node_modules/.bin/vp` for `run check` at the repository root and `APP_VERSION=<version> vp build` in `apps/web`. It also puts that local bin directory first on PATH for nested commands. A global build can fail with a mismatched `vite-plus-core`.

If a previous build stopped at that version mismatch, update the project clone with `git pull --ff-only` and rerun `python3 starter.py "$FORK" publish` or resume the failed build step in Workflows. The helper uses the CLI already installed in that worktree. Keep the saved bootstrap tools available for future installs.

No backend URL overrides are passed. Future targets must have a corresponding official stable or nightly tag. Missing tags, mismatched hosts and failed checks stop the operation.

1. Choose **View → Use Custom Frontend…** and select the absolute path printed for `$FORK/live`. Only this folder should be trusted by the desktop.
2. `publish` reads the private **frontend-v1** hook path with the `t3` command and saves it in `$FORK/frontend-hook.json` with a copy in `$FORK/live`, both readable only by you. Backups never hold it. The frontend copies it to its local storage when it has none or T3 refuses the one it has. If `publish` says it could not read the hook, fix the reason it gives, run `python3 starter.py "$FORK" link` and reload T3. The `t3` command must be on the PATH saved at installation.

   You can also set the hook by hand. Treat the entire path as a secret. Avoid terminal logs, screen sharing and shell history. For example, on Wayland, copy only this path directly to the clipboard.

   ```sh
   t3 workflow hooks --base-dir "$PROFILE" --json |
     python3 -c 'import json,sys; print(next(x["path"] for x in json.load(sys.stdin) if x["workflow"]=="frontend-v1"),end="")' |
     wl-copy
   ```

3. Only when setting the hook by hand, press **Ctrl+Alt+U** in the custom frontend, paste the path and choose **Save locally**. Clear the clipboard. Any trusted renderer sharing this origin can read local storage and the saved file. Use a separate profile if necessary. Only the primary loopback server with the configured environment ID receives the path. Requests omit credentials and reject redirects.
4. Check **Open workflows** for a completed `frontend-v1` health run after connection. Reopen a thread and reload. Confirm the hash route, lazy views, preferences and local connection survive. In renderer tools, `document.documentElement.dataset.frontend` should show `frontend-version:0.1.18` on that release. A matching launch can open without calling the workflow.

If an update fails, its dialog shows the reason. **Fix with agent** adds a prompt with that reason to the last thread you had open, or to a new thread, like a snapshot. You review and send it. **Copy fix prompt** only copies it. A failure during restart offers the copy button alone.

## Customize and update

Use the editable branch printed by the helper. Switch to it after a successful upgrade before adding more commits.

```sh
git -C "$FORK/source" switch "$(python3 starter.py "$FORK" branch)"
# Edit apps/web in that checkout, then commit the changes there.
python3 starter.py "$FORK" publish
```

Keep a linear history above the integration commit. The helper checks for dirty edits and saves candidates under private Git refs. Each new base replays the stack in a detached worktree with `git rebase --onto`. It records the range comparison, rejects dropped commits and checks the integration hooks. The editable checkout stays in place. A healthy release advances the baseline only if the approved source still matches. If your old checkout is unchanged, subsequent automated builds can use the new branch before you switch.

Use the regular sidebar, Settings or track switch action. Coordinated updates finish local download and preparation before provider and server changes. The workflow pins the exact tag, checks the source, builds and hashes the output. The renderer follows the returned run on the primary server and checks its receipt and the current download before calling the native installer. **Cancel restart** leaves staged work available. It cannot undo remote changes already made. A workflow alone cannot restart the app.

During preparation, confirm the live index stays unchanged and the current UI can still open new views. After restart the old bootstrap waits if versions differ. During a cold launch it retries local discovery at 1.5-second intervals for up to 21 probes, each with a two-second timeout. It rejects a wrong environment or non-loopback origin and never automatically repeats a webhook POST. The native updater can replace a download, and native menus or recovery can bypass frontend preparation. The actual host decides the target. Activation rechecks the server PID, version, source and live generation, then exchanges complete directories. The desktop watches the index. If the event is missed, a changed marker permits one explicit reload. Check the version, thread hash, local connection, customization and health run again.

### Update a fork created at a5ef59c

Pulling this repository updates the Python helper immediately. The web bootstrap also lives in your customization history. To bring the cold-start fix into an existing fork, start with both checkouts clean. From the project clone, apply just the renderer change on top of the current approved branch.

```sh
git pull --ff-only
git -C "$FORK/source" switch "$(python3 starter.py "$FORK" branch)"
git diff --full-index a5ef59c HEAD -- frontend/fork.ts |
  git -C "$FORK/source" apply --3way -p2 --directory=apps/web/src
git -C "$FORK/source" diff --cached
```

Review the staged change. If Git reports a conflict, preserve your customizations while resolving it and stage the resolved file before continuing.

```sh
git -C "$FORK/source" commit -m "Wait for the local backend before activating the frontend"
python3 starter.py "$FORK" publish
```

Publish while the current desktop is running so the **outgoing** bootstrap includes the fix before the next restart. If an older build is already stuck waiting for the server, choose **Retry** once the backend is ready, then update the healthy branch. The workflow definition and private hook stay unchanged.

## Recovery

- On a stalled repair, inspect **Open workflows** and the private `$FORK/build.log`. Retry from the repair screen. After fixing a transient failure, resume the paused run or start a fresh attempt. Leave existing workflow versions installed while runs are pending.
- A conflict leaves its worktree and filenames in the log. Set `TREE` to that detached worktree. Inspect `git -C "$TREE" status`, resolve the current conflicting commit there, stage only reviewed changes and run `git -C "$TREE" -c rebase.updateRefs=false rebase --continue`. Repeat until the rebase finishes. Review the complete resulting series and integration hooks. If approved, run `python3 starter.py "$FORK" accept-resolution "$TREE"`, then retry the original operation. This records the reviewed candidate for checks and build. It preserves the editable branch. If unsure, restore bundled and leave the worktree for inspection.
- **View → Restore Bundled Frontend** works independently of the fork. Use it if startup breaks, the workflow service is unavailable or the frontend fails before bootstrap. With the desktop running, repair the checkout and run `python3 starter.py "$FORK" publish`, then reselect the same folder.
- `python3 starter.py "$FORK" rollback` restores a verified healthy backup for the running version only. If none exists, use bundled recovery. Rollback leaves source history and the desktop version alone. Matching versions alone cannot detect corruption on every launch.
- Private worktrees, receipts and backups are retained. For removal, restore the bundled frontend first, finish or cancel outstanding runs, remove the generated definition and clear its origin-local capability. Preserve your customization branches before retiring the private directory.

## Verification and limits

The offline tests use temporary Git releases, a tiny build fixture, actual directory exchange and a simulated renderer bridge. They cover interrupted steps, changed targets, conflict preservation, bad output, rollback, duplicate activation, cancellation and receipt validation. They do not exercise a real desktop installation. For a release test use disposable data, confirm stock restore works, try a failed restart, then exercise consecutive signed releases. Check that preparation never changes the open build and no old main module loads into a mismatched host. Desktop bridge or workflow API changes can require a new integration patch.

The [upstream MIT license](LICENSE) applies to the adapted source. T3 branding remains subject to [upstream trademark terms](https://github.com/pingdotgg/t3code/blob/v0.1.18/TRADEMARK.md).
