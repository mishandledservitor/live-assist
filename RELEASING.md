# Merging and releasing

Read this before merging a branch or cutting a release. The Releases text was moved here unchanged from `CLAUDE.md`, which held the status then: its "this file" and "Current status line here" mean [`STATUS.md`](STATUS.md). After a merge, also drain the inbox in [`CLAUDE.md`](CLAUDE.md), with the steps in [`.claude/README.md`](.claude/README.md).

## CI/CD

- `.github/workflows/ci.yml` (`CI`) — on every PR and push to main: install, lint, typecheck, Vitest, production + e2e builds, Playwright under xvfb. Uses no secrets.

## Releases

Semantic versioning (decision 87): a new feature is a minor version, a fix a patch. To cut one: move `CHANGELOG.md`'s `[Unreleased]` entries under `## [X.Y.Z] - YYYY-MM-DD` (leave `[Unreleased]` empty above it), set `version` in `package.json` (the manifest takes it from there), commit to main (wait for CI there only if the commit changes code; a release commit that only touches the changelog, version and this file is checked locally with lint, typecheck and `pnpm test` instead, since the merged PR's CI already covered the code, owner 2026-11-03), then `git tag -a vX.Y.Z` on that commit, push the tag, and `gh release create vX.Y.Z --verify-tag` with that changelog section as the notes. Finally pull and `pnpm build` in the main checkout so the loaded extension shows the new version. A merged feature also gets its Current status line here and its ROADMAP status. The owner expects a release to follow: after merging anything user-visible, cut the release (version and changelog) in the same round unless the owner says to hold it (2026-10-23).
