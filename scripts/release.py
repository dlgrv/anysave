import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, BadZipFile, ZipFile, ZipInfo

from build import CHROME, FIREFOX, package_files

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
SOURCES = (
    ".gitignore",
    ".prettierignore",
    ".prettierrc.json",
    ".stylelintrc.json",
    "BUILD.md",
    "CHANGELOG.md",
    "CONTRIBUTING.md",
    "DESIGN.md",
    "LICENSE",
    "PRIVACY.md",
    "README.md",
    "SECURITY.md",
    "brand/amo/download.png",
    "brand/amo/states.png",
    "brand/anysave-hero.webp",
    "brand/anysave-narrow.webp",
    "eslint.config.mjs",
    "package-lock.json",
    "package.json",
    "pyproject.toml",
    "scripts/build.py",
    "scripts/check-vendor.mjs",
    "scripts/no-css-comments.mjs",
    "scripts/no_python_comments.py",
    "scripts/release.py",
    "tests/loopback.py",
    "uv.lock",
    "vendor-src/build.mjs",
    "vendor-src/mux.mjs",
    "vendor-src/package-lock.json",
    "vendor-src/package.json",
)


def copy_source(snapshot, name):
    path = ROOT / name
    if not path.is_relative_to(ROOT) or path.resolve() != path or not path.is_file():
        raise ValueError(f"Invalid source file: {name}")
    target = snapshot / name
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(path, target)
    return target


def copy_sources(snapshot, manifest):
    for name in SOURCES:
        copy_source(snapshot, name)
    for pattern in (
        "tests/firefox/*.py",
        "tests/chrome/*.py",
        "tests/unit/*.test.cjs",
        "tests/unit/test_*.py",
    ):
        for path in ROOT.glob(pattern):
            if not path.is_symlink() and not path.name.startswith("."):
                copy_source(snapshot, path.relative_to(ROOT))
    firefox, chrome = package_files(manifest)
    for name in firefox | chrome:
        if Path(name).is_absolute() or ".." in Path(name).parts:
            raise ValueError(f"Invalid extension file: {name}")
        copy_source(snapshot, Path("extension") / name)


def verify_build(snapshot, package):
    local = ROOT / package
    if local.resolve() != local:
        raise ValueError(f"Invalid local build: {package}")
    if local.exists():
        with ZipFile(local) as tested, ZipFile(snapshot / package) as built:
            if sorted(tested.namelist()) != sorted(built.namelist()) or any(
                tested.read(name) != built.read(name) for name in built.namelist()
            ):
                raise ValueError(f"Release differs from {package}; rebuild and test again")


def publish(artifacts):
    DIST.mkdir(exist_ok=True)
    directory = os.open(DIST, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    linked = []
    try:
        for staged, target in artifacts:
            os.link(staged, target.name, dst_dir_fd=directory)
            linked.append((staged, target))
    except OSError:
        for staged, target in reversed(linked):
            try:
                published = os.stat(target.name, dir_fd=directory, follow_symlinks=False)
                if os.path.samestat(published, staged.stat()):
                    os.unlink(target.name, dir_fd=directory)
            except FileNotFoundError:
                continue
        raise
    finally:
        os.close(directory)


def release():
    with TemporaryDirectory(dir=ROOT) as temp:
        snapshot = Path(temp) / "anysave"
        manifest = json.loads(copy_source(snapshot, "extension/manifest.json").read_bytes())
        version = manifest.get("version")
        if not isinstance(version, str) or not re.fullmatch(r"[0-9]+(?:\.[0-9]+){0,3}", version):
            raise ValueError("Invalid manifest version")
        archive = Path(temp) / f"anysave-{version}-source.zip"
        artifacts = (
            (snapshot / FIREFOX, DIST / f"anysave-{version}.xpi"),
            (snapshot / CHROME, DIST / f"anysave-{version}-chrome.zip"),
            (archive, DIST / archive.name),
        )
        if DIST.is_symlink():
            raise ValueError("Refusing symlinked dist directory")
        for _, path in artifacts:
            if path.exists() or path.is_symlink():
                raise FileExistsError(f"Refusing to overwrite {path.name}")

        copy_sources(snapshot, manifest)
        subprocess.run(["node", "scripts/check-vendor.mjs"], cwd=snapshot, check=True)
        with ZipFile(archive, "x") as output:
            for path in sorted(snapshot.rglob("*")):
                if path.is_file():
                    info = ZipInfo(path.relative_to(temp).as_posix())
                    output.writestr(info, path.read_bytes(), compress_type=ZIP_DEFLATED)
        subprocess.run([sys.executable, "scripts/build.py"], cwd=snapshot, check=True)
        verify_build(snapshot, FIREFOX)
        verify_build(snapshot, CHROME)
        publish(artifacts)
        print("Released " + ", ".join(path.name for _, path in artifacts))


if __name__ == "__main__":
    try:
        release()
    except (OSError, ValueError, BadZipFile, subprocess.CalledProcessError) as error:
        sys.exit(f"Release failed: {error}")
