"""Writes the SBOMs of a release, in SPDX JSON (run by .github/workflows/release.yml, needs Syft).

One file for each published image and platform: what the image holds (Alpine packages, Node.js, npm packages).
And one for the sources, read from pnpm-lock.yaml: every npm package, including those the images no longer
show because the build bundles them into the frontends (Svelte, SvelteKit...), and the build tools.

Usage: python .github/scripts/sbom.py <version> <folder> [--registry ghcr.io/arcanexus] [--source-only]
Exits with 1 when an SBOM lacks a package it must have: an empty inventory is worse than none.
"""

import argparse
import json
import os
import subprocess
import sys
from pathlib import Path

from release import APPS, REPO

ROOT = Path(__file__).resolve().parents[2]
PLATFORMS = ("linux/amd64", "linux/arm64")
# What each inventory must list, as package URL prefixes
IN_IMAGES = ("pkg:apk/alpine/musl@", "pkg:generic/node@", "pkg:npm/")
IN_SOURCES = ("pkg:npm/svelte@", "pkg:npm/%40sveltejs/kit@", "pkg:npm/fastify@")


def missing(sbom: dict, expected: tuple[str, ...]) -> list[str]:
    """The expected package URL prefixes that no package of the SBOM has."""
    purls = [
        ref["referenceLocator"]
        for package in sbom.get("packages", [])
        for ref in package.get("externalRefs", [])
        if ref["referenceType"] == "purl"
    ]
    return [prefix for prefix in expected if not any(purl.startswith(prefix) for purl in purls)]


def scan(target: str, name: str, version: str, out: Path, expected: tuple[str, ...], *options: str) -> None:
    syft = os.environ.get("SYFT", "syft")
    command = [syft, "scan", target, "--source-name", name, "--source-version", version, "-o", f"spdx-json={out}"]
    subprocess.run([*command, "--quiet", *options], cwd=ROOT, check=True)
    sbom = json.loads(out.read_text())
    if absent := missing(sbom, expected):
        raise ValueError(f"{out.name}: no package {', '.join(absent)}")
    print(f"{out.name}: {len(sbom['packages'])} packages")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("version", help="version of the images, without the v of the tag")
    parser.add_argument("folder", type=Path)
    parser.add_argument("--registry", default=f"ghcr.io/{REPO.split('/')[0].lower()}")
    parser.add_argument("--source-only", action="store_true", help="only the sources: no published image needed")
    args = parser.parse_args(argv)
    folder = args.folder.resolve()
    folder.mkdir(parents=True, exist_ok=True)
    version = args.version
    try:
        out = folder / f"wishalia-{version}-sources.spdx.json"
        scan("file:pnpm-lock.yaml", "wishalia", version, out, IN_SOURCES)
        for app in () if args.source_only else APPS:
            image = f"{args.registry}/wishalia-{app}"
            for platform in PLATFORMS:
                out = folder / f"wishalia-{app}-{version}-{platform.replace('/', '-')}.spdx.json"
                scan(f"registry:{image}:{version}", image, version, out, IN_IMAGES, "--platform", platform)
    except (ValueError, subprocess.CalledProcessError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
