# Reproduce the Firefox and Chrome packages

Unpack the source ZIP and run these commands from `anysave/`, the directory containing this file. Use a POSIX shell, Node.js 22.23.1, npm 10.9.8 and Python 3.11+ (no Python dependencies). The first command group downloads locked packages from the public npm registry. No account, signing keys, browser, global npm tools or other services are needed.

```sh
(cd vendor-src && npm ci --ignore-scripts --no-audit --no-fund && npm run build) &&
  python3 scripts/build.py
```

The first step **replaces** both generated files in `extension/vendor/`. It does not use the bundled copy as input. The entry point is `vendor-src/mux.mjs`; `vendor-src/build.mjs` bundles it with [Mediabunny 1.66.8](https://registry.npmjs.org/mediabunny/-/mediabunny-1.66.8.tgz) using esbuild 0.28.2. The result is a minified classic script for the background context. The accompanying license includes the upstream URL and MPL-2.0 text. Only this script is bundled. See the [upstream project](https://github.com/Vanilagy/mediabunny) and `vendor-src/package-lock.json` for provenance and integrity hashes.

The Python step writes `build/anysave.xpi` for Firefox and Zen and `build/anysave-chrome.zip` for Chrome. Both use the version and content scripts in `extension/manifest.json`. The Chrome build replaces Firefox settings, icons and background scripts with Chrome permissions, PNG icons, a service worker and an offscreen document. Chrome 148+ supports sending local media blobs using structured cloning.

Both packages use sorted paths and fixed ZIP timestamps. To compare a submission with a rebuild, compare the uncompressed contents, not ZIP metadata or a store signature. For Chrome, substitute the submitted ZIP and `build/anysave-chrome.zip` below:

```sh
python3 - /path/to/submitted.xpi <<'PY'
import sys
from zipfile import ZipFile

with ZipFile(sys.argv[1]) as submitted, ZipFile('build/anysave.xpi') as rebuilt:
    if sorted(submitted.namelist()) != sorted(rebuilt.namelist()):
        sys.exit('Package entry lists differ')
    for name in rebuilt.namelist():
        if submitted.read(name) != rebuilt.read(name):
            sys.exit(f'Package entry differs: {name}')
    print('All package entries match')
PY
```

For a non-destructive comparison against the checked-in vendor files, run `npm run check:vendor` before rebuilding. See [README](README.md) for the optional test suite.
