---
paths:
  - ".github/workflows/**"
  - "electron-builder.yml"
  - "scripts/release-notes/**"
  - ".commitlintrc"
---

# CI, packaging and releases

- `ci.yml` runs the e2e tests under `xvfb-run` on Linux, and `commitlint` checks against `.commitlintrc`.
- Its `build` job packages the app with `build-app.yml` on `dev`'s pushes. `chore(release): ...` pushes skip it: their tag runs `release.yml`, which packages the same commit. `release.yml` runs no tests, so a release starts from a `dev` commit whose CI passed.
- The Mac tests run on Intel (`macos-26-intel`), since GitHub is short of Apple silicon Macs (`macos-latest`) until about February 2027, when to look at it again (the user's call). A job that gets no Mac in 15 minutes is cancelled ("not acquired by Runner"): `gh run rerun <id> --failed` restarts only that one. `build-app.yml` stays on `macos-latest`.
- GitHub's rule "Main and dev" (Settings → Rules) requires the `checks` and `e2e` jobs on both branches, by name, the machine's label included: rename one in both places. It can't require a build, which pull requests don't run, so none could merge.
- `main` takes `dev`'s commit as it is (`git push origin dev:main`), never a merge or a pull request of `dev`: the release notes read the merges along one line (`--first-parent`), so all of a release's pull requests would count as that one.
- A fix that can't wait for what's on `dev`: branch from `main`, open its pull request against `main`, release from there, then merge `main` into `dev`, or the next release can't move `main` forward.
- `release.yml` runs on a `v<version>` tag that must match `package.json`. Only its `release` job can write to the repository; `verify` and the packaging jobs only read it. The `release` skill drives it.
- Versions with a `-` (`0.1.0-alpha.5`) are published as regular releases, not prereleases: auto-updates and the website read only the latest release.
- It then sends a `repository_dispatch` (`release`) to `tokio-app/website`, which rebuilds the download page. That needs the `WEBSITE_DISPATCH_TOKEN` secret, a fine-grained token with Contents read and write there; without it the step only warns.
- The package file names change together: `artifactName` in `electron-builder.yml`, the upload paths in `build-app.yml`, the file list in the `release` skill and the website's `src/lib/release.ts`.
- `scripts/release-notes` (`yarn release:notes`) writes the notes from the pull requests merged since the previous `v*` tag, by their titles' Conventional Commits type: breaking changes, `feat`, `fix`, `perf` and `revert` only (the user's call: pull requests, not commits, and nothing users don't notice). It prints the ones it leaves out on stderr, which the workflow doesn't save.
- It finds pull requests by GitHub's merge commits (`Merge pull request #N`, the title below), so a pull request squashed or rebased in, a local merge or a commit pushed to `dev` isn't in them.
