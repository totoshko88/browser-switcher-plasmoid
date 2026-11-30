#!/usr/bin/env python3
"""Prepare a release: bump versions, date the changelog, commit on a release branch.

    python3 scripts/release.py <major|minor|patch|X.Y.Z> [--dry-run] [--date YYYY-MM-DD]

The script only touches the local repository. It never pushes, tags or merges;
it prints the commands to do that by hand, so the PR (and its CI) always gates
the tag.

Version file: package/metadata.json, `"KPlugin": {"Version": "X.Y.Z"}` (KDE Plasma 6).
It is the single source of truth for the SemVer string; there is no package.json
and no integer version.

Edits are made on the raw text, so JSON formatting is preserved.

CHANGELOG.md follows Keep a Changelog 1.1.0: `## [Unreleased]` becomes
`## [X.Y.Z] - YYYY-MM-DD` and a fresh empty Unreleased section is added above it.
`[Unreleased]:` / `[X.Y.Z]:` compare links at the bottom are updated when the
file uses them. The release workflow extracts the notes for a tag with
`awk '/^## \\[X.Y.Z\\]/{f=1;next} /^## \\[/{f=0} f'`, which matches this heading.
"""

from __future__ import annotations

import argparse
import difflib
import json
import re
import subprocess
import sys
from datetime import date
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
BASE_BRANCH = "main"

SEMVER_RE = re.compile(
    r"^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)"
    r"(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?"
    r"(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$"
)
PLAIN_RE = re.compile(r"^(\d+)\.(\d+)\.(\d+)$")
UNRELEASED_RE = re.compile(r"^## \[Unreleased\][ \t]*\n", re.MULTILINE | re.IGNORECASE)
NEXT_SECTION_RE = re.compile(r"^(?:## |\[[^\]]+\]: )", re.MULTILINE)


class ReleaseError(Exception):
    pass


# --------------------------------------------------------------------------- #
# Pure functions (unit-tested)
# --------------------------------------------------------------------------- #


def bump_version(current: str, spec: str) -> str:
    """Return the next version for `spec` (major|minor|patch|X.Y.Z)."""
    if spec in ("major", "minor", "patch"):
        m = PLAIN_RE.match(current)
        if not m:
            raise ReleaseError(f"cannot {spec}-bump non-plain version {current!r}; pass X.Y.Z")
        major, minor, patch = (int(x) for x in m.groups())
        if spec == "major":
            return f"{major + 1}.0.0"
        if spec == "minor":
            return f"{major}.{minor + 1}.0"
        return f"{major}.{minor}.{patch + 1}"
    spec = spec[1:] if spec.startswith("v") else spec
    if not SEMVER_RE.match(spec):
        raise ReleaseError(f"{spec!r} is not a valid SemVer version")
    if "+" in spec:
        raise ReleaseError("build metadata (+...) is not supported in release versions")
    if semver_key(spec) <= semver_key(current):
        raise ReleaseError(f"{spec} is not greater than the current version {current}")
    return spec


def semver_key(v: str) -> tuple:
    """Sort key following SemVer precedence (pre-release sorts before release)."""
    m = SEMVER_RE.match(v)
    if not m:
        raise ReleaseError(f"{v!r} is not a valid SemVer version")
    core = tuple(int(x) for x in m.groups()[:3])
    pre = m.group(4)
    if pre is None:
        return core, (1,)
    ids = tuple((0, int(p), "") if p.isdigit() else (1, 0, p) for p in pre.split("."))
    return core, (0, ids)


VERSION_RE = re.compile(r'("Version"\s*:\s*")[^"]*(")')  # KPlugin.Version


def bump_json_text(text: str, new: str) -> str:
    """Set KPlugin.Version in a metadata.json document, keeping its formatting."""
    m = VERSION_RE.search(text)
    if not m:
        return text
    return text[: m.start()] + f"{m.group(1)}{new}{m.group(2)}" + text[m.end() :]


def read_json_versions(text: str) -> list[str]:
    """KPlugin.Version of a metadata.json document, as a 0- or 1-item list."""
    kplugin = json.loads(text).get("KPlugin")
    if isinstance(kplugin, dict) and isinstance(kplugin.get("Version"), str):
        return [kplugin["Version"]]
    return []


def unreleased_body(text: str) -> str | None:
    """Text of the Unreleased section, or None when there is no such section."""
    m = UNRELEASED_RE.search(text)
    if not m:
        return None
    n = NEXT_SECTION_RE.search(text, m.end())
    return text[m.end() : n.start() if n else len(text)]


def has_content(body: str) -> bool:
    """True when the section holds anything besides headings, blanks and comments."""
    body = re.sub(r"<!--.*?-->", "", body, flags=re.DOTALL)
    return any(ln.strip() and not ln.lstrip().startswith("#") for ln in body.splitlines())


def release_changelog(text: str, version: str, day: str) -> str:
    """Turn `## [Unreleased]` into `## [version] - day` and add a fresh Unreleased."""
    body = unreleased_body(text)
    if body is None:
        raise ReleaseError("CHANGELOG.md has no '## [Unreleased]' section")
    if not has_content(body):
        raise ReleaseError("the [Unreleased] section of CHANGELOG.md is empty")
    if re.search(rf"^## \[{re.escape(version)}\]", text, re.MULTILINE):
        raise ReleaseError(f"CHANGELOG.md already has a [{version}] section")
    text = UNRELEASED_RE.sub(f"## [Unreleased]\n\n## [{version}] - {day}\n", text, count=1)
    return _update_links(text, version)


def _update_links(text: str, version: str) -> str:
    """Refresh Keep-a-Changelog compare links, if the file uses them."""
    m = re.search(r"^\[Unreleased\]: (\S+?)/compare/(\S+?)\.\.\.(\S+)$", text, re.MULTILINE)
    if not m:
        return text
    base, prev = m.group(1), m.group(2)
    new_links = (
        f"[Unreleased]: {base}/compare/v{version}...HEAD\n"
        f"[{version}]: {base}/compare/{prev}...v{version}"
    )
    return text[: m.start()] + new_links + text[m.end() :]


# --------------------------------------------------------------------------- #
# Repository I/O
# --------------------------------------------------------------------------- #


def git(*args: str, check: bool = True) -> str:
    r = subprocess.run(["git", *args], cwd=REPO, text=True, capture_output=True)
    if check and r.returncode != 0:
        raise ReleaseError(f"git {' '.join(args)} failed: {r.stderr.strip()}")
    return r.stdout.strip()


def version_files() -> list[Path]:
    return [p for p in [REPO / "package" / "metadata.json"] if p.is_file()]


def current_version(files: list[Path]) -> str:
    versions = {v for f in files for v in read_json_versions(f.read_text(encoding="utf-8"))}
    bad = [v for v in versions if not SEMVER_RE.match(v)]
    if bad:
        raise ReleaseError(f"non-SemVer version in version files: {bad}")
    if not versions:
        raise ReleaseError("no KPlugin.Version found in package/metadata.json")
    return versions.pop()


def check_git_state() -> None:
    if git("status", "--porcelain"):
        raise ReleaseError("working tree is not clean; commit or stash first")
    branch = git("branch", "--show-current")
    if branch != BASE_BRANCH:
        raise ReleaseError(f"not on {BASE_BRANCH} (on {branch or 'detached HEAD'})")


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Prepare a release commit on a release/vX.Y.Z branch.")
    ap.add_argument("version", help="major | minor | patch | X.Y.Z")
    ap.add_argument("--dry-run", action="store_true", help="print the diff, change nothing")
    ap.add_argument("--date", help="release date YYYY-MM-DD (default: today)")
    args = ap.parse_args(argv)

    try:
        day = date.fromisoformat(args.date).isoformat() if args.date else date.today().isoformat()
        check_git_state()
        files = version_files()
        current = current_version(files)
        new = bump_version(current, args.version)
        branch = f"release/v{new}"
        if git("branch", "--list", branch) or git("tag", "--list", f"v{new}"):
            raise ReleaseError(f"branch or tag {branch} / v{new} already exists")

        edits: list[tuple[Path, str, str]] = []
        for f in files:
            old = f.read_text(encoding="utf-8")
            updated = bump_json_text(old, new)
            if updated == old:
                continue
            if new not in read_json_versions(updated):
                raise ReleaseError(f"failed to update {f.relative_to(REPO)} consistently")
            edits.append((f, old, updated))
        cl = REPO / "CHANGELOG.md"
        old_cl = cl.read_text(encoding="utf-8")
        edits.append((cl, old_cl, release_changelog(old_cl, new, day)))
    except (ReleaseError, ValueError, json.JSONDecodeError) as e:
        print(f"error: {e}", file=sys.stderr)
        return 1

    if args.dry_run:
        for f, old, updated in edits:
            rel = str(f.relative_to(REPO))
            sys.stdout.writelines(
                difflib.unified_diff(
                    old.splitlines(True), updated.splitlines(True), f"a/{rel}", f"b/{rel}"
                )
            )
        print(f"\n(dry run) {current} -> {new}; nothing written.")
        return 0

    try:
        git("switch", "-c", branch)
        for f, _, updated in edits:
            f.write_text(updated, encoding="utf-8")
        git("add", *[str(f.relative_to(REPO)) for f, _, _ in edits])
        git("commit", "-m", f"chore(release): v{new}")
    except ReleaseError as e:
        print(f"error: {e}", file=sys.stderr)
        return 1

    print(
        f"Release commit created on {branch} ({current} -> {new}). Next, by hand:\n\n"
        f"  git push -u origin {branch}\n"
        f"  gh pr create --base {BASE_BRANCH} --title 'chore(release): v{new}' --fill\n"
        f"  # after the PR is merged:\n"
        f"  git switch {BASE_BRANCH} && git pull --ff-only\n"
        f"  git tag v{new} && git push origin v{new}   # triggers release.yml\n"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
