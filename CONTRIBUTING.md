# Contributing to anysave

Search existing issues before opening a bug report or feature request. For vulnerabilities, follow the [security policy](SECURITY.md) instead.

## Local checks

Use Node.js 24.15+ in the 24.x series, npm, Python 3.11+, uv, FFmpeg with libx264 and AAC, and ffprobe. From the repository root, run:

```sh
npm ci --ignore-scripts
uv sync --locked
npm run check && npm run check:vendor
```

For browser changes, run `npm run test:firefox` with geckodriver and desktop Firefox or Zen installed. Set `ZEN_BIN` to the browser executable if needed. Run `npm run test:chrome` with OpenSSL, `CHROME_BIN` pointing to Chrome for Testing 148+ and `CHROMEDRIVER` pointing to its matching driver. Both suites use temporary profiles and synthetic posts.

## Pull requests

- Keep each change focused. Describe the behavior before and after, and list the checks you ran.
- Add a regression test for a bug fix. Use synthetic fixtures, not captured sessions or private media.
- Explain design decisions in documentation. The linter rejects comments in JavaScript, CSS and Python.
- Edit `vendor-src/` rather than the generated files. Rebuild with `(cd vendor-src && npm ci --ignore-scripts && npm run build)` before running the checks.
