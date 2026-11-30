# Releasing

Releases are cut with `scripts/release.py` (Python 3 standard library only). It
prepares a release commit locally; you push, merge and tag by hand, so CI always
gates the tag.

## Flow

1. Make sure `## [Unreleased]` in `CHANGELOG.md` lists the changes ([Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/) format).
2. On a clean `main` (pulled): `python3 scripts/release.py <major|minor|patch|X.Y.Z> --dry-run` and review the diff.
3. Run it without `--dry-run`. It creates branch `release/vX.Y.Z` with one commit, `chore(release): vX.Y.Z`.
4. Push the branch and open a PR to `main` (the script prints the exact commands). Wait for the `Validate` workflow.
5. After the PR is merged: `git switch main && git pull --ff-only && git tag vX.Y.Z && git push origin vX.Y.Z`.
6. The tag triggers `.github/workflows/release.yml`, which validates the package, builds
   `browser-switcher-X.Y.Z.plasmoid` (a zip of the `package/` directory) plus its `.sha256`,
   and creates the GitHub release with the changelog section as notes.

The script refuses when the tree is dirty, when not on `main`, when the version is invalid
or not greater than the current one, when `[Unreleased]` is empty, or when the branch/tag
already exists. It never pushes, tags or merges.

## Version field

The only version is `KPlugin.Version` in `package/metadata.json` (SemVer string). The script
sets it to `X.Y.Z` and keeps the file's formatting. There is no `package.json` and no integer
version. `release.yml` takes the version from the tag name, so tag `vX.Y.Z` must match the
metadata and the changelog.

## Changelog

`## [Unreleased]` becomes `## [X.Y.Z] - YYYY-MM-DD` and a new empty `## [Unreleased]` is
inserted above it. `release.yml` extracts the notes with an `awk` range from `## [X.Y.Z]` to the
next `## [` heading, which matches the heading the script writes. HTML comments and bare
headings do not count as content.

## Tests

`python3 -m unittest discover -s tests/release` (also run in CI as the `release-tooling` job).
