import subprocess
import sys
import tokenize
from pathlib import Path

files = subprocess.check_output(["ruff", "check", "--show-files", "."], text=True)
failed = False
for path in map(Path, files.splitlines()):
    if path.suffix not in {".py", ".pyi"}:
        continue
    with path.open("rb") as source:
        for token in tokenize.tokenize(source.readline):
            if token.type == tokenize.COMMENT:
                line, column = token.start
                print(
                    f"{path.relative_to(Path.cwd())}:{line}:{column + 1}: Comments are not allowed"
                )
                failed = True
sys.exit(int(failed))
