# Changelog

## 0.6.7

- Prefer higher-quality Instagram Story video when the player exposes a preview. Wait for a late Story ID before refreshing an expired link, and avoid saving a previous Highlight when the cover and player disagree.
- Save the selected Threads or TikTok slide even when carousel data is incomplete or a hidden slide overlaps it. Recognize Pinterest pin URLs with non-ASCII titles and direct MP4 variants in X gallery players.
- Choose the best unexpired DASH audio track. Stop downloading the other track when one fails.
- Keep the download button clear of TikTok playback controls and captions that appear after the page loads. Prevent a double-click from resubmitting an unconfirmed download.
- In Chrome, recover if the temporary document closes just before it receives the next file.

## 0.6.6

- Look for Instagram Story media in the active player, preserve long numeric IDs and check the displayed item before saving. If necessary, look up the same story page once after a click.
- Avoid mixing adjacent Stories or ambiguous covers. Reset the button when the viewer switches items and distinguish unsupported Story media (E08).

## 0.6.5

- Save individual photos, videos and animated GIFs from X posts on x.com and twitter.com. Videos and GIFs use direct MP4s from X without re-encoding.

## 0.6.4

- Keep the loading indicator visible while waiting up to five seconds for Instagram Story media to appear. Stop looking if the viewer switches to another story.
- Match the Instagram download button to nearby controls without shrinking its click target.

## 0.6.3

- Keep the selected Instagram carousel slide when a partial post and a complete album use different signed links for the same photo.
- Use the best available DASH track when a higher-quality link has expired.

## 0.6.2

- Save the current photo or video in the TikTok Stories viewer when a direct media URL or matching post metadata is available.
- Save images and direct MP4 videos from public Pinterest pin detail pages without re-encoding.

## 0.6.1

- Remove inactive download buttons when the browser injects the updated extension into an open tab. Test downloads before a reload, after a reload and after restarting Firefox or Zen and reinstalling the temporary extension.
- Refresh expired Instagram and Threads post links and retry failed TikTok sources once when the original media can still be identified. Do not resubmit a browser download after cancellation or an uncertain response.
- Show a local error code and recovery advice in the button tooltip and accessible name.
- Distinguish Reels feed positions from slide numbers and match the selected photo across partial carousel records.

## 0.6.0

- Add a Chrome 148+ package alongside the Firefox and Zen build. Both use the same download button, media selection and track merging.
- Keep Chrome downloads in the browser without requesting cookie access. Firefox downloads still use the original tab’s container.
- Test the Chrome package with local copies of synthetic posts, including split audio and video, fallback and error cases.

## 0.5.1

- Match the selected carousel slide before comparing quality. Avoid using a shared poster, an unrelated caption link or an incomplete list of slides to pick a different file.
- Recognize responsive image candidates even when there is no space after a separator.
- Keep the download button busy when the same media scrolls out of view and back.
- Keep downloads in the source tab’s Firefox container. Firefox requires the `cookies` permission for this; anysave does not read cookie values.
- Check local downloads from click to file and verify the bundled library from the final release snapshot.

## 0.5.0

- Save the current photo or video from Instagram, TikTok and Threads with a button on the media. Use Tab to focus it or hover to reveal it.
- Keep the button clear of native controls and captions. TikTok captions no longer affect positioning on other sites.
- Validate the sending extension, site, media URL and filename before handing a download to Firefox.
- Rebuild the bundled media library from locked sources and check the package against its source archive.

Stories, Highlights, TikTok photos and grid downloads remain experimental. Some posts require a signed-in session. The check mark confirms that the browser accepted the download, not that the transfer finished.
