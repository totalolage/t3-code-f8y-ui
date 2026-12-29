# Work on this layer

This public repository is its owner's personal T3 Code frontend. It adds patches to its parent, named in [frontend.yaml](frontend.yaml). The parent owns the updater, the release tooling and every file in `toolkit.txt`.

## Decide where a change belongs

- **Useful on a personal desktop with no employer's accounts, data or workflows:** here. Examples are layout, navigation, styling, general workflow progress and subscription support.
- **Updater, release tooling, hosted jobs or a file in `toolkit.txt`:** the parent. Take it in with a pin once the parent has released it. Do not patch a copy here.
- **Useful only to one employer or team:** not here. It belongs in a private layer that extends this one. If it needs an extension point, add a neutral one here with synthetic fixtures.

This layer must build, test and read correctly on its own. Never name a layer that extends it, describe what one contains or wait for one. Keep tokens, hook URLs, private payloads, machine paths, live identifiers and employer details out of source, patches, docs, logs and fixtures.

## The two patches

- `compat.patch` brings overlapping T3 changes into the editable base and holds the shared workflow decision component. Change it only for that.
- `personal.patch` holds the features. New work goes here, and `./t3-frontend capture` writes to it.

## Release

Follow "Release a change" in [LAYERS.md](LAYERS.md). Pushing to `main` publishes, so push only a commit that passed its tests and an independent review. Pushing needs an account that can write to this repository.

Pass these to `./t3-frontend test --browser`, plus the tests of whatever you changed:

```
src/components/Sidebar.browser.test.tsx
src/components/Sidebar.shortcuts.browser.test.tsx
src/components/workflows
src/components/sidebar
src/components/desktop
src/components/feedback
src/components/CommandPalette.browser.test.tsx
src/components/chat/ThreadActivitySections.browser.test.tsx
src/components/chat/ThreadSubscriptions.browser.test.tsx
src/components/chat/MessagesTimeline.browser.test.tsx
src/components/chat/ThreadDetailsPanel.browser.test.tsx
src/components/chat/ThreadDetailsCard.browser.test.tsx
```

On T3 0.1.18 two unit tests fail without any change of yours: `src/bundledDev.test.ts`, and the `useUpdateEverything.ts` case in `src/reactCompilerCoverage.test.ts`. Treat every other failure as new.

Lint also enforces comments of at most four lines, no `vi.mock` in new tests, no native `title` attributes, no wall-clock reads in tests and no arbitrary Tailwind values.
