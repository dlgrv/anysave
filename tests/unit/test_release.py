import json
import os
import shutil
import subprocess
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[2]


class ReleaseTest(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(TemporaryDirectory())).resolve()
        self.dist = self.root / "dist"
        self.xpi = self.dist / "anysave-1.2.3.xpi"
        self.source = self.dist / "anysave-1.2.3-source.zip"
        self.local = self.root / "build/anysave.xpi"
        self.manifest = self.root / "extension/manifest.json"
        self.build = self.root / "scripts/build.py"
        self.build.parent.mkdir()
        for name in ("build.py", "release.py", "check-vendor.mjs"):
            shutil.copyfile(ROOT / "scripts" / name, self.build.parent / name)
        self.files = [
            ".gitignore",
            ".prettierignore",
            ".prettierrc.json",
            ".stylelintrc.json",
            "README.md",
            "BUILD.md",
            "CHANGELOG.md",
            "CONTRIBUTING.md",
            "DESIGN.md",
            "LICENSE",
            "PRIVACY.md",
            "SECURITY.md",
            "brand/amo/download.png",
            "brand/amo/states.png",
            "brand/anysave-hero.webp",
            "brand/anysave-narrow.webp",
            "eslint.config.mjs",
            "package.json",
            "package-lock.json",
            "pyproject.toml",
            "scripts/no-css-comments.mjs",
            "scripts/no_python_comments.py",
            "uv.lock",
            "tests/firefox/zen.py",
            "tests/unit/media.test.cjs",
            "tests/unit/test_release.py",
            "vendor-src/build.mjs",
            "vendor-src/mux.mjs",
            "vendor-src/package.json",
            "vendor-src/package-lock.json",
            "extension/vendor/MUX-LICENSE.txt",
            "extension/vendor/mux.js",
            "extension/test.js",
        ]
        for name in self.files:
            path = self.root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(name)
        (self.root / "package.json").write_text("{}")
        self.vendor = self.root / "vendor-src"
        (self.vendor / "package.json").write_text('{"scripts":{"build":"node build.mjs"}}')
        (self.vendor / "package-lock.json").write_text('{"lockfileVersion":3,"packages":{"":{}}}')
        (self.vendor / "mux.mjs").write_text("extension/vendor/mux.js")
        (self.vendor / "build.mjs").write_text(
            "import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs'\n"
            "mkdirSync('../extension/vendor', { recursive: true })\n"
            "copyFileSync('mux.mjs', '../extension/vendor/mux.js')\n"
            "writeFileSync('../extension/vendor/MUX-LICENSE.txt', 'extension/vendor/MUX-LICENSE.txt')\n"
        )
        self.manifest.write_text(
            json.dumps(
                {
                    "version": "1.2.3",
                    "icons": {},
                    "background": {"scripts": ["vendor/mux.js", "test.js"]},
                    "content_scripts": [],
                }
            )
        )

    def release(self):
        return subprocess.run(
            [sys.executable, "scripts/release.py"],
            cwd=self.root,
            env={**os.environ, "npm_config_offline": "true"},
            capture_output=True,
            text=True,
            check=False,
        )

    def test_either_existing_artifact_blocks_the_build(self):
        self.dist.mkdir()
        marker = self.root / "built"
        self.build.write_text(f"from pathlib import Path\nPath({str(marker)!r}).touch()\n")
        for target in (self.xpi, self.source):
            with self.subTest(target=target.name):
                target.write_bytes(b"published")
                result = self.release()
                self.assertNotEqual(result.returncode, 0)
                self.assertIn(target.name, result.stderr)
                self.assertEqual(target.read_bytes(), b"published")
                self.assertEqual(list(self.dist.iterdir()), [target])
                self.assertFalse(marker.exists())
                target.unlink()

    def test_late_conflict_preserves_other_writer_and_leaves_no_partial_release(self):
        self.dist.mkdir()
        with self.build.open("a") as script:
            script.write(f"\nPath({str(self.source)!r}).write_bytes(b'concurrent')\n")
        result = self.release()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(self.source.name, result.stderr)
        self.assertEqual(self.source.read_bytes(), b"concurrent")
        self.assertEqual(list(self.dist.iterdir()), [self.source])

    def test_invalid_version_never_reaches_build(self):
        manifest = json.loads(self.manifest.read_text())
        for version in ("1/../other", "1..2", 123):
            with self.subTest(version=version):
                self.manifest.write_text(json.dumps({**manifest, "version": version}))
                result = self.release()
                self.assertNotEqual(result.returncode, 0)
                self.assertIn("version", result.stderr)
                self.assertFalse(list(self.dist.glob("*")))

    def test_refuses_symlinked_output_directory(self):
        outside = self.root / "outside"
        outside.mkdir()
        self.dist.symlink_to(outside, target_is_directory=True)
        result = self.release()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("dist", result.stderr)
        self.assertFalse(list(outside.iterdir()))

    def test_does_not_follow_dist_symlink_created_during_build(self):
        outside = self.root / "outside"
        outside.mkdir()
        with self.build.open("a") as script:
            script.write(f"\nPath({str(self.dist)!r}).symlink_to({str(outside)!r})\n")
        result = self.release()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("dist", result.stderr)
        self.assertFalse(list(outside.iterdir()))

    def test_refuses_symlinked_required_input(self):
        path = self.root / "extension/test.js"
        path.unlink()
        path.symlink_to(self.root / "README.md")
        result = self.release()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("test.js", result.stderr)
        self.assertFalse(list(self.dist.glob("*")))

    def local_build(self):
        self.local.parent.mkdir()
        with ZipFile(self.local, "w") as archive:
            for name in ("test.js", "manifest.json", "vendor/MUX-LICENSE.txt", "vendor/mux.js"):
                archive.write(self.root / "extension" / name, name)
        return self.local.read_bytes()

    def test_stale_vendor_source_blocks_release_even_when_local_build_matches(self):
        before = self.local_build()
        (self.vendor / "mux.mjs").write_text("changed")
        result = self.release()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("extension/vendor/mux.js", result.stderr)
        self.assertEqual(self.local.read_bytes(), before)
        self.assertFalse(list(self.dist.glob("*")))

    def test_vendor_build_cannot_depend_on_unshipped_source(self):
        (self.vendor / "local-only.mjs").touch()
        with (self.vendor / "build.mjs").open("a") as script:
            script.write("import './local-only.mjs'\n")
        result = self.release()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("local-only.mjs", result.stderr)
        self.assertFalse(list(self.dist.glob("*")))

    def test_stale_build_blocks_release_without_modifying_it(self):
        before = self.local_build()
        (self.root / "extension/test.js").write_text("changed")
        result = self.release()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("build/anysave.xpi", result.stderr)
        self.assertEqual(self.local.read_bytes(), before)
        self.assertFalse(list(self.dist.glob("*")))

    def test_same_build_with_different_zip_metadata_is_accepted(self):
        before = self.local_build()
        result = self.release()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.local.read_bytes(), before)
        self.assertNotEqual(self.xpi.read_bytes(), before)

    def test_release_builds_both_archives_from_the_same_snapshot(self):
        for name in (
            ".env",
            "brand/preview.png",
            "tests/unit/key.pem",
            "extension/private.js",
            "node_modules/module.js",
            "vendor-src/node_modules/module.mjs",
            "dist/old.xpi",
        ):
            path = self.root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.touch()
        (self.root / "tests/unit/link.test.cjs").symlink_to(self.root / ".env")
        original = self.root / "extension/test.js"
        with self.build.open("a") as script:
            script.write(f"\nPath({str(original)!r}).write_text('changed')\n")
        result = self.release()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertFalse(self.local.exists())
        self.assertEqual(original.read_text(), "changed")
        with ZipFile(self.source) as source, ZipFile(self.xpi) as xpi:
            expected = [
                *self.files,
                "extension/manifest.json",
                "scripts/build.py",
                "scripts/release.py",
                "scripts/check-vendor.mjs",
            ]
            self.assertCountEqual(source.namelist(), [f"anysave/{name}" for name in expected])
            self.assertCountEqual(
                xpi.namelist(),
                ["test.js", "manifest.json", "vendor/MUX-LICENSE.txt", "vendor/mux.js"],
            )
            self.assertEqual(xpi.read("test.js"), b"extension/test.js")
            for name in xpi.namelist():
                self.assertEqual(xpi.read(name), source.read(f"anysave/extension/{name}"))
