<picture>
  <source media="(max-width: 640px)" srcset="brand/anysave-narrow.webp" />
  <img src="brand/anysave-hero.webp" width="100%" alt="anysave downloads photos and videos from Instagram, TikTok and Threads. Hover over the media and click the download arrow in the lower-left corner." />
</picture>

# anysave

Save photos and videos from Instagram, TikTok and Threads in desktop Firefox or Zen. No external downloader, analytics or re-encoding.

[Install locally](#install-locally) | [Privacy](PRIVACY.md) | [Release notes](CHANGELOG.md) | [Reproduce the build](BUILD.md)

## How it works

1. Hover over a photo or video, or press Tab to focus the download arrow in the lower-left corner.
2. In a carousel, select the slide you want first. A grid tile saves the first item.
3. Click the arrow or press Enter. A check mark means the browser accepted the download. Check the browser’s downloads list for progress. If an exclamation mark appears, click again to retry.

[![Demo: the download arrow on a sample photo](brand/amo/download.png)](brand/amo/states.png)

## Install locally

This is a development install for Firefox 140+ on desktop and compatible Zen versions. An unsigned build only lasts until the browser restarts.

1. Download and unpack the source. Open `about:debugging#/runtime/this-firefox` and remove any previous temporary copy of anysave or ZenSave.
2. Choose **Load Temporary Add-on…** and select `extension/manifest.json` or a locally built `build/anysave.xpi`.
3. Allow access on the sites you want to use and reload their tabs. The extension has no toolbar popup.

## Quality and limits

The extension compares matching Instagram metadata, displayed media and responsive image sources. It prefers uncropped images, ranks by pixel count, and uses bitrate to break ties. It checks missing dimensions when multiple candidates compete. Direct MP4s are preferred for equivalent tracks. When a higher-ranked compatible single-file DASH rendition requires separate audio, anysave combines the compressed tracks locally without re-encoding. This runs in memory; if it fails, a progressive MP4 may be used instead. No upscaling. Instagram may publish only a reduced copy, not the original upload.

Posts, carousels, Reels, grid tiles and profile pictures are supported where the page exposes a suitable file. Story and Highlight support is experimental: open the active item in the viewer. Identification requires a matching story ID, a matching displayed asset or a direct media URL. A blob alone is insufficient. These paths have fixture coverage, not signed-in verification. Live broadcasts, direct messages, encrypted content and multi-segment streaming playlists are not supported. Use only for content you have permission to save.

## Privacy

anysave runs on instagram.com, tiktok.com, threads.com and threads.net, including their www sites. When you choose Download, it may request the selected post and media from the site and its media servers. These requests can include post IDs, media URLs and applicable browser cookies. Firefox requires the `cookies` permission to use the source tab’s container for downloads. anysave does not read or change cookie values. Nothing is sent to the developer. See the [privacy policy](PRIVACY.md).

## TikTok

Open a video or use the For You feed. The button appears above the caption. Video variants are matched by post ID, then ranked by pixel count and bitrate. A higher-resolution rendition may use HEVC. If a URL fails or returns HTML, the next candidate is tried. Files are buffered locally and saved without transcoding. For photo posts the selected image is matched by its URL or slide index; grid tiles use the first image. Photo and grid support is experimental. Login, age prompts, CAPTCHA and unavailable posts can prevent guest use. Complete site prompts normally. This extension does not manage accounts or dismiss prompts.

## Threads

Click the arrow on a native photo or video, including individual carousel slides. The extension matches the nearest post link and uses the displayed asset or cover to identify carousel entries. The same quality ranking and lossless track merging as on Instagram apply. External link previews, text-only posts and unidentifiable slides are not supported. Guest prompts may block interaction.

## Build and verify

To build the unsigned XPI with Python 3.11+ alone, run `python3 scripts/build.py`. The output is `build/anysave.xpi`. `npm run build` runs the same command. Neither requires uv or downloads dependencies.

For development, use Node 22.22.2 or newer in the 22.x line, 24.15.0 or newer in the 24.x line, or Node 26+, with npm, [uv](https://docs.astral.sh/uv/), ffmpeg with libx264 and AAC, and ffprobe.

```sh
npm ci --ignore-scripts
uv sync --locked
npm run check
```

uv manages `.venv/` from `pyproject.toml` and `uv.lock`. No manual activation is needed. `npm run lint` rejects comments in JavaScript, CSS and Python, including lint suppression directives. Keep explanations in the documentation. Use `npm run format` to apply formatting and Stylelint fixes. `npm run check` runs ESLint and Stylelint with zero warnings allowed, Ruff, formatting checks, Node and Python unit tests, and a fresh build.

### Code map

- `extension/manifest.json` defines script order. Each adapter in `extension/sites/` supplies `frameFor`, `overlayLayout` and `downloadMedia` to the shared overlay. Keep the corresponding script globals in `eslint.config.mjs` and the allowed origins in `extension/background/` in sync.
- `extension/shared/` handles media selection. `extension/ui/` implements the [button and layout rules](DESIGN.md). `extension/assets/` contains the extension icon; `brand/` contains README artwork.
- `extension/vendor/` contains the generated mux bundle and license. Edit `vendor-src/` and rebuild with `(cd vendor-src && npm ci --ignore-scripts && npm run build)`. `npm run check:vendor` rebuilds in a temporary directory and compares both files without changing the working copy.

### Browser tests

Install geckodriver and either Firefox or Zen. Set `ZEN_BIN` to the browser executable; the default is Zen on macOS. `npm run test:firefox` rebuilds the XPI, installs it temporarily in an isolated browser profile, checks its ID and tests media selection, button states and positioning without relying on public posts. A separate disposable copy maps the three site routes and media requests to a loopback server. The test clicks the real button in separate Firefox containers and checks each downloaded filename and the synthetic session marker in its contents. This verifies the handoff, not live site compatibility or video playback. Run browser tests without Python optimization.

Optional network checks use the latest local build. Run `npm run build` first if the source changed. Public posts, CDN availability and guest prompts can affect these checks.

| Command                                                  | Coverage                                                                                |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `uv run --locked python tests/firefox/zen.py`            | Instagram posts, carousels, profile photo and DASH pairing. One sample is about 270 MB. |
| `uv run --locked python tests/firefox/threads.py`        | Threads photos, carousel, video with audio, viewer and multi-post selection.            |
| `uv run --locked python tests/firefox/tiktok_fixture.py` | Public TikTok sample replayed locally with a test image in a disposable fixture build.  |
| `uv run --locked python tests/firefox/tiktok.py`         | Live TikTok click and download.                                                         |

### Local release archives

For a new release, choose an unused version in `extension/manifest.json` and update the [changelog](CHANGELOG.md). `npm run release` runs the standard checks and local browser tests, then checks the bundled library against the sources in the final snapshot before writing `dist/anysave-<version>.xpi` and `dist/anysave-<version>-source.zip` from one snapshot. If either name exists, packaging refuses to replace it. The command does not sign, publish or commit anything. Keep a backup of `dist/` outside the working tree: Git ignores local releases.

## License and support

[Mozilla Public License 2.0](LICENSE). The same license covers [Mediabunny](extension/vendor/MUX-LICENSE.txt). Source code for the bundled script and its build instructions are in [BUILD.md](BUILD.md). This project is independent of Mozilla, Meta, TikTok and Zen.

See [contributing](CONTRIBUTING.md) for bug reports and changes, or [security](SECURITY.md) for private reports.
