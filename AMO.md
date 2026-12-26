# Firefox Add-ons submission

## Listing fields

- Name: anysave
- Listing: https://addons.mozilla.org/firefox/addon/anysave/
- Author: dlgrv
- Channel: Listed on addons.mozilla.org
- Platform: Firefox desktop 140+, not Android
- Category: Download Management
- Locale: English (US)
- License: Mozilla Public License 2.0
- Homepage: https://github.com/dlgrv/anysave
- Support: https://github.com/dlgrv/anysave/issues
- Privacy: paste the [privacy policy](PRIVACY.md) into the listing. Use the GitHub links only after the repository is public.

## Summary

Save photos and videos from Instagram, TikTok, Threads, Pinterest and X without re-encoding.

## Description

Hover over a photo or video on Instagram, TikTok, Threads, X or an open public Pinterest pin. Click the arrow in the lower-left corner to save it, or focus the button with Tab and press Enter. To save a particular slide, open the carousel and select that slide first.

anysave looks for the highest-quality version it can identify. When compatible audio and video tracks are separate, it combines them in your browser without re-encoding. The site may not provide the original file.

A check mark means Firefox accepted the download. Open Downloads to see progress. An exclamation mark means the item was unavailable or the download could not start.

When you choose Download, anysave requests the post or media from the site and its media servers. These requests may include post IDs, media URLs and applicable browser cookies. The cookies permission keeps downloads in the same Firefox container as the original tab. anysave does not read cookie values. No data goes to the developer. There is no analytics service or external downloader.

Some posts require a signed-in session. Stories, Highlights, TikTok photos and grid downloads are experimental. Videos on Pinterest and X require a direct MP4. X also serves animated GIFs as MP4s. Live streams, direct messages and encrypted media are not supported. Only save content you have permission to download.

This independent extension is not affiliated with Instagram, TikTok, Threads, Pinterest, X or Mozilla.

## Artwork and captions

- [Icon](brand/amo/icon.png): 128 × 128, transparent PNG.
- [Download](brand/amo/download.png): Hover over a photo or video, then click the download button.
- [States](brand/amo/states.png): Follow the download from the first click to the check mark.
- [Carousel](brand/amo/carousel.png): Choose a slide and save only that item.
- [Video](brand/amo/video.png): Combine compatible audio and video tracks without re-encoding.
- [Privacy](brand/amo/privacy.png): Download directly from the site or its media servers.

The previews use enlarged extension controls in mock posts, not live accounts. Photos from [Unsplash](https://unsplash.com/license): [lake](https://images.unsplash.com/photo-1470770841072-f978cf4d019e), [boat](https://images.unsplash.com/photo-1476514525535-07fb3b4ae5f1), [road](https://images.unsplash.com/photo-1500530855697-b586d89ba3ee), [mountains](https://images.unsplash.com/photo-1464822759023-fed622ff2c3b), [sunrise](https://images.unsplash.com/photo-1470252649378-9c29740c9fa8).

## Reviewer notes

The ID `zensave@dlgrv.com` is retained from the original development builds. There is no toolbar popup. Allow site access, reload the tab and open a public photo or video you are allowed to save on www.instagram.com, www.tiktok.com, www.threads.com, www.pinterest.com or x.com. Hover over the media and click the arrow. Check the Firefox downloads list for the file. For a carousel, navigate to a different slide before clicking. Sites may show login or verification prompts. anysave does not bypass them.

On x.com and twitter.com, `sites/x/player.js` runs in the page context to read the selected media element’s player metadata, including direct MP4 URLs for blob-based players. It has no extension API access. The isolated content script and background script validate media URLs before downloading.

The `downloads` permission starts the requested transfer. Firefox requires `cookies` for the `cookieStoreId` option of `downloads.download`. The extension passes the sending tab’s store ID to preserve container isolation. It never reads or writes cookie values. Content scripts match only the supported sites. The required data categories cover the selected post identifiers and request information sent back to the site or its media hosts. The browser may attach applicable cookies. No developer endpoint, tracking or remote executable code is involved.

The attached source ZIP contains `anysave/BUILD.md`. From `anysave/`, run `(cd vendor-src && npm ci --ignore-scripts --no-audit --no-fund && npm run build) && python3 scripts/build.py`. Compare `build/anysave.xpi` with the submitted package. The only bundled script uses [Mediabunny 1.66.8](https://registry.npmjs.org/mediabunny/-/mediabunny-1.66.8.tgz) and esbuild 0.28.2. The [browser fixtures](README.md#browser-tests) test selection, layout and button states without a social media account; they are not live downloads.

## Maintainer checklist

1. Run `npm run check`, `npm run check:vendor` and `npm exec --yes --ignore-scripts --package=web-ext@10.10.0 -- web-ext lint --source-dir extension`. The known Android 140 warning concerns a declaration introduced on Android 142. Keep the submission desktop-only.
2. Test locally in Firefox and Zen. Before submitting, confirm a permitted live download per site and add working examples to private reviewer notes. Never publish cookies, signed CDN links or personal credentials.
3. Confirm the repository and support links work. Enable private vulnerability reporting. Confirm artwork rights, author identity, license and the existing add-on ID.
4. Use the [Developer Hub](https://addons.mozilla.org/developers/addon/submit/). Upload the unsigned versioned XPI from `dist/`, answer yes to generated code, and upload the matching source ZIP separately. Do not upload a GitHub auto-generated archive instead.
5. After approval, verify the actual listing URL and signed install. Link the listing in the README and repository About field. Only distribute a Mozilla-signed XPI to end users.
