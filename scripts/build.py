import json
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "extension"
FIREFOX = Path("build/anysave.xpi")
CHROME = Path("build/anysave-chrome.zip")
ICONS = {str(size): f"chrome/icon-{size}.png" for size in (16, 32, 48, 128)}
WORKER = "chrome/worker.js"


def package_files(manifest):
    common = {"vendor/MUX-LICENSE.txt", *manifest["background"]["scripts"]}
    common.remove("background/firefox.js")
    for group in manifest["content_scripts"]:
        common.update(group["js"], group["css"])
    firefox = {*common, "background/firefox.js", *manifest["icons"].values()}
    chrome = {*common, WORKER, "chrome/offscreen.html", "chrome/offscreen.js", *ICONS.values()}
    return firefox, chrome


def chrome_manifest(manifest):
    chrome = manifest.copy()
    del chrome["browser_specific_settings"]
    chrome.update(
        minimum_chrome_version="148",
        message_serialization="structured_clone",
        icons=ICONS,
        incognito="split",
        permissions=["downloads", "offscreen"],
        background={"service_worker": WORKER},
    )
    return (json.dumps(chrome, indent=2) + "\n").encode()


def read_source(name):
    path = SOURCE / name
    if Path(name).is_absolute() or path.resolve() != path or not path.is_file():
        raise ValueError(f"Invalid extension file: {name}")
    return path.read_bytes()


def build():
    original = read_source("manifest.json")
    manifest = json.loads(original)
    firefox, chrome = package_files(manifest)
    sources = {name: read_source(name) for name in firefox | chrome}
    outputs = ((FIREFOX, firefox, original), (CHROME, chrome, chrome_manifest(manifest)))
    directory = ROOT / "build"
    if directory.is_symlink():
        raise ValueError("Refusing symlinked build directory")
    directory.mkdir(exist_ok=True)
    with TemporaryDirectory(dir=directory) as temp:
        for output, files, data in outputs:
            with ZipFile(Path(temp) / output.name, "x") as archive:
                for name in sorted(files | {"manifest.json"}):
                    content = data if name == "manifest.json" else sources[name]
                    archive.writestr(ZipInfo(name), content, compress_type=ZIP_DEFLATED)
        for output, files, _ in outputs:
            (Path(temp) / output.name).replace(ROOT / output)
            print(f"Built {output} ({len(files) + 1} files)")


if __name__ == "__main__":
    build()
