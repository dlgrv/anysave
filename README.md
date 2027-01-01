# anysave

Save photos and videos from Instagram, TikTok, Threads, Pinterest and X. Your browser downloads the file directly from the site, without an external downloader, analytics or re-encoding.

**[Install for Firefox and Zen](https://addons.mozilla.org/firefox/addon/anysave/)** · [Install locally in Chrome](#chrome-148) · [Privacy](PRIVACY.md) · [Release notes](CHANGELOG.md)

![The download arrow appears in the lower-left corner of a photo.](brand/amo/download.png)

## How it works

1. Hover over a photo or video, or press Tab to focus the download arrow in the lower-left corner.
2. In a carousel, select the slide you want first. A grid tile saves the first item.
3. Click the arrow or press Enter. A check mark means the browser accepted the download. Check the browser’s downloads list for progress. If an exclamation mark appears, hover over it for a code and a suggested action. The same message is available to screen readers.

### If a download fails

| Code | What to do                                                                          |
| ---- | ----------------------------------------------------------------------------------- |
| E01  | Media unavailable. Wait for the post to load and try again.                         |
| E02  | The selection is unclear. Reopen the story or select the slide again.               |
| E03  | The media link expired or is missing. Reload the page.                              |
| E04  | Access denied. Check that you can open the post on the site.                        |
| E05  | Video and audio could not be combined. Try again.                                   |
| E06  | The browser did not confirm the download. Check its downloads list before retrying. |
| E07  | The extension disconnected. Reload the tab.                                         |
| E08  | No supported Story file. Open the story directly and retry.                         |

Before handing a file to the browser, anysave can refresh an Instagram or Threads post with an expired signed media link, or look up a TikTok post again after its media sources fail. It makes at most one post lookup per click. It never automatically resubmits a download after a browser rejection or a missing confirmation. If an update leaves a tab unresponsive, reload that tab.

## Install locally

### Chrome 148+

1. From the repository root, run `python3 scripts/build.py` with Python 3.11+ and extract `build/anysave-chrome.zip` to a folder you can keep. Alternatively, use the Chrome ZIP from a [verified build](#github-actions).
2. Open `chrome://extensions`, turn on **Developer mode** and click **Load unpacked**.
3. Select the extracted folder containing `manifest.json`, not the repository’s `extension/` folder. Reload any open Instagram, TikTok, Threads, Pinterest or X tabs.

### Firefox 140+ and Zen

A temporary install lasts until the browser restarts.

1. Download and unpack the source. Open `about:debugging#/runtime/this-firefox` and remove any previous temporary copy of anysave or ZenSave.
2. Choose **Load Temporary Add-on…** and select `extension/manifest.json` or a locally built `build/anysave.xpi`.
3. Allow access on the sites you want to use and reload their tabs. The extension has no toolbar popup.

## Quality and limits

The extension compares matching Instagram metadata, displayed media and responsive image sources. It prefers uncropped images, ranks by pixel count, and uses bitrate to break ties. It checks missing dimensions when multiple candidates compete. Direct MP4s are preferred for equivalent tracks. When a higher-ranked compatible single-file DASH rendition requires separate audio, anysave combines the compressed tracks locally without re-encoding. This runs in memory; if it fails, a progressive MP4 may be used instead. No upscaling. Instagram may publish only a reduced copy, not the original upload.

Posts, carousels, Reels, grid tiles and profile pictures are supported where the page exposes a suitable file. Story and Highlight support is experimental: open the active item in the viewer. On click, anysave compares the active player, the story ID and the displayed media. When no file is available after five seconds or a link has expired, it can request the same numbered Story page once. It does not guess between conflicting matches. A blob without matching metadata or a usable player source is insufficient. These paths have fixture coverage, not signed-in verification. Live broadcasts, direct messages, encrypted content and multi-segment streaming playlists are not supported. Use only for content you have permission to save.

## Privacy

anysave runs on instagram.com, tiktok.com, threads.com, threads.net, pinterest.com, x.com and twitter.com, including their www sites. When you choose Download, it may request the selected post and media from the site and its media servers. These requests can include post IDs, media URLs and applicable browser cookies. Firefox requires the `cookies` permission to use the source tab’s container for downloads. anysave does not read or change cookie values. Nothing is sent to the developer. See the [privacy policy](PRIVACY.md).

## TikTok

Open a video or use the For You feed. The button appears above the caption. Video variants are matched by post ID, then ranked by pixel count and bitrate. A higher-resolution rendition may use HEVC. If a URL fails or returns HTML, the next candidate is tried. Files are buffered locally and saved without transcoding. For photo posts the selected image is matched by its URL or slide index; grid tiles use the first image. Photo and grid support is experimental. For Stories, open the viewer on the item you want to save. Story support has fixture coverage; TikTok must expose a direct media URL or matching post metadata. Login, age prompts, CAPTCHA and unavailable posts can prevent guest use. Complete site prompts normally. This extension does not manage accounts or dismiss prompts.

## Threads

Click the arrow on a native photo or video, including individual carousel slides. The extension matches the nearest post link and uses the displayed asset or cover to identify carousel entries. The same quality ranking and lossless track merging as on Instagram apply. External link previews, text-only posts and unidentifiable slides are not supported. Guest prompts may block interaction.

## Pinterest

Open a public pin on `pinterest.com` or `www.pinterest.com` and use the arrow on the pin’s image or video. anysave matches the displayed image to the pin and prefers the original when Pinterest exposes it. Video requires a direct MP4 in the player or pin metadata; anysave does not save covers instead of videos or assemble streaming playlists. Feeds, boards, multi-item pins and country-specific Pinterest domains are not supported. If Pinterest hides the pin behind a prompt, complete the prompt on the site.

## X (Twitter)

Open a post on `x.com` or `twitter.com` and click the arrow on the photo, video or animated GIF you want. In a gallery, each item has its own button. To save an attachment from a reply, open that reply as a separate post. For photos, anysave requests X’s original size when it can identify the source format. Videos and animated GIFs are saved as MP4s without re-encoding. If the player provides only a streaming playlist, anysave reports an error rather than saving the cover image.

## Build and verify

Run `python3 scripts/build.py` with Python 3.11+ to create `build/anysave.xpi` and `build/anysave-chrome.zip`. `npm run build` runs the same command. Neither requires uv or downloads dependencies.

For development, use Node 22.22.2 or newer in the 22.x line, 24.15.0 or newer in the 24.x line, or Node 26+, with npm, [uv](https://docs.astral.sh/uv/), ffmpeg with libx264 and AAC, and ffprobe.

```sh
npm ci --ignore-scripts
uv sync --locked
npm run check
```

uv manages `.venv/` from `pyproject.toml` and `uv.lock`. No manual activation is needed. `npm run lint` rejects comments in JavaScript, CSS and Python, including lint suppression directives. Keep explanations in the documentation. Use `npm run format` to apply formatting and Stylelint fixes. `npm run check` runs ESLint and Stylelint with zero warnings allowed, Ruff, formatting checks, Node and Python unit tests, and a fresh build.

### Code map

- `extension/manifest.json` defines script order. Each adapter in `extension/sites/` supplies `frameFor`, `overlayLayout` and `downloadMedia` to the shared overlay. Keep the corresponding script globals in `eslint.config.mjs` and the allowed origins in `extension/background/` in sync.
- `extension/background/` validates download requests and handles the Firefox download API. `extension/chrome/` contains the Chrome service worker, temporary file URL handling and PNG icons. Chrome uses `downloads` and `offscreen`, not `cookies`.
- `extension/shared/` handles media selection and download requests. `extension/ui/` implements the [button and layout rules](DESIGN.md). `extension/assets/` contains the extension icon; `brand/` contains README artwork.
- `extension/vendor/` contains the generated mux bundle and license. Edit `vendor-src/` and rebuild with `(cd vendor-src && npm ci --ignore-scripts && npm run build)`. `npm run check:vendor` rebuilds in a temporary directory and compares both files without changing the working copy.

### Browser tests

Install geckodriver and either Firefox or Zen. Set `ZEN_BIN` to the browser executable; the default is Zen on macOS. `npm run test:firefox` rebuilds the XPI, installs it temporarily in an isolated browser profile, checks its ID and tests media selection, button states and positioning without relying on public posts. A separate disposable copy maps the supported site routes and media requests to a loopback server. The test clicks the real button in separate Firefox containers and checks each downloaded filename and the synthetic session marker in its contents. Run browser tests without Python optimization.

For `npm run test:chrome`, set `CHROME_BIN` to Chrome for Testing 148+ and `CHROMEDRIVER` to the matching driver executable. Install OpenSSL as well as FFmpeg. The test loads the unmodified Chrome package in a temporary profile, routes synthetic posts to a local HTTPS server and verifies the saved bytes, merged video and audio, fallback and failure states.

Both browser commands run the same [download scenarios](tests/loopback.py). The tests check filenames and contents, decode both streams of merged MP4s and check that failed requests leave no file. They use generated media and synthetic session markers, not signed-in accounts.

- Instagram: four distinct 3200 × 4000 photos in a reused slide, navigation without reload, grid tiles, profile photos, Stories, Highlights, a Reel inside a feed, missing metadata and keyboard retry.
- Threads: photo and video carousels, standalone video and refusal to guess an unknown slide. Both Threads and Instagram exercise separate tracks, progressive fallback and failure without a fallback.
- TikTok: feed video, photo and video grids, selected photo, HTML responses and retrying the next candidate.
- Pinterest: original image, direct MP4, and no button for unrelated images or a streaming-only pin.
- X: individual gallery photos, a blob player with a direct MP4 in its metadata, animated GIFs and no download for a streaming-only video.

Optional network checks use the latest local build. Run `npm run build` first if the source changed. Public posts, CDN availability and guest prompts can affect these checks.

| Command                                                  | Coverage                                                                                |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `uv run --locked python tests/firefox/zen.py`            | Instagram posts, carousels, profile photo and DASH pairing. One sample is about 270 MB. |
| `uv run --locked python tests/firefox/threads.py`        | Threads photos, carousel, video with audio, viewer and multi-post selection.            |
| `uv run --locked python tests/firefox/tiktok_fixture.py` | Public TikTok sample replayed locally with a test image in a disposable fixture build.  |
| `uv run --locked python tests/firefox/tiktok.py`         | Live TikTok click and download.                                                         |

### GitHub Actions

The [Check workflow](https://github.com/dlgrv/anysave/actions/workflows/check.yml) runs on branch pushes, pull requests and manual requests. It runs lint and unit tests, rebuilds the vendor bundle and compares both extension packages with a clean build from the source archive inputs. It does not run the browser suites or publish to stores.

To try a development build, sign in to GitHub, choose a successful run on `main` and download `anysave-<commit>` under **Artifacts**. Extract it to get the Chrome ZIP, unsigned Firefox XPI and source ZIP. Artifacts expire after 14 days. For a permanent Firefox installation, use [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/anysave/).

### Local release archives

For a new release, choose an unused version in `extension/manifest.json` and update the [changelog](CHANGELOG.md). `npm run release` runs the standard checks and local browser tests, then checks the bundled library against the sources in the final snapshot before writing `dist/anysave-<version>.xpi`, `dist/anysave-<version>-chrome.zip` and `dist/anysave-<version>-source.zip` from one snapshot. If any name exists, packaging refuses to replace it. The command does not sign, publish or commit anything. Keep a backup of `dist/` outside the working tree: Git ignores local releases.

## License and support

[Mozilla Public License 2.0](LICENSE). The same license covers [Mediabunny](extension/vendor/MUX-LICENSE.txt). Source code for the bundled script and its build instructions are in [BUILD.md](BUILD.md). This project is independent of Mozilla, Meta, TikTok and Zen.

See [contributing](CONTRIBUTING.md) for bug reports and changes, or [security](SECURITY.md) for private reports.
