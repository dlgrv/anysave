import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

root = Path(__file__).resolve().parents[1]
source = root / "extension"
manifest = json.loads((source / "manifest.json").read_text())
files = {
    "manifest.json",
    "vendor/MUX-LICENSE.txt",
    *manifest["icons"].values(),
    *manifest["background"]["scripts"],
}
for group in manifest["content_scripts"]:
    files.update(group["js"], group["css"])

for name in files:
    path = source / name
    if not path.is_file() or path.resolve() != path or not path.is_relative_to(source):
        raise ValueError(f"Invalid extension file: {name}")

output = root / "build" / "anysave.xpi"
output.parent.mkdir(exist_ok=True)
with ZipFile(output, "w", ZIP_DEFLATED) as archive:
    for name in sorted(files):
        archive.writestr(ZipInfo(name), (source / name).read_bytes(), compress_type=ZIP_DEFLATED)
print(f"Built {output.relative_to(root)} ({len(files)} files)")
